// Budgets, burn rates and the SLO table (docs/slo/DESIGN.md 5.4 to 5.6). The
// figures come out of the shared incident and the published services, so what is
// pinned is what holds at any clock (5.6): which objective is in trouble and by
// which pair of windows, not how many minutes are left. A day's count, the
// five-minute burn, and the share of a day that has only just begun all move
// with the hour the suite loads.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SLO_NOW, RECORD_START, RECORD_DAYS, BUDGET_DAYS, BURNS, countsBetween, shareOf, budgetAt, burnRate, burningNow, burningObjectives,
  endpointBudgets, sloCounts, previewTarget, budgetSpentSeries, periodsFor, sloTable, sloCsv, sortOn,
} from './slo'
import { alertsSeed } from './alerts'
import { endpointAt, findEndpoint } from './endpoints'
import { BASE_TIME, minuteInstant, resolveWindow } from './timeWindow'
import { SIGMA, Z90 } from '@/utils/latencyBuckets'
import { targetFor } from '@/utils/slo/targets'

const { slos, sloTargets } = alertsSeed()
const config = { slos, sloTargets }
const PAY = ['payment-service', 'POST /v1/payments']
const BULK = ['order-service', 'POST /v1/order/bulk-sync']
const pay = findEndpoint(...PAY)
const error = targetFor(...PAY, config).error
const latency = targetFor(...PAY, config).latency
const DAY = 86400
const near = (a, b, within = 1e-6) => assert.ok(Math.abs(a - b) <= within, `${a} is ${b}`)

// ---------- Counting ----------

test('counts add up however a span is cut, across the change from minutes to hours too', () => {
  for (const [from, to] of [[SLO_NOW - 7 * 3600, SLO_NOW], [SLO_NOW - 12 * DAY - 1234, SLO_NOW - 6 * DAY], [RECORD_START, SLO_NOW]]) {
    const whole = countsBetween(pay, 500, from, to)
    const cuts = [0, 0.1, 0.37, 0.8, 1].map(x => from + Math.round(x * (to - from)))
    const parts = cuts.slice(1).map((t, i) => countsBetween(pay, 500, cuts[i], t))
    for (const key of ['requests', 'failed', 'slow']) near(parts.reduce((a, p) => a + p[key], 0), whole[key], 1e-3)
  }
  assert.equal(countsBetween(pay, 500, SLO_NOW, SLO_NOW).requests, 0)
  assert.deepEqual(countsBetween(pay, 500, SLO_NOW, SLO_NOW + 3600), countsBetween(pay, 500, SLO_NOW, SLO_NOW), 'nothing is counted past now')
  assert.equal(countsBetween(pay, 500, RECORD_START - DAY, RECORD_START).requests, 0, 'nor before the record')
})

test('slow is counted among the requests that did not fail, and only against a threshold', () => {
  const hour = countsBetween(pay, 500, SLO_NOW - 3600, SLO_NOW)
  near(shareOf(hour, 'latency'), (100 * hour.slow) / (hour.requests - hour.failed))
  near(shareOf(hour, 'error'), (100 * hour.failed) / hour.requests)
  assert.ok(countsBetween(pay, 250, SLO_NOW - 3600, SLO_NOW).slow > hour.slow, 'a stricter threshold finds more of them')
  assert.equal(countsBetween(pay, null, SLO_NOW - 3600, SLO_NOW).slow, null)
})

test('no requests is no share, not a share of nothing', () => {
  assert.equal(shareOf({ requests: 0, failed: 0, slow: 0 }, 'error'), null)
  assert.equal(shareOf({ requests: 5, failed: 5, slow: 0 }, 'latency'), null, 'every request failed: none was quick or slow')
  const before = budgetAt(pay, 'error', error, RECORD_START - DAY)
  assert.deepEqual([before.spent, before.left], [null, null])
  assert.equal(burnRate(pay, 'error', error, RECORD_START - DAY, 3600, 300), null)
})

// The upper tail of the normal curve, integrated: not the module's own
// approximation of it.
function tail(z) {
  const steps = 4000
  const width = (9 - z) / steps
  let sum = 0
  for (let i = 0; i < steps; i++) sum += Math.exp(-((z + (i + 0.5) * width) ** 2) / 2)
  return (sum * width) / Math.sqrt(2 * Math.PI)
}

