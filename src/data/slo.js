// How much of each objective's budget is left, and how fast it is going
// (docs/slo/DESIGN.md 5.4).
//
// One tally per endpoint: how many requests it answered, how many failed and
// how many were slower than its threshold, minute by minute, off the same
// profiles every chart on the platform samples. The /slo table, the budget the
// Detail tab draws and the burn-rate rules Alerts evaluates are readings of
// that tally, so none of them can part from another, and none of them has a
// history of its own to keep in step.
//
// It counts requests. A chart's error rate averages minutes, which is why the
// Detail tab's card says 5.8% for an hour this puts at 6.2%: a busy bad minute
// is one bad minute to an average, and many failed requests to a budget.
//
// Reads its targets as handed (`config`, the alerts store's `slos` and
// `sloTargets`) and never imports alerts.js, whose rules read this.

import { BASE_TIME, minuteInstant } from './timeWindow'
import { endpointAt, endpointsOf, findEndpoint } from './endpoints'
import { services } from './services'
import { sortedBy } from '@/hooks/useSortedRows'
import { SIGMA, lognormalCdf, lognormalFromP90 } from '@/utils/latencyBuckets'
import { csvCell } from '@/utils/explore/csv'
import { statusForBudgetSpent } from '@/utils/status'
import { formatLocal } from '@/utils/timeRange'
import { keepRecent } from '@/utils/slo/keepRecent'
import { sloStateOf } from '@/utils/slo/sloState'
import { downtimeTargetFor, serviceTargetFor, targetFor } from '@/utils/slo/targets'

const MIN = 60
const HOUR = 3600
const DAY = 86400

/** How far back the counts go. */
export const RECORD_DAYS = 365
/** The rolling window every budget is judged over: production's burn charts' own. */
export const BUDGET_DAYS = 28
const BUDGET_SEC = BUDGET_DAYS * DAY

const NOW_MS = BASE_TIME.getTime()
/**
 * The end of the minute in progress, unix seconds. That minute counts whole, as
 * an alert rule evaluated in it reads it (alerts.js burnSeries), so a rule and
 * the page it came from say the same number.
 */
export const SLO_NOW = Math.floor(NOW_MS / 1000 / MIN) * MIN + MIN

// A local date, `back` days, or one of the calendar units below, before today.
// Through Date rather than by seconds, so a day a clock change made 23 hours
// long is still one day.
const dateSec = (y, m, d, h = 0) => Math.floor(new Date(y, m, d, h).getTime() / 1000)
const TODAY = new Date(NOW_MS)
const midnight = back => dateSec(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - back)

/** The first minute counted: a local midnight. */
export const RECORD_START = midnight(RECORD_DAYS)

// ---------- The tally ----------

// Minute by minute for the days a rule is evaluated over and every preset
// reaches (nine midnights back holds alerts.js's eight-day horizon and the six
// hours before it), and by the hour before that, where only whole days are
// read. Sampling the hour moves a day's share by less than 0.0005 points and
// makes a year of one endpoint 20,000 slots instead of 525,000.
const MINUTES_FROM = midnight(9)
const HOURS = Math.ceil((MINUTES_FROM - RECORD_START) / HOUR)
const SLOTS = HOURS + (SLO_NOW - MINUTES_FROM) / MIN
const slotStart = i => (i < HOURS ? RECORD_START + i * HOUR : MINUTES_FROM + (i - HOURS) * MIN)

// Running totals, so any span is two lookups. `ok` is requests that did not
// fail: a failed request is not also a slow one, as production counts them.
// The p90 of each slot is kept because it is the same for every threshold.
function buildTally(entry) {
  const requests = new Float64Array(SLOTS + 1)
  const failed = new Float64Array(SLOTS + 1)
  const p90 = new Float64Array(SLOTS)
  for (let i = 0; i < SLOTS; i++) {
    const t = slotStart(i)
    const at = endpointAt(entry, minuteInstant(t, NOW_MS))
    const minutes = (slotStart(i + 1) - t) / MIN
    requests[i + 1] = requests[i] + at.requests * minutes
    failed[i + 1] = failed[i] + at.failed * minutes
    p90[i] = at.p90
  }
  return { requests, failed, p90, slow: new Map() }
}

