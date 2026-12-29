// The Detail tab's panels against its cards. Risk: a card and the chart under
// it reading two different endpoints, or an endpoint and its whole service. So
// every figure here is reduced from a panel's own points and held to the card,
// for every endpoint of every service, over every kind of window.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endpointDetail } from './endpointDetail'
import { endpointsOf, endpointFiguresForWindow } from './endpoints'
import { errorGroupsForWindow, errorSamplesFor } from './errors'
import { infraHostsForWindow } from './observability'
import { decodeRequestId } from './requestLatency'
import { callsOf, hostOf } from './serviceCalls'
import { infraCorrelation, infraCorrelationForWindow, latencyDrilldownForWindow, services, versionBandsForWindow } from './services'
import { REFERENCE_WINDOW, resolveWindow, shiftWindow } from './timeWindow'
import { buildTrace } from './traceDetail'

const ENDPOINTS = services.map(s => s.id).flatMap(endpointsOf)
const PAYMENT = ENDPOINTS.filter(e => e.service === 'payment-service')
const preset = value => resolveWindow({ kind: 'preset', value })
// Every kind of window the page hands a card: short, the hour the figures are
// published for, wide, one with a future in it, and the earlier one Compare
// draws beside it.
const WINDOWS = [
  ['5m', preset('5m')], ['1h', REFERENCE_WINDOW], ['24h', preset('24h')], ['7d', preset('7d')], ['today', preset('today')],
  ['1h, a day earlier', shiftWindow(REFERENCE_WINDOW, 86400)],
].filter(([, win]) => win?.pastBuckets.length)