test('a request that failed is not a slow one too, minute by minute', () => {
  let slow = 0
  let ifFailedCounted = 0
  for (let t = SLO_NOW - 600; t < SLO_NOW; t += 60) {
    const { requests, failed, p90 } = endpointAt(pay, minuteInstant(t, BASE_TIME.getTime()))
    const share = tail(Math.log(500 / p90) / SIGMA + Z90)
    slow += (requests - failed) * share
    ifFailedCounted += requests * share
  }
  assert.ok(ifFailedCounted > slow * 1.02, 'enough failed in these ten minutes to tell the two apart')
  near(countsBetween(pay, 500, SLO_NOW - 600, SLO_NOW).slow, slow, slow * 0.002)
})

// ---------- The incident ----------

test('the payment endpoint\'s error budget is burning, by both pairs, and most of it is gone', () => {
  const spent = budgetAt(pay, 'error', error).spent
  assert.ok(spent > 60 && spent < 80, `${spent}% spent`)
  const yesterday = budgetAt(pay, 'error', error, SLO_NOW - DAY).spent
  assert.ok(yesterday > 58 && yesterday < 63, `${yesterday}% spent a day ago`)
  for (const { long, short, factor } of BURNS) assert.ok(burnRate(pay, 'error', error, SLO_NOW, long, short) > factor)
  const burning = burningNow(pay, 'error', error)
  assert.equal(burning.speed, 'fast')
  assert.ok(burning.runsOutMin > 0)
  // What is left of the budget, in failures, at the last five minutes' rate of them.
  const { allowed, used } = budgetAt(pay, 'error', error)
  near(burning.runsOutMin, (allowed - used) / (countsBetween(pay, null, SLO_NOW - 300, SLO_NOW).failed / 5))
  // Each rate is the lower of its two windows': a spike that is over stops counting.
  for (const { long, short } of BURNS) {
    for (const t of [SLO_NOW, SLO_NOW - 1800, SLO_NOW - 3600]) {
      const [slower, quicker] = [long, short].map(sec => shareOf(countsBetween(pay, null, t - sec, t), 'error') / error.budget)
      near(burnRate(pay, 'error', error, t, long, short), Math.min(slower, quicker))
    }
  }
  assert.equal(burningNow(pay, 'error', error, SLO_NOW - 3 * 3600), null, 'three hours ago it was not')
  assert.equal(burningNow(pay, 'latency', latency), null, 'and it is answering in time')
  const { error: e, latency: l } = endpointBudgets(...PAY, config)
  assert.deepEqual([e.state.id, e.state.status, l.state.id], ['at-risk', 'critical', 'on-track'])
  near(e.budget.left, 100 - e.budget.spent)
  near(e.leftBefore, budgetAt(pay, 'error', error, SLO_NOW - 3600).left)
  assert.ok(e.leftBefore > e.budget.left + 1, 'an hour ago there was more of it')
  assert.equal(endpointBudgets('payment-service', 'GET /nowhere', config), null)
})

test('the notice is one objective: what has always been over its target is not news', () => {
  const burning = burningObjectives(config)
  assert.deepEqual(burning.map(o => [o.service, o.endpoint, o.objective]), [[...PAY, 'error']])
  const bulk = endpointBudgets(...BULK, config).latency
  assert.equal(bulk.state.id, 'missed')
  assert.ok(bulk.burning, 'it burns too, twenty times over, today as every day')
  assert.equal(bulk.burning.runsOutMin, 0)
  assert.deepEqual(sloCounts(config), { latency: { missed: 1, atRisk: 0 }, error: { missed: 0, atRisk: 1 }, downtime: { missed: 0, atRisk: 0 } })
})

test('a target tried in the drawer says what it would have meant', () => {
  const strict = previewTarget(pay, 'error', { budget: 0.01, counted: true })
  assert.deepEqual([strict.daysOver, strict.days], [7, 7])
  assert.ok(strict.spent > 100)
  const loose = previewTarget(pay, 'error', { budget: 5, counted: true })
  assert.equal(loose.daysOver, 0)
  assert.ok(loose.spent < 5)
})

test('the chart ends on the figure beside it, and has nothing to say about later', () => {
  for (const value of ['1h', '7d']) {
    const win = resolveWindow({ kind: 'preset', value })
    const points = budgetSpentSeries(pay, 'error', error, win)
    assert.equal(points.length, win.buckets.length)
    near(points.at(-1).value, budgetAt(pay, 'error', error).spent, 0.006)
    assert.ok(points.at(-1).value > points[0].value, `it climbs over ${value}`)
  }
  const ahead = budgetSpentSeries(pay, 'error', error, { buckets: [{ m: 0, t: SLO_NOW + 60, durMin: 1, future: true }] })
  assert.equal(ahead[0].value, null)
})