// Latency within a minute is the log-normal the Slow Requests panel draws, so
// "slower than 500 ms" here is the right-hand end of that histogram.
function buildSlow({ requests, failed, p90 }, thresholdMs) {
  const slow = new Float64Array(SLOTS + 1)
  for (let i = 0; i < SLOTS; i++) {
    const ok = requests[i + 1] - requests[i] - (failed[i + 1] - failed[i])
    slow[i + 1] = slow[i] + ok * (1 - lognormalCdf(thresholdMs, lognormalFromP90(p90[i], SIGMA)))
  }
  return slow
}

// One tally per endpoint, for the session. A threshold costs a pass of its own,
// and a drawer asks for one per keystroke, so each endpoint keeps the one in
// force and the last eight others.
const KEPT_THRESHOLDS = 9
const tallies = new WeakMap()
function tallyOf(entry) {
  if (!tallies.has(entry)) tallies.set(entry, buildTally(entry))
  return tallies.get(entry)
}
const slowTally = (tally, thresholdMs) => keepRecent(tally.slow, thresholdMs, KEPT_THRESHOLDS, () => buildSlow(tally, thresholdMs))

// A running total read at any second, slots taken as even throughout. Nothing
// is counted before the record or after now.
function readAt(prefix, tSec) {
  const t = Math.min(SLO_NOW, Math.max(RECORD_START, tSec))
  const x = t < MINUTES_FROM ? (t - RECORD_START) / HOUR : HOURS + (t - MINUTES_FROM) / MIN
  const i = Math.min(SLOTS - 1, Math.floor(x))
  // A zone whose clocks move by half an hour leaves the last hour short.
  const length = i < HOURS ? (slotStart(i + 1) - slotStart(i)) / HOUR : 1
  return prefix[i] + (prefix[i + 1] - prefix[i]) * Math.min(1, (x - i) / length)
}

/**
 * What happened to an endpoint's requests in `[from, to)`: `{ requests, failed,
 * slow }`, not rounded. `slow` is of the requests that did not fail, and null
 * when there is no threshold to be slower than.
 */
export function countsBetween(entry, thresholdMs, from, to) {
  const tally = tallyOf(entry)
  const between = prefix => (to > from ? readAt(prefix, to) - readAt(prefix, from) : 0)
  return {
    requests: between(tally.requests),
    failed: between(tally.failed),
    slow: thresholdMs > 0 ? between(slowTally(tally, thresholdMs)) : null,
  }
}

// What a share is of, and what counts against it.
const sumOf = (counts, objective) => (objective === 'latency'
  ? { of: counts.requests - counts.failed, bad: counts.slow }
  : { of: counts.requests, bad: counts.failed })

/** The share of requests that failed, or were slow, in percent; null when there were none to judge. */
export function shareOf(counts, objective) {
  const { of, bad } = sumOf(counts, objective)
  return of > 0 && bad != null ? (100 * bad) / of : null
}

const readShare = (entry, objective, target, from, to) => shareOf(countsBetween(entry, objective === 'latency' ? target.thresholdMs : null, from, to), objective)

// ---------- The budget ----------
//
// `target` throughout is one objective's: `targetFor(…).error` or `.latency`.

/**
 * The budget as it stood at `t`, over the 28 days before it: `{ spent, left,
 * allowed, used, requests }`. `spent` and `left` are percent (left goes below
 * zero when it is overspent), `allowed` and `used` are requests. Null figures
 * when the objective is not counted or nothing was served.
 */
export function budgetAt(entry, objective, target, t = SLO_NOW) {
  const counts = countsBetween(entry, objective === 'latency' ? target.thresholdMs : null, t - BUDGET_SEC, t)
  const share = shareOf(counts, objective)
  const { of, bad } = sumOf(counts, objective)
  if (!target.budget || share == null) return { spent: null, left: null, allowed: null, used: bad, requests: counts.requests }
  const spent = (100 * share) / target.budget
  return { spent, left: 100 - spent, allowed: (of * target.budget) / 100, used: bad, requests: counts.requests }
}

/**
 * Production's two burn-rate pairs (it links the SRE workbook): over 14.4 times
 * the allowed rate for an hour spends about 2% of a 28-day budget in that hour,
 * over 6 times for six hours about 5%. The short window of each is what says it
 * is still going on. Alerts makes its rules from these.
 */
export const BURNS = [
  { speed: 'fast', long: 3600, short: 300, factor: 14.4 },
  { speed: 'slow', long: 21600, short: 1800, factor: 6 },
]

/**
 * How many times faster than allowed an objective was being spent at `t`: the
 * lower of the rate over `longSec` and over `shortSec`, both ending there. Null
 * when it is not counted or there was nothing to count.
 */