const each = fn => { for (const [v, win] of WINDOWS) for (const e of ENDPOINTS) fn(win, e, endpointDetail(e.service, e.endpoint), `${v} ${e.service} ${e.endpoint}`) }
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} against ${b}`)

// The one line a chart's bands draw between them: each bucket's reading, in the
// band of the build that served it. An idle band is 0 on the RPM chart and
// nothing on the others.
const lineOf = bands => bands[0].series.map((_, i) => {
  const said = bands.map(b => b.series[i].value).filter(v => v != null)
  return { value: said.length ? said.reduce((a, v) => a + v, 0) : null }
})

// The mean of a chart's points, each for as long as its bucket lasts.
function meanOfSeries(win, series) {
  let sum = 0
  let minutes = 0
  win.buckets.forEach((b, i) => {
    if (b.future) return
    sum += series[i].value * b.durMin
    minutes += b.durMin
  })
  return sum / minutes
}

// The 90th percentile of a chart's points, by requests, as the card reads it.
function p90OfSeries(win, series, weights) {
  const pts = win.buckets.map((b, i) => (b.future ? null : [series[i].value, weights[i].value * b.durMin])).filter(Boolean).sort((a, b) => a[0] - b[0])
  const total = pts.reduce((a, [, n]) => a + n, 0)
  let seen = 0
  for (const [v, n] of pts) if ((seen += n) >= total * 0.9) return v
  return pts.at(-1)[0]
}

test('the trend charts average out to the cards', () => {
  each((win, e, d, at) => {
    const card = endpointFiguresForWindow(e.service, e.endpoint, win)
    const { rpm, errorRatePct, apdex } = d.bands(win)
    near(meanOfSeries(win, lineOf(rpm)), card.rpm, 0.06, `${at}: RPM`)
    near(meanOfSeries(win, lineOf(errorRatePct)), card.errPct, 0.051, `${at}: Error %`)
    for (const bands of [rpm, errorRatePct, apdex]) {
      for (const b of bands) assert.equal(b.series.length, win.buckets.length)
      const line = lineOf(bands)
      win.buckets.forEach((b, i) => assert.equal(line[i].value == null, !!b.future, `${at}: nothing past now`))
    }
    for (const p of lineOf(apdex)) if (p.value != null) assert.ok(p.value >= 0 && p.value <= 1, `${at}: Apdex ${p.value}`)
  })
})

test('payment-service\'s endpoints change build where Overview does, and the others have one', () => {
  each((win, e, d, at) => {
    const bands = d.bands(win)
    if (e.service !== 'payment-service') {
      for (const key of ['rpm', 'errorRatePct', 'apdex']) assert.equal(bands[key].length, 1, at)
      return
    }
    const overview = versionBandsForWindow(win)
    for (const key of ['errorRatePct', 'apdex']) {
      assert.deepEqual(bands[key].map(b => b.label), overview[key].map(b => b.label), at)
      win.buckets.forEach((b, i) => {
        if (b.future) return
        const owners = set => set[key].filter(x => x.series[i].value != null).map(x => x.label)
        assert.deepEqual(owners(bands), owners(overview), `${at}: ${key} at ${b.label}`)
      })
    }
  })
})

test('the drilldown adds up to the Avg card at every point, and its p90 line to the P90 card', () => {
  each((win, e, d, at) => {
    const card = endpointFiguresForWindow(e.service, e.endpoint, win)
    const { layers, layerSeries, callerTotal, p90Series } = d.drilldown(win)
    assert.equal(callerTotal.ms, card.avg, `${at}: Total`)
    near(layers.reduce((a, l) => a + l.ms, 0), card.avg, 0.5 * layers.length + 0.5, `${at}: the legend`)
    assert.deepEqual(layerSeries.map(l => [l.label, l.color]), layers.map(l => [l.label, l.color]))
    win.buckets.forEach((b, i) => {
      if (b.future) return
      near(layerSeries.reduce((a, l) => a + l.series[i].value, 0), callerTotal.series[i].value, 0.04, `${at}: the stack at ${b.label}`)
      for (const l of layerSeries) assert.ok(l.series[i].value >= 0, `${at}: ${l.label} at ${b.label}`)
    })
    near(p90OfSeries(win, p90Series, lineOf(d.bands(win).rpm)), card.p90, card.p90 * 0.03 + 1, `${at}: p90`)
  })
})

test('Hits per request and the drilldown list the same calls', () => {
  each((win, e, d, at) => {
    const calls = callsOf(e.service, e.endpoint)
    assert.deepEqual(d.hits(win).map(h => [h.name, h.count]), calls.map(c => [c.name, c.hits]), at)
    assert.deepEqual(new Set(d.drilldown(win).layers.slice(0, -1).map(l => l.label)), new Set(calls.map(c => c.layer)), at)
  })
})

test('a layer keeps its colour across a service\'s endpoints, and no colour is a status hue', () => {
  for (const s of services) {
    const color = new Map()
    for (const e of endpointsOf(s.id)) {
      const { layers } = endpointDetail(s.id, e.endpoint).drilldown(REFERENCE_WINDOW)
      assert.equal(new Set(layers.map(l => l.color)).size, layers.length, `${e.endpoint}: a colour each`)
      for (const l of layers) {
        assert.equal(color.get(l.label) ?? l.color, l.color, `${s.id} ${l.label}`)
        color.set(l.label, l.color)
        assert.doesNotMatch(l.color, /22C55E|F59E0B|EF4444|34D399/i, l.label)
      }
    }
  }
})

test('Twilio, the one layer Overview draws in this palette, is the same blue on both', () => {
  const overview = new Map(latencyDrilldownForWindow(REFERENCE_WINDOW).map(l => [l.label, l.color]))
  const { layers } = endpointDetail('payment-service', 'POST /v1/payments').drilldown(REFERENCE_WINDOW)
  const same = layers.filter(l => overview.get(l.label) === l.color).map(l => l.label)
  assert.deepEqual(same, ['HTTP External (api.twilio.com/2010-04-01/Messages.json)'])
})

// A person opens the incident on this page: which layer grew, and when.
test('payment-service\'s incident reads off POST /v1/payments: Redis leads from the pool running out on', () => {
  const win = REFERENCE_WINDOW
  const { layers, layerSeries, callerTotal } = endpointDetail('payment-service', 'POST /v1/payments').drilldown(win)
  const [redis] = [...layers].sort((a, b) => b.ms - a.ms)
  assert.match(redis.label, /redis/)
  assert.ok(redis.ms > callerTotal.ms / 2, `${redis.ms} of ${callerTotal.ms} ms`)
  const others = layerSeries.filter(l => l.label !== redis.label)
  const redisSeries = layerSeries.find(l => l.label === redis.label).series
  win.buckets.forEach((b, i) => {
    const next = Math.max(...others.map(l => l.series[i].value))
    if (b.w > 0.5) assert.ok(redisSeries[i].value > 2 * next, `${b.label}: ${redisSeries[i].value} against ${next}`)
    if (b.w === 0) assert.ok(redisSeries[i].value < next, `${b.label}: before it, Redis is a few ms`)
  })
  assert.equal(callerTotal.ms, 380, 'the published average')
})

test('each of payment-service\'s endpoints is described apart, and none as the whole service', () => {
  const win = REFERENCE_WINDOW
  const service = infraCorrelationForWindow(win).map(h => [h.rpm, h.latencyP90, h.errorRatePct])
  const said = PAYMENT.map((e) => {
    const d = endpointDetail(e.service, e.endpoint)
    assert.notDeepEqual(d.hosts(win).map(h => [h.rpm, h.latencyP90, h.errorRatePct]), service, e.endpoint)
    assert.deepEqual(new Set(d.errors(win).map(r => r.endpoint)), new Set([e.endpoint]))
    return JSON.stringify([d.drilldown(win).layers.map(l => l.ms), d.hits(win), d.hosts(win).map(h => h.rpm)])
  })
  assert.equal(new Set(said).size, PAYMENT.length)
})

test('a layer opens what answers its call, or nothing', () => {
  const seen = new Set()
  for (const e of ENDPOINTS) {
    const calls = callsOf(e.service, e.endpoint)
    for (const { label, opens } of endpointDetail(e.service, e.endpoint).drilldown(REFERENCE_WINDOW).layers) {
      const call = calls.find(c => c.layer === label)
      const at = `${e.service} ${e.endpoint}: ${label}`
      if (!opens) {
        // Its own work, a third party, and MongoDB, which Infrastructure has no
        // page for; and for payment-service, Stripe, which its tabs do not list.
        assert.ok(e.service !== 'payment-service' ? !call || (!call.callee && !['mysql', 'postgresql'].includes(call.db?.system)) : !call || /stripe/.test(call.name), at)
        continue
      }
      const { link } = opens
      seen.add(link.source ?? link.subTab)
      if (e.service === 'payment-service') {
        assert.deepEqual([link.serviceId, link.subTab], ['payment-service', call.db ? 'db' : 'external'], at)
        continue
      }
      // Never to a service's External or DB tab: those list payment-service's
      // calls whichever service is open.
      if (link.view === 'service') {
        assert.deepEqual([link.serviceId, link.subTab, link.endpoint], [call.callee.service, 'detail', call.callee.endpoint], at)
        assert.ok(endpointsOf(link.serviceId).some(x => x.endpoint === link.endpoint), at)
      } else {
        assert.deepEqual([link.view, link.source], ['infra', call.db.system === 'mysql' ? 'mysql' : 'postgres'], at)
      }
    }
  }
  assert.deepEqual([...seen].sort(), ['db', 'detail', 'external', 'mysql', 'postgres'], 'a layer of every kind')
})

test('Infrastructure Correlation is the service\'s own hosts, with the cards\' figures and those hosts\'', () => {
  each((win, e, d, at) => {
    if (e.service === 'payment-service') return
    const card = endpointFiguresForWindow(e.service, e.endpoint, win)
    const [row, ...rest] = d.hosts(win)
    assert.equal(rest.length, 0)
    assert.equal(row.host, hostOf(e.service))
    near(row.rpm, card.rpm, 0.51, `${at}: rpm`)
    assert.deepEqual([row.latencyP90, row.latencyAvg], [card.p90, card.avg], at)
    near(row.errorRatePct, card.errPct, 0.051, `${at}: Error %, to the table's two decimals`)
    const infra = infraHostsForWindow(win).find(h => h.host === row.host)
    near(row.cpuUsedPct, infra.cpu, 0.011, `${at}: CPU`)
    near(row.memUsedPct, infra.mem, 0.011, `${at}: memory`)
    for (const key of ['rpm', 'latencyAvg', 'errorRatePct', 'cpuUsedPct', 'memUsedPct']) {
      near(meanOfSeries(win, d.hostSeries(win, row.host, key)), row[key], Math.max(0.51, row[key] * 0.005), `${at}: the chart behind ${key}`)
    }
    assert.equal(d.hostSeries(win, row.host, 'latencyP90').length, win.buckets.length)
    assert.deepEqual(d.hostSeries(win, 'ip-10-0-142-133', 'rpm'), [], 'no other host')
  })
})