// ---------- Periods ----------

const each = (periods, fn) => periods.forEach((p, i) => fn(new Date(p.from * 1000), p, i))
// Not always midnight: some zones put their clocks forward at it, and that day
// starts at one.
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate())

test('days, weeks from Sunday and months meet end to end, newest first, the one in progress apart', () => {
  for (const [unit, count] of [['days', 40], ['weeks', 40], ['months', 11]]) {
    const { periods, missing } = periodsFor(unit, count)
    assert.equal(missing, 0, unit)
    assert.equal(periods.length, count + 1)
    assert.equal(periods[0].to, SLO_NOW)
    assert.deepEqual(periods.map(p => p.partial), periods.map((_, i) => i === 0))
    assert.match(periods[0].label, / so far$/)
    each(periods, (from, p, i) => {
      assert.equal(+from, +startOfDay(from), `${p.key} starts as its day does`)
      if (unit === 'weeks') assert.equal(from.getDay(), 0)
      if (unit === 'months') assert.equal(from.getDate(), 1)
      if (i) assert.equal(p.to, periods[i - 1].from)
    })
    assert.equal(new Set(periods.map(p => p.key)).size, periods.length)
  }
})

test('a month last year says which year', () => {
  const { periods } = periodsFor('months', 11)
  const year = new Date(SLO_NOW * 1000 - 60_000).getFullYear()
  for (const p of periods.slice(1)) {
    const y = new Date(p.from * 1000).getFullYear()
    assert.equal(/\d{4}$/.test(p.label), y !== year, p.label)
    assert.ok(p.title.endsWith(String(y)))
  }
})

test('the record has an edge: what lies past it is said to be missing, not drawn as empty', () => {
  const { periods, missing } = periodsFor('months', 40)
  assert.ok(periods.length - 1 >= 11 && periods.length - 1 <= 12)
  assert.equal(missing, 40 - (periods.length - 1))
  assert.ok(periods.at(-1).from >= RECORD_START)
  assert.equal(periodsFor('days', RECORD_DAYS + 5).missing, 5)
})

test('a day a clock change made shorter or longer is one day', () => {
  const zone = process.env.TZ
  try {
    process.env.TZ = 'America/New_York'
    const { periods } = periodsFor('days', RECORD_DAYS - 2)
    const hours = periods.slice(1).map(p => (p.to - p.from) / 3600)
    // Both changes are in a year, but for the day of one of them: today is not whole.
    assert.ok(hours.every(h => [23, 24, 25].includes(h)))
    assert.ok(hours.includes(23) || hours.includes(25))
    each(periods, from => assert.equal(+from, +startOfDay(from)))
  } finally {
    if (zone == null) delete process.env.TZ
    else process.env.TZ = zone
  }
})

// ---------- The table ----------

test('the endpoint burning now leads, above any with less left that is not', () => {
  // With order-service held to a budget it has all but spent, and not faster than usual.
  const tight = { slos: slos.map(s => (s.id === 2 ? { ...s, errorBudget: 0.225 } : s)), sloTargets }
  const { rows } = sloTable({ tab: 'error', count: 3, config: tight })
  assert.equal(rows[0].service, 'payment-service')
  const order = rows.find(r => r.service === 'order-service')
  assert.ok(order.budget.left < rows[0].budget.left, `${order.budget.left}% left there, ${rows[0].budget.left}% here`)
  assert.equal(order.burning, null)
  assert.ok(rows.slice(1).every((r, i) => i === 0 || r.state.rank >= rows[i].state.rank))
})

test('a service is judged by its worst endpoint, and its cells name who was over', () => {
  const { rows } = sloTable({ tab: 'latency', count: 7, config })
  assert.equal(rows[0].service, 'order-service')
  assert.equal(rows[0].state.id, 'missed')
  assert.equal(rows[0].worst.endpoint, BULK[1])
  assert.equal(rows[0].budget, rows[0].worst.budget)
  assert.equal(rows[0].inTrouble, 1)
  assert.ok(rows[0].endpoints > 1)
  for (const c of rows[0].cells) {
    assert.deepEqual(c.endpointsOver.map(e => e.endpoint), [BULK[1]])
    assert.equal(c.status, 'neutral', 'a pooled share is under no one target, so it takes no colour')
  }
  const endpoints = sloTable({ tab: 'latency', service: 'order-service', count: 7, config }).rows
  assert.equal(endpoints[0].endpoint, BULK[1])
  assert.ok(endpoints[0].cells.every(c => c.over && c.status === 'critical'))
  near(rows[0].cells[1].requests, endpoints.reduce((a, r) => a + r.cells[1].requests, 0), 1e-3)
})