export function burnRate(entry, objective, target, t, longSec, shortSec) {
  if (!target.budget) return null
  const long = readShare(entry, objective, target, t - longSec, t)
  const short = readShare(entry, objective, target, t - shortSec, t)
  return long == null || short == null ? null : Math.min(long, short) / target.budget
}

/**
 * Whether the condition of a burn-rate alert holds now, alerts on or off:
 * `{ speed, rate, runsOutMin }`, or null. `runsOutMin` is how long what is left
 * would last at the rate of the last five minutes: 0 when nothing is left, null
 * when nothing went wrong in them.
 */
export function burningNow(entry, objective, target, t = SLO_NOW) {
  for (const { speed, long, short, factor } of BURNS) {
    const rate = burnRate(entry, objective, target, t, long, short)
    if (!(rate > factor)) continue
    const { allowed, used } = budgetAt(entry, objective, target, t)
    const recent = sumOf(countsBetween(entry, objective === 'latency' ? target.thresholdMs : null, t - 300, t), objective).bad / 5
    return { speed, rate, runsOutMin: allowed <= used ? 0 : recent > 0 ? (allowed - used) / recent : null }
  }
  return null
}

// ---------- One objective, judged ----------

// Budget left as it is printed. The order is taken from it too, so two
// endpoints that both read 50% sort by name and not by the noise behind them.
const printed = pct => (pct == null ? null : Math.round(pct * 10) / 10)

function judge(entry, objective, target) {
  const budget = budgetAt(entry, objective, target)
  const burning = target.counted ? burningNow(entry, objective, target) : null
  return {
    target,
    budget,
    // An hour ago, which is what says whether it is going anywhere.
    leftBefore: budgetAt(entry, objective, target, SLO_NOW - HOUR).left,
    burning,
    state: sloStateOf({ spent: budget.spent, burning, counted: target.counted }),
  }
}

const byWorst = (a, b) => a.state.rank - b.state.rank
  || (printed(a.budget.left) ?? Infinity) - (printed(b.budget.left) ?? Infinity) || 0
const nameOf = r => r.endpoint ?? r.service
const worstFirst = (a, b) => byWorst(a, b) || nameOf(a).localeCompare(nameOf(b)) || a.service.localeCompare(b.service)

const judgedEndpoints = (service, objective, config) => endpointsOf(service)
  .map((entry) => {
    const { slo, ...targets } = targetFor(service, entry.endpoint, config)
    return { service, endpoint: entry.endpoint, entry, slo, objective, ...judge(entry, objective, targets[objective]) }
  })
  .sort(worstFirst)

/**
 * Both objectives of one endpoint, for its page: `{ error, latency }`, each
 * `{ target, budget, leftBefore, burning, state, slo }`; null for an endpoint
 * the service does not have.
 */
export function endpointBudgets(service, endpoint, config) {
  const entry = findEndpoint(service, endpoint)
  if (!entry) return null
  const { slo, error, latency } = targetFor(service, endpoint, config)
  return { error: { ...judge(entry, 'error', error), slo }, latency: { ...judge(entry, 'latency', latency), slo } }
}

/**
 * What is burning that was not already missed an hour ago, worst first: news.
 * An endpoint that has never met its target burns at the same rate for ever; it
 * is a target to fix, and beside an incident it would only bury it.
 */
export function burningObjectives(config) {
  return services
    .flatMap(s => ['error', 'latency'].flatMap(objective => judgedEndpoints(s.id, objective, config)))
    .filter(o => o.burning && !(o.leftBefore <= 0))
    .sort(worstFirst)
}

/** How many endpoints, over every service, are in trouble: `{ latency, error, downtime }`, each `{ missed, atRisk }`. */
export function sloCounts(config) {
  const count = (states) => ({
    missed: states.filter(s => s.id === 'missed').length,
    atRisk: states.filter(s => s.id === 'at-risk').length,
  })
  const over = objective => count(services.flatMap(s => judgedEndpoints(s.id, objective, config).map(o => o.state)))
  return { latency: over('latency'), error: over('error'), downtime: count([downtimeRow(config, []).state]) }
}

/**
 * What a target would have meant, for the drawer to say as it is typed:
 * `{ spent, daysOver, days }`, over 28 days and over the last seven whole ones.
 */