test('payment-service\'s three hosts share the endpoint between them, on Overview\'s CPU and memory', () => {
  each((win, e, d, at) => {
    if (e.service !== 'payment-service') return
    const card = endpointFiguresForWindow(e.service, e.endpoint, win)
    const rows = d.hosts(win)
    const overview = infraCorrelationForWindow(win)
    assert.deepEqual(rows.map(r => [r.host, r.cpuUsedPct, r.memUsedPct]), overview.map(h => [h.host, h.cpuUsedPct, h.memUsedPct]), at)
    const all = rows.reduce((a, r) => a + r.rpm, 0)
    near(all, card.rpm, 0.16, `${at}: rpm`)
    const byRequest = key => rows.reduce((a, r) => a + r[key] * r.rpm, 0) / all
    for (const [key, figure, tol] of [['latencyP90', card.p90, 1.5], ['latencyAvg', card.avg, 1.5], ['errorRatePct', card.errPct, 0.06]]) {
      near(byRequest(key), figure, tol, `${at}: ${key}`)
    }
    // The host that is worst on Overview is worst here.
    if (card.p90 > 100) assert.equal([...rows].sort((a, b) => b.latencyP90 - a.latencyP90)[0].host, [...overview].sort((a, b) => b.latencyP90 - a.latencyP90)[0].host, at)
    // And each is as far from the endpoint's own figure as it is there from the
    // service's.
    const usual = infraCorrelation.reduce((a, h) => a + h.rpm * h.latencyP90, 0) / infraCorrelation.reduce((a, h) => a + h.rpm, 0)
    if (card.p90 > 100) {
      for (const h of infraCorrelation) near(rows.find(r => r.host === h.host).latencyP90 / card.p90, h.latencyP90 / usual, 0.02, `${at}: ${h.host}'s p90 beside the card's`)
    }
    for (const r of rows) {
      near(meanOfSeries(win, d.hostSeries(win, r.host, 'rpm')), r.rpm, 0.1, `${at}: the chart behind ${r.host}'s rpm`)
      near(meanOfSeries(win, d.hostSeries(win, r.host, 'errorRatePct')), r.errorRatePct, 0.03, `${at}: the chart behind ${r.host}'s Error %`)
    }
  })
})