test('an endpoint left out is left out of its service\'s share, and the row says which', () => {
  const period = { tab: 'latency', count: 1, config }
  const [first, bulk] = sloTable({ ...period, service: 'notify-service' }).rows
  const row = (over = {}) => sloTable({ ...period, ...over }).rows.find(r => r.service === 'notify-service')
  const notify = row()
  assert.deepEqual(notify.leftOut, ['POST /v1/notify/bulk-sync'])
  for (const key of ['share', 'requests', 'bad', 'of']) near(notify.cells[1][key], first.cells[1][key])
  assert.ok(bulk.cells[1].share > 10 * notify.cells[1].share, 'which is nearly all that was slow')
  // Errors are counted on both, so both are in it.
  const errors = row({ tab: 'error' })
  assert.deepEqual(errors.leftOut, [])
  near(errors.cells[1].requests, first.cells[1].requests + bulk.cells[1].requests)
  // With neither counted there is no verdict for it to spoil: what happened, uncoloured.
  const off = { slos, sloTargets: sloTargets.map(t => (t.id === 'notify-service' ? { ...t, slowExcluded: true } : t)) }
  const neither = row({ config: off })
  assert.equal(neither.leftOut.length, 2)
  assert.equal(neither.state.id, 'not-counted')
  near(neither.cells[1].bad, first.cells[1].bad + bulk.cells[1].bad)
})

test('with no target left to say what is slow, a share is not known, and not none', () => {
  const off = { slos: [], sloTargets: [{ id: 'global', slowExcluded: true, slowBudget: 5, slowThreshold: 0.25, errorBudget: 0.5 }] }
  const { rows } = sloTable({ tab: 'latency', count: 1, config: off })
  for (const r of rows) {
    assert.deepEqual([r.state.id, r.target.from, r.cells[1].share, r.cells[1].bad], ['not-counted', 'global', null, null], r.service)
    assert.ok(r.cells[1].requests > 0)
  }
})

test('endpoints that read the same sort by name', () => {
  const { rows } = sloTable({ tab: 'error', service: 'order-service', count: 1, config })
  const shown = rows.filter(r => !r.burning).map(r => [r.state.rank, Math.round(r.budget.left * 10) / 10, r.endpoint])
  const sorted = [...shown].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]))
  assert.deepEqual(shown, sorted)
  assert.ok(shown.some((r, i) => i && r[1] === shown[i - 1][1]), 'some of them do')
})

test('an objective left out keeps its counts and loses its verdict', () => {
  const { rows } = sloTable({ tab: 'latency', service: 'notify-service', count: 2, config })
  const bulk = rows.find(r => r.endpoint === 'POST /v1/notify/bulk-sync')
  assert.equal(bulk.state.id, 'not-counted')
  assert.equal(rows.at(-1), bulk, 'and goes last')
  assert.deepEqual([bulk.budget.left, bulk.left, bulk.targetBudget], [null, null, null])
  assert.ok(bulk.cells[1].requests > 0 && !bulk.cells[1].over)
})

test('CubeAPM\'s own downtime is one row, in minutes', () => {
  const { rows } = sloTable({ tab: 'downtime', count: 20, config })
  assert.equal(rows.length, 1)
  const [r] = rows
  assert.deepEqual([r.service, r.state.id, r.budget.used], ['CubeAPM', 'on-track', 5])
  assert.equal(r.cells.reduce((a, c) => a + c.bad, 0), 5)
  near(r.budget.allowed, BUDGET_DAYS * 1440 * 0.001)
  assert.equal(r.cells.filter(c => c.over).length, 1, 'the day it was down')
})

// ---------- The file ----------

// Every cell is quoted, as in each of the app's files.
const parse = csv => csv.split('\n').map(line => line.slice(1, -1).split('","'))

const WORDS = ['Service', 'Endpoint', 'State', 'Target from', 'Worst endpoint']