export function previewTarget(entry, objective, target) {
  const days = periodsFor('days', 7).periods.filter(p => !p.partial)
  return {
    spent: budgetAt(entry, objective, target).spent,
    daysOver: days.filter(p => isOver(readShare(entry, objective, target, p.from, p.to), target.budget)).length,
    days: days.length,
  }
}

/**
 * How much of the budget was spent at each point of a window, in the rows
 * `windowSeries` makes. Each reads the 28 days before its bucket CLOSED. A
 * window that runs up to now closes its last bucket where the minute in
 * progress starts; that one reads to now, so the line ends on the figure
 * printed beside it. Null before the record starts and in what is still to come.
 */
export function budgetSpentSeries(entry, objective, target, win) {
  return win.buckets.map((b) => {
    const closed = b.t + b.durMin * MIN
    const t = closed >= SLO_NOW - MIN ? SLO_NOW : closed
    const spent = b.future || t <= RECORD_START ? null : budgetAt(entry, objective, target, t).spent
    return { m: b.m, t: b.t, label: b.label, exactTime: b.exactTime, value: spent }
  })
}

// ---------- Periods ----------

const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
const local = (sec, pattern) => formatLocal(sec * 1000, pattern)
const dayText = sec => `${local(sec, 'MMM')} ${new Date(sec * 1000).getDate()}`
// Noon of the day before, so no clock change can put it on another date.
const lastDayOf = to => to - DAY / 2

const UNITS = {
  days: {
    start: back => midnight(back),
    partial: () => 'Today so far',
    key: from => local(from, 'yyyy-MM-dd'),
    label: from => dayText(from),
    title: from => dayName.format(from * 1000),
  },
  weeks: {
    // From Sunday, as production's are.
    start: back => dateSec(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - TODAY.getDay() - 7 * back),
    partial: () => 'This week so far',
    key: (from, last) => `${local(from, 'yyyy-MM-dd')} to ${local(last, 'yyyy-MM-dd')}`,
    label: (from, last) => {
      const same = new Date(from * 1000).getMonth() === new Date(last * 1000).getMonth()
      return `${dayText(from)}-${same ? new Date(last * 1000).getDate() : dayText(last)}`
    },
    title: (from, last) => `${dayName.format(from * 1000)} to ${dayName.format(last * 1000)}`,
  },
  months: {
    start: back => dateSec(TODAY.getFullYear(), TODAY.getMonth() - back, 1),
    partial: from => `${monthName.format(from * 1000).split(' ')[0]} so far`,
    key: from => local(from, 'yyyy-MM'),
    label: from => local(from, new Date(from * 1000).getFullYear() === TODAY.getFullYear() ? 'MMM' : 'MMM yyyy'),
    title: from => monthName.format(from * 1000),
  },
}

/**
 * The columns: the period in progress, then `count` whole ones, newest first,
 * as `{ key, from, to, label, title, partial }` (`key` is the period's date in
 * a file, `label` its header, `title` it in full). They stop at the oldest the
 * record covers whole; `missing` is how many were asked for beyond it.
 */
export function periodsFor(unit, count) {
  const u = UNITS[unit] ?? UNITS.days
  const periods = []
  for (let i = 0; i <= count; i++) {
    const from = u.start(i)
    if (i > 0 && from < RECORD_START) break
    const to = i === 0 ? SLO_NOW : u.start(i - 1)
    const last = i === 0 ? NOW_MS / 1000 : lastDayOf(to)
    const title = u.title(from, last)
    periods.push({ key: u.key(from, last), from, to, label: i === 0 ? u.partial(from) : u.label(from, last), title: i === 0 ? `${title}, so far` : title, partial: i === 0 })
  }
  return { periods, missing: count - (periods.length - 1) }
}

// ---------- The table ----------

const isOver = (share, budget) => share != null && budget > 0 && (100 * share) / budget >= 100
const scaled = (share, budget) => (share == null || !budget ? null : (100 * share) / budget)

// What a header sorts by (SortableTable's `sortKey`): one plain value each.
const sortFields = (r, cells) => ({
  name: nameOf(r),
  // Highest first is a header's first click, and worst first is what it means.
  urgency: 5 - r.state.rank,
  targetBudget: r.target.budget,
  left: printed(r.budget.left),
  ...Object.fromEntries(cells.map((c, i) => [`share${i}`, c.share])),
})