test('Requests with Errors are the Errors tab\'s own, of this endpoint, newest first', () => {
  each((win, e, d, at) => {
    const rows = d.errors(win)
    const count = errorGroupsForWindow(win, { side: 'server', service: e.service }).filter(g => g.endpoint === e.endpoint).length
    assert.equal(rows.length > 0, count > 0, `${at}: rows where the tab counts errors, and none where it counts none`)
    assert.ok(rows.length <= 5)
    rows.forEach((r, i) => {
      assert.deepEqual([r.service, r.endpoint], [e.service, e.endpoint], at)
      if (i) assert.ok(r.timeMs <= rows[i - 1].timeMs, `${at}: newest first`)
      assert.ok(r.timeMs / 1000 >= win.start - 1 && r.timeMs / 1000 <= win.end + 1, `${at}: inside the window`)
      assert.equal(decodeRequestId(r.traceId), null, 'an error\'s id is not a slow request\'s')
      const spans = buildTrace(r.traceId).spans
      assert.ok(spans.some(s => s.service === e.service), `${at}: its trace is ${e.service}'s`)
    })
  })
})

// The same panel lists the calls and, under them, the requests that failed. A
// trace that dies in a call the list above it does not have is two pages. Every
// group the Errors page counts for the endpoint, not only the newest five rows.
test('a failed request makes only the calls Hits per request lists, and fails in one of them', () => {
  const read = verb => verb === 'SELECT' || verb === 'find'
  const seen = new Set()
  for (const [v, win] of [['1h', REFERENCE_WINDOW], ['7d', preset('7d')]]) {
    for (const e of ENDPOINTS) {
      const listed = new Map(callsOf(e.service, e.endpoint).map(c => [c.name, c]))
      const groups = errorGroupsForWindow(win, { side: 'server', service: e.service }).filter(g => g.endpoint === e.endpoint)
      for (const row of groups.flatMap(g => errorSamplesFor(g, win, 2))) {
        const at = `${v} ${e.service} ${e.endpoint}: ${row.exception}`
        const spans = buildTrace(row.traceId).spans.filter(s => s.service === e.service)
        const calls = spans.filter(s => s.kind === 'client')
        for (const c of calls) {
          assert.ok(listed.has(c.name), `${at}: ${c.name} is not in ${[...listed.keys()].join(', ')}`)
          assert.equal(c.tags['db.system'], listed.get(c.name).db?.system, `${at}: ${c.name}`)
        }
        if (calls.some(c => c.exception)) { seen.add('call'); continue }
        // No call got as far as leaving: a connection could not be had, for a
        // statement the endpoint does make, which the stack names too.
        const [, op] = spans.at(-1).name.match(/Dao\.(find|save)$/) ?? []
        const table = e.service === 'payment-service' ? 'payments.transactions' : `cubedemo.${e.service.split('-')[0]}`
        const verbs = [...listed.keys()].filter(n => n.endsWith(` ${table}`)).map(n => n.split(' ')[0])
        assert.ok(verbs.some(x => read(x) === (op === 'find')), `${at}: ${spans.at(-1).name}, and it only ${verbs.join(', ')}s ${table}`)
        assert.match(row.stacktrace, op === 'find' ? /Repository\.findById\(/ : /Repository\.save\(/, at)
        seen.add(op)
      }
    }
  }
  assert.deepEqual([...seen].sort(), ['call', 'find', 'save'], 'one of every kind')
})

test('one object per endpoint, so Compare keeps its chart, and none for an endpoint that is not the service\'s', () => {
  for (const e of ENDPOINTS) assert.equal(endpointDetail(e.service, e.endpoint), endpointDetail(e.service, e.endpoint))
  assert.equal(endpointDetail('order-service', 'POST /v1/payments'), null, 'not one of its endpoints')
  assert.equal(endpointDetail('billing-legacy', 'GET /'), null)
})