test('the file has a number in every number\'s cell, and its units in the headers', () => {
  for (const [tab, service] of [['latency'], ['error'], ['latency', 'payment-service'], ['error', 'payment-service'], ['downtime']]) {
    const table = sloTable({ tab, service, count: 2, config })
    const [header, ...lines] = parse(sloCsv(table, tab))
    assert.equal(lines.length, table.rows.length)
    assert.equal(new Set(header).size, header.length)
    assert.equal(header.includes('Threshold (ms)'), tab === 'latency')
    const services = tab !== 'downtime' && !service
    assert.equal(header.includes('Worst endpoint'), services, 'only a service is judged by one of its endpoints')
    const per = services ? 3 : 2
    assert.equal(header.filter(h => h.endsWith('so far')).length, per, 'the period in progress says so')
    assert.equal(header.filter(h => /^\d{4}-/.test(h)).length, per * table.periods.length)
    for (const cells of lines) {
      assert.equal(cells.length, header.length)
      for (const [i, cell] of cells.entries()) if (!WORDS.includes(header[i])) assert.match(cell, /^(-?\d+(\.\d{1,4})?)?$/, `${header[i]}: ${cell}`)
    }
  }
  const service = parse(sloCsv(sloTable({ tab: 'latency', service: 'notify-service', count: 1, config }), 'latency'))
  assert.equal(service.at(-1)[3], '', 'not counted: no budget, not a zero')
})

test('a service\'s line names the endpoint it is judged by, that one\'s target, and how many were over', () => {
  const read = (tab, service) => {
    const [header, ...lines] = parse(sloCsv(sloTable({ tab, count: 2, config }), tab))
    const line = lines.find(l => l[0] === service)
    return head => line[header.findIndex(h => (typeof head === 'string' ? h === head : head.test(h)))]
  }
  const errors = read('error', 'payment-service')
  // Its state is this endpoint's, whose budget is a tenth of the service's own.
  assert.deepEqual([errors('State'), errors('Budget (%)'), errors('Worst endpoint'), errors('Worst endpoint budget (%)')], ['At risk', '1', PAY[1], '0.1'])
  near(Number(errors('Worst endpoint budget spent in 28 days (%)')), budgetAt(pay, 'error', error).spent, 1e-4)
  const slow = read('latency', 'order-service')
  assert.deepEqual([slow('Worst endpoint'), slow('Worst endpoint threshold (ms)'), slow(/endpoints over$/)], [BULK[1], '250', '1'])
  assert.equal(read('latency', 'shipment-service')('Worst endpoint threshold (ms)'), '8000', 'its own, where the service says 500')
  const off = sloTable({ tab: 'latency', count: 1, config: { slos: [], sloTargets: sloTargets.map(t => ({ ...t, slowExcluded: true })) } })
  const [header, first] = parse(sloCsv(off, 'latency'))
  assert.deepEqual([first[2], first[header.indexOf('Worst endpoint')]], ['Not counted', ''], 'nobody is the worst of what is not counted')
})

test('a sort belongs to the table it was made on, and is gone when that table is left', () => {
  const service = { key: 'name', dir: 'asc' }
  const latency = { of: 'latency', sort: service }
  assert.equal(sortOn(latency, 'latency'), latency, 'the same object, so a render that changes nothing sets nothing')
  const error = sortOn(latency, 'error')
  assert.deepEqual(error, { of: 'error', sort: null })
  assert.deepEqual(sortOn(error, 'latency'), { of: 'latency', sort: null }, 'and it is worst first again on the way back, as the table is')
})

test('the file follows the header the table is sorted by, either way, blanks last', () => {
  const table = sloTable({ tab: 'latency', service: 'notify-service', count: 2, config })
  const names = sort => parse(sloCsv(table, 'latency', sort)).slice(1).map(l => l[1])
  assert.deepEqual(names(null), table.rows.map(r => r.endpoint))
  for (const key of ['name', 'urgency', 'targetBudget', 'left', 'share0', 'share1', 'share2']) {
    for (const dir of ['asc', 'desc']) {
      const values = names({ key, dir }).map(n => table.rows.find(r => r.endpoint === n)[key])
      const known = values.filter(v => v != null)
      assert.deepEqual(values.slice(0, known.length), known, `${key} ${dir}: blanks last`)
      known.slice(1).forEach((v, i) => {
        const step = typeof v === 'number' ? v - known[i] : v.localeCompare(known[i])
        assert.ok(dir === 'asc' ? step >= 0 : step <= 0, `${key} ${dir}`)
      })
    }
  }
})