function endpointRow(o, periods) {
  const cells = periods.map((p) => {
    const counts = countsBetween(o.entry, o.objective === 'latency' ? o.target.thresholdMs : null, p.from, p.to)
    const share = shareOf(counts, o.objective)
    const { of, bad } = sumOf(counts, o.objective)
    const over = isOver(share, o.target.budget)
    return { share, requests: counts.requests, bad, of, over, endpointsOver: [], status: statusForBudgetSpent(scaled(share, o.target.budget)) }
  })
  const { entry: _, ...row } = o
  return { key: `${o.service} ${o.endpoint}`, ...row, worst: null, cells, ...sortFields(row, cells) }
}

// A service is as well off as its worst endpoint: pooled, a broken small one
// hides behind a busy healthy one. Its cells do pool, as the share a reader
// expects beside a service's name, but carry no colour for it, only which
// endpoints were over their own target. An endpoint left out on purpose is left
// out of the share too, which would otherwise be mostly its own; with every one
// of them left out there is no verdict to spoil, and they all pool again.
function serviceRow(service, objective, periods, config) {
  const endpoints = judgedEndpoints(service, objective, config).map(o => endpointRow(o, periods))
  const [worst] = endpoints
  const counted = endpoints.filter(e => e.target.counted)
  const cells = periods.map((_, i) => {
    const each = (counted.length ? counted : endpoints).map(e => e.cells[i])
    // Null when there was no saying what is slow, which is not none of them.
    const total = key => (each.some(c => c[key] == null) ? null : each.reduce((a, c) => a + c[key], 0))
    const endpointsOver = endpoints.filter(e => e.cells[i].over).map(e => ({ endpoint: e.endpoint, share: e.cells[i].share, budget: e.target.budget }))
    const [of, bad] = [total('of'), total('bad')]
    return {
      share: of > 0 && bad != null ? (100 * bad) / of : null, requests: total('requests'), bad, of,
      over: endpointsOver.length > 0, endpointsOver, status: 'neutral',
    }
  })
  const row = {
    service, endpoint: null, objective,
    state: worst.state, burning: worst.burning, budget: worst.budget, leftBefore: worst.leftBefore,
    target: serviceTargetFor(service, config)[objective],
    slo: null, worst,
    endpoints: endpoints.length,
    leftOut: endpoints.filter(e => !e.target.counted).map(e => e.endpoint),
    inTrouble: endpoints.filter(e => e.state.id === 'missed' || e.state.id === 'at-risk').length,
    ownTargets: endpoints.filter(e => e.target.from === 'endpoint').length,
  }
  return { key: service, ...row, cells, ...sortFields(row, cells) }
}

// CubeAPM's own outages, days back and minutes long, each from three in the
// morning. Production's nine durations, all of them over a fortnight ago, so no
// other page has one to explain.
const OUTAGES = [[16, 5], [33, 3], [47, 11], [62, 7], [81, 104], [118, 16], [173, 31], [214, 5], [290, 4]].map(([back, minutes]) => {
  const from = dateSec(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - back, 3)
  return { from, to: from + minutes * MIN }
})
const downMinutes = (from, to) => OUTAGES.reduce((a, o) => a + Math.max(0, Math.min(to, o.to) - Math.max(from, o.from)), 0) / MIN

// The same row over minutes in place of requests: `requests` is null, and `bad`
// and the budget's `used` and `allowed` are minutes.
function downtimeRow(config, periods) {
  const { budget } = downtimeTargetFor(config)
  const share = (from, to) => (100 * downMinutes(from, to)) / ((to - from) / MIN)
  const spentAt = t => scaled(share(t - BUDGET_SEC, t), budget)
  const spent = spentAt(SLO_NOW)
  const cells = periods.map(p => {
    const s = share(p.from, p.to)
    return {
      share: s, requests: null, bad: downMinutes(p.from, p.to), of: (p.to - p.from) / MIN,
      over: isOver(s, budget), endpointsOver: [], status: statusForBudgetSpent(scaled(s, budget)),
    }
  })
  const row = {
    service: 'CubeAPM', endpoint: null, objective: 'downtime',
    state: sloStateOf({ spent, counted: budget != null }), burning: null,
    target: { budget, counted: budget != null, from: 'global' },
    budget: {
      spent, left: spent == null ? null : 100 - spent, requests: null,
      allowed: budget == null ? null : (BUDGET_SEC / MIN) * (budget / 100), used: downMinutes(SLO_NOW - BUDGET_SEC, SLO_NOW),
    },
    leftBefore: spent == null ? null : 100 - spentAt(SLO_NOW - HOUR),
    slo: null, worst: null,
  }
  return { key: 'cubeapm', ...row, cells, ...sortFields(row, cells) }
}

/**
 * `/slo`'s table: `{ rows, periods, missing }`, rows worst first. `tab` is
 * 'latency', 'error' or 'downtime'; with a `service` the rows are its endpoints,
 * else every service. `config` is the store's `{ slos, sloTargets }`.
 *
 * A row is `{ key, service, endpoint, objective, state, burning, target, slo,
 * budget, leftBefore, worst, cells }`: `budget` as `budgetAt` gives it, `worst`
 * the endpoint row a service is judged by, which carries its own target. A
 * service's adds `endpoints`, `leftOut` (the ones not counted, by name, whose
 * requests are not in its cells), `inTrouble` (how many are Missed or At risk)
 * and `ownTargets`. A cell, one per period, is `{ share, requests, bad, of, over,
 * endpointsOver, status }`: `bad` of `of` failed or were slow, `over` when the
 * period was over target, `endpointsOver` naming whose. And the sort fields:
 * `name`, `urgency`, `targetBudget`, `left`, and `share0`, `share1`… by period.
 */
export function sloTable({ tab = 'latency', service = null, unit = 'days', count = 7, config }) {
  const { periods, missing } = periodsFor(unit, count)
  const rows = tab === 'downtime' ? [downtimeRow(config, periods)]
    : service ? judgedEndpoints(service, tab, config).map(o => endpointRow(o, periods))
      : services.map(s => serviceRow(s.id, tab, periods, config)).sort(worstFirst)
  return { rows, periods, missing }
}

// ---------- The file ----------

// Plain numbers, four decimals at most, nothing for what is not known.
const plain = v => (v == null || !Number.isFinite(v) ? '' : Number(v.toFixed(4)))
const FROM_WORDS = { endpoint: 'Own target', service: 'Service default', global: 'Global default' }

/**
 * The sort the file follows, kept beside the table it was made on: `sorted` is
 * `{ of, sort }`, `of` naming that table. Another table (a tab, a service, a
 * unit) starts worst first, and so does the first one on coming back to it, as
 * SortableTable does when it is drawn anew.
 */
export const sortOn = (sorted, of) => (sorted.of === of ? sorted : { of, sort: null })

/**
 * The table as a file: every row it is given, in the order on screen (`sort` is
 * SortableTable's `{ key, dir }`, null for worst first). Units are in the
 * headers and never in a cell, so a spreadsheet reads each column as numbers.
 *
 * A service is judged by its worst endpoint, so its row names that endpoint and
 * the target the budget spent is of, and each period counts the endpoints that
 * were over theirs: the "1 of 5 over" on screen.
 */
export function sloCsv({ rows, periods }, tab, sort = null) {
  const amount = tab === 'downtime' ? 'minutes' : 'requests'
  const services = rows.some(r => r.worst)
  const threshold = head => (tab === 'latency' ? [head] : [])
  const targetOf = target => [plain(target?.budget), ...(tab === 'latency' ? [plain(target?.thresholdMs)] : [])]
  const header = [
    'Service', 'Endpoint', 'State', 'Budget (%)', ...threshold('Threshold (ms)'), 'Target from',
    ...(services
      ? ['Worst endpoint', 'Worst endpoint budget (%)', ...threshold('Worst endpoint threshold (ms)'), `Worst endpoint budget spent in ${BUDGET_DAYS} days (%)`]
      : [`Budget spent in ${BUDGET_DAYS} days (%)`]),
    ...periods.flatMap(p => [`${p.key} (%)`, `${p.key} ${amount}`, ...(services ? [`${p.key} endpoints over`] : [])].map(h => (p.partial ? `${h} so far` : h))),
  ]
  const lines = sortedBy(rows, sort).map((r) => {
    const worst = r.worst?.target.counted ? r.worst : null
    return [
      r.service, r.endpoint, r.state.label, ...targetOf(r.target), FROM_WORDS[r.target.from],
      ...(services ? [worst?.endpoint, ...targetOf(worst?.target)] : []), plain(r.budget.spent),
      ...r.cells.flatMap(c => [
        plain(c.share), plain(tab === 'downtime' ? c.bad : c.requests == null ? null : Math.round(c.requests)),
        ...(services ? [c.share == null ? '' : c.endpointsOver.length] : []),
      ]),
    ]
  })
  return [header, ...lines].map(line => line.map(csvCell).join(',')).join('\n')
}
