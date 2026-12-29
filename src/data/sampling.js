// Smart sampling: which traces are kept, and why
// (docs/decisions/smart-sampling.md).
//
// CubeAPM decides when a trace ends. It keeps the ones worth reading and drops
// the rest; the rates, errors and latencies every other page draws are counted
// before that, so none of them depends on it. Production has the behaviour and
// two settings for it, and no page. This module is what the page reads.
//
// Nothing here is a volume of its own. What was seen is what other pages
// already count, split by what the sampler makes of it:
//
//   - Requests and slow requests are the SLO page's tally (slo.js), one per
//     endpoint, minute by minute.
//   - Failed requests are the Errors page's Server side (errors.js), one count
//     per kind: a service, an endpoint and an exception type, which is what
//     production's setting counts per as well.
//   - A decision's trace is one of theirs too, a modelled request
//     (requestLatency.js) or an error's sample, so it opens.
//
// Four reasons to keep a trace, asked in this order. A failed request is judged
// as an error and nothing else, as the SLO page never counts one as slow too.
//
//   error     Every kind of error, every five minutes: all of them while there
//             are few, a smaller share the more often one repeats, never none.
//   slow      Slower than the endpoint's own usual 99th percentile. All of
//             them: what made a request slow differs from one to the next.
//   rare      An endpoint so quiet that the steady sample would hardly see it
//             keeps ten in five minutes whatever they are.
//   baseline  One in fifty of the rest, so normal has something to be read
//             against.

import { BASE_TIME, INCIDENT_START_MIN, minuteInstant, resolveWindow, valueAtWeight } from './timeWindow'
import { endpointAt, endpointsOf, findEndpoint } from './endpoints'
import { errorSamplesFor, errorSeriesForWindow, groupErrorSeries, previousWindow } from './errors'
import { endpointModel, requestSample } from './requestLatency'
import { services } from './services'
import { countsBetween } from './slo'
import { SIGMA, lognormalFromP90, lognormalQuantile } from '@/utils/latencyBuckets'
import { largestRemainder } from '@/utils/apportion'

/**
 * Production's two settings, under its own names: `disabled` is
 * `collector.sampling.disable`, `errorCount` is `collector.sampling.error-count`
 * and 0 there is its dynamic sampling. These are its defaults.
 */
export const SAMPLING_DEFAULTS = Object.freeze({ disabled: false, errorCount: 0 })

/** Why a trace is kept, in the order they are asked. */
export const REASONS = Object.freeze(['error', 'slow', 'rare', 'baseline'])

/** The one reason there is with sampling off, when nothing is asked. */
export const UNSAMPLED = 'all'

/** The sampling window: what "lately" is, for errors and for quiet endpoints. */
export const WINDOW_MIN = 5
const MIN = 60
const WINDOW_SEC = WINDOW_MIN * MIN

const SLOW_QUANTILE = 0.99
/** One in this many of an endpoint's ordinary requests is kept. */
export const BASELINE_ONE_IN = 50
/** How many a quiet endpoint keeps in a sampling window, if it has that many. */
export const RARE_KEPT = 10
// Errors of one kind in a window that are all kept, before the share falls.
const ALL_KEPT = 10

const BASE_MS = BASE_TIME.getTime()

/* ---------- the rules ---------- */

/**
 * How many of `n` errors of one kind in one sampling window are kept. Fixed at
 * `errorCount`, or dynamic: all of the first ten, then fewer and fewer as they
 * repeat, so 40 keep 24 and 1,000 keep 56. It never falls as `n` grows, which
 * makes it a rule for errors as they arrive too: the nth is kept when n of them
 * keep one more than n - 1 did.
 */
export function errorsKeptOf(n, errorCount = SAMPLING_DEFAULTS.errorCount) {
  if (!(n > 0)) return 0
  if (errorCount > 0) return Math.min(n, errorCount)
  return n <= ALL_KEPT ? n : Math.round(ALL_KEPT * (1 + Math.log(n / ALL_KEPT)))
}

/**
 * An endpoint's own normal, with the incident left out: `usualMs`, what its
 * middle request takes, and `slowMs`, its usual 99th percentile, over which a
 * request is slow.
 */
export function usualLatency(entry) {
  const dist = lognormalFromP90(valueAtWeight(entry.p90, 0), SIGMA)
  return { usualMs: lognormalQuantile(0.5, dist), slowMs: lognormalQuantile(SLOW_QUANTILE, dist) }
}

// The share of an endpoint's ordinary requests kept because it is quiet, from
// how many it has in a sampling window: what the steady sample leaves short of
// ten. None from 500 on, where that sample is ten by itself.
function rareShareOf(perWindow) {
  if (!(perWindow > 0)) return 0
  return Math.max(0, Math.min(RARE_KEPT, perWindow) - perWindow / BASELINE_ONE_IN) / perWindow
}

/* ---------- what was seen, and what was kept ---------- */

const MEMO = new WeakMap()
function memo(win, key, build) {
  let m = MEMO.get(win)
  if (!m) MEMO.set(win, (m = new Map()))
  if (!m.has(key)) m.set(key, build())
  return m.get(key)
}

/** The last second of the window there is anything in. */
const endOf = win => Math.min(win.end, win.nowSec)
const incidentStartOf = win => win.nowSec - INCIDENT_START_MIN * 60

const sum = seq => seq.reduce((a, v) => a + (v ?? 0), 0)

// Whole numbers whose running total is the floats' own, rounded.
function carryRound(seq) {
  let acc = 0
  let prev = 0
  return seq.map((v) => {
    if (v == null) return null
    acc += v
    const r = Math.round(acc)
    const out = r - prev
    prev = r
    return out
  })
}

// The window's failed requests by kind: the rows of the Errors page's Server
// tab, one per service, endpoint and exception.
const errorKinds = win => memo(win, 'kinds', () => groupErrorSeries(errorSeriesForWindow(win, 'server'), win))

// The hour that ends where the window does, in minutes, by kind: when in a wide
// bucket the incident's errors came. Null for a window drawn in minutes itself,
// and for one that ends before the incident.
const lastHourKinds = win => memo(win, 'lastHour', () => {
  const end = endOf(win)
  if (win.step <= MIN || end <= incidentStartOf(win)) return null
  const hour = resolveWindow({ kind: 'absolute', from: (end - 3600) * 1000, to: end * 1000 })
  return new Map(errorKinds(hour).map(k => [k.id, k.series.map((p, i) => ({ t: p.t, sec: hour.buckets[i].durMin * MIN, n: p.value ?? 0 }))]))
})

// How much of `minutes` fell in [from, to), a minute an edge cuts by its share.
// Where they hold nothing, by the clock: a sliver of a count a second, too small
// to move one that is there.
const weightIn = (minutes, from, to) => minutes.reduce(
  (a, m) => a + (m.n * Math.max(0, Math.min(to, m.t + m.sec) - Math.max(from, m.t))) / m.sec, 1e-6 * (to - from),
)

/**
 * One kind's kept errors, bucket by bucket. The sampling windows are counted
 * back from the end of the range, so the newest is a whole one.
 *
 * Errors only the incident throws came in its minutes, however wide the bucket
 * that holds them (errors.js counts them there), and thickly in some of those.
 * So a bucket wider than a minute is split over its windows as the last hour's
 * minutes were. Split evenly, the same outage kept fewer over six hours than
 * over the one that holds all of it.
 */
function errorsKeptIn(win, kind, errorCount) {
  const end = endOf(win)
  const incidentStart = incidentStartOf(win)
  const incidentOnly = kind.firstSeenMs >= incidentStart * 1000
  const minutes = incidentOnly ? lastHourKinds(win)?.get(kind.id) : null
  const seenIn = new Map()
  const keep = (w, n) => {
    const before = seenIn.get(w) ?? 0
    seenIn.set(w, before + n)
    return errorsKeptOf(before + n, errorCount) - errorsKeptOf(before, errorCount)
  }
  return win.buckets.map((b, i) => {
    const n = kind.series[i].value
    if (n == null) return null
    if (!n) return 0
    const to = Math.min(end, b.t + Math.round(b.durMin * MIN))
    const from = incidentOnly ? Math.min(to, Math.max(b.t, incidentStart)) : b.t
    if (!incidentOnly && win.step > WINDOW_SEC) {
      // Several sampling windows in one bucket, and the count spread over them.
      const parts = Math.max(1, Math.round((to - from) / WINDOW_SEC))
      const over = n % parts
      return over * errorsKeptOf(Math.floor(n / parts) + 1, errorCount) + (parts - over) * errorsKeptOf(Math.floor(n / parts), errorCount)
    }
    // The windows the bucket reaches into, oldest first.
    const spans = []
    for (let w = Math.max(0, Math.ceil((end - from) / WINDOW_SEC) - 1); w >= 0; w--) {
      const lo = Math.max(from, end - (w + 1) * WINDOW_SEC)
      const hi = Math.min(to, end - w * WINDOW_SEC)
      if (spans.length && hi <= lo) break
      spans.push({ w, weight: weightIn(minutes ?? [], lo, hi) })
    }
    const counts = spans.length > 1 ? largestRemainder(spans.map(x => x.weight), n) : [n]
    return sum(spans.map((x, j) => keep(x.w, counts[j])))
  })
}

// One endpoint over a window: whole numbers a bucket, and what they add up to.
// Seen is the sum of its parts, dropped among them, so in no bucket can more be
// kept than was seen.
function endpointIn(win, entry, { disabled, errorCount }) {
  const { usualMs, slowMs } = usualLatency(entry)
  const kinds = errorKinds(win).filter(k => k.service === entry.service && k.endpoint === entry.endpoint)
  const end = endOf(win)
  const errors = win.buckets.map((b, i) => (b.future ? null : sum(kinds.map(k => k.series[i].value))))
  const slow = []
  const rare = []
  const baseline = []
  const dropped = []
  win.buckets.forEach((b, i) => {
    if (b.future) { for (const seq of [slow, rare, baseline, dropped]) seq.push(null); return }
    const to = Math.min(end, b.t + Math.round(b.durMin * MIN))
    const c = countsBetween(entry, slowMs, b.t, to)
    const ok = Math.max(0, c.requests - errors[i])
    const answered = c.requests - c.failed
    const late = answered > 0 ? ok * (c.slow / answered) : 0
    const rest = ok - late
    const rarely = rest * rareShareOf((rest / b.durMin) * WINDOW_MIN)
    slow.push(late)
    rare.push(rarely)
    baseline.push(rest / BASELINE_ONE_IN)
    dropped.push(rest - rarely - rest / BASELINE_ONE_IN)
  })
  const parts = { slow: carryRound(slow), rare: carryRound(rare), baseline: carryRound(baseline), dropped: carryRound(dropped) }
  const keptErrors = kinds.map(k => (disabled ? k.series.map(p => p.value) : errorsKeptIn(win, k, errorCount)))
  const error = errors.map((v, i) => (v == null ? null : sum(keptErrors.map(seq => seq[i]))))

  const buckets = win.buckets.map((b, i) => {
    if (b.future) return null
    const seen = errors[i] + parts.slow[i] + parts.rare[i] + parts.baseline[i] + parts.dropped[i]
    if (disabled) return { seen, kept: seen, dropped: 0, [UNSAMPLED]: seen }
    const kept = error[i] + parts.slow[i] + parts.rare[i] + parts.baseline[i]
    return { seen, kept, dropped: seen - kept, error: error[i], slow: parts.slow[i], rare: parts.rare[i], baseline: parts.baseline[i] }
  })
  return {
    service: entry.service,
    endpoint: entry.endpoint,
    key: `${entry.service} ${entry.endpoint}`,
    ...totalOf(buckets, disabled),
    errors: sum(errors),
    errorsKept: sum(error),
    kinds: kinds.length,
    kindsKept: keptErrors.filter(seq => sum(seq) > 0).length,
    slow: sum(parts.slow),
    usualMs,
    slowMs,
    buckets,
  }
}

const keysOf = disabled => (disabled ? [UNSAMPLED] : REASONS)

// Buckets added up: how many were seen, kept and dropped, and kept for what.
function totalOf(buckets, disabled) {
  const of = key => sum(buckets.map(b => b?.[key]))
  const seen = of('seen')
  const kept = of('kept')
  return {
    seen,
    kept,
    dropped: seen - kept,
    share: seen > 0 ? (100 * kept) / seen : null,
    reasons: Object.fromEntries(keysOf(disabled).map(k => [k, of(k)])),
  }
}

// How much of what an endpoint was asked went wrong: what "worst first" is.
const wrongShare = r => (r.seen > 0 ? (r.errors + r.slow) / r.seen : 0)

/**
 * What the sampler saw and kept over a window, for every service or one:
 *
 *   { seen, kept, dropped, share, reasons, errors, errorsKept, kinds, kindsKept,
 *     slow, slowKept, series, endpoints }
 *
 * `share` is kept out of seen, in percent, null when nothing was seen.
 * `reasons` adds up to `kept`, by REASONS, or is the one UNSAMPLED with sampling
 * off. `kinds` are the kinds of error there were. `series` is a row a bucket
 * with the same names, null where nothing has happened yet, and `endpoints` a
 * row each, the most gone wrong first.
 */
export function samplingForWindow(win, { service = null, settings = SAMPLING_DEFAULTS } = {}) {
  const { disabled, errorCount } = settings
  const by = `${disabled ? 'off' : errorCount}`
  return memo(win, `${by}|${service ?? ''}`, () => {
    const rows = memo(win, `${by}|rows`, () => rowsOf(win, settings))
    return addUp(win, service ? rows.filter(r => r.service === service) : rows, disabled)
  })
}

const rowsOf = (win, settings) => services
  .flatMap(s => endpointsOf(s.id))
  .map(entry => endpointIn(win, entry, settings))
  .sort((a, b) => wrongShare(b) - wrongShare(a) || b.seen - a.seen || a.key.localeCompare(b.key))

function addUp(win, rows, disabled) {
  const keys = ['seen', 'kept', 'dropped', ...keysOf(disabled)]
  const buckets = win.buckets.map((b, i) => (b.future ? null : Object.fromEntries(keys.map(k => [k, sum(rows.map(r => r.buckets[i][k]))]))))
  const of = key => sum(rows.map(r => r[key]))
  return {
    ...totalOf(buckets, disabled),
    errors: of('errors'),
    errorsKept: of('errorsKept'),
    kinds: of('kinds'),
    kindsKept: of('kindsKept'),
    slow: of('slow'),
    slowKept: of('slow'),
    series: win.buckets.map((b, i) => ({
      m: b.m, t: b.t, label: b.label, exactTime: b.exactTime,
      ...(buckets[i] ?? Object.fromEntries(keys.map(k => [k, null]))),
    })),
    endpoints: rows,
  }
}

const PREVIOUS = new WeakMap()
/** The same figures one window earlier, over as much of it as has passed of this one. */
export function samplingBefore(win, options) {
  if (!PREVIOUS.has(win)) PREVIOUS.set(win, previousWindow(win))
  return samplingForWindow(PREVIOUS.get(win), options)
}

/* ---------- decisions, one at a time ---------- */

// Enough of an endpoint's newest requests to hold both a kept and a dropped one.
const LOOK_AT = 150

const nsOf = ms => Math.ceil(ms * 1e6)

/**
 * The newest decisions of a window's last five minutes, newest first: for each
 * endpoint, the last trace that went each way for each reason, and for each kind
 * of error the last one kept and the last one dropped. One of a kind and not
 * every one, because at ninety requests a second the newest eight are the same
 * eightieth of a second, nearly all of them dropped for one reason.
 *
 *   { id, kept, reason, service, endpoint, durationMs, status, timeMs, traceId,
 *     … what its reason is made of }
 *
 * `reason` is one of REASONS, 'repeat' for an error dropped, 'ordinary' for any
 * other, or UNSAMPLED. Only a kept one has a `traceId`: the trace of a dropped
 * request is gone. Then, by reason:
 *   error, repeat            exception, nth (its place among its kind in these
 *                            five minutes), keptSoFar (of those, itself
 *                            included)
 *   slow                     usualMs, slowMs
 *   ordinary, baseline,
 *   rare                     nth and keptSoFar, of the endpoint's ordinary ones
 */
export function decisionsForWindow(win, { service = null, settings = SAMPLING_DEFAULTS } = {}) {
  const { disabled, errorCount } = settings
  return memo(win, `decisions|${disabled ? 'off' : errorCount}|${service ?? ''}`, () => {
    const end = endOf(win)
    const from = Math.max(win.start, end - WINDOW_SEC)
    if (!(end > from)) return []
    const entries = services.filter(s => !service || s.id === service).flatMap(s => endpointsOf(s.id))
    const rows = [
      ...entries.flatMap(entry => requestDecisions(win, entry, from, end, disabled)),
      ...errorDecisions(win, from, end, service, settings),
    ]
    return rows.sort((a, b) => b.timeMs - a.timeMs || a.id.localeCompare(b.id))
  })
}

// How many of each reason a short list has: one, and a second of the two there
// is most to ask about, what failed and what is dropped.
const LATEST = { error: 2, repeat: 1, slow: 1, rare: 1, baseline: 1, ordinary: 2, [UNSAMPLED]: 8 }

/** The newest few of `decisionsForWindow`'s rows for each reason, in its order. */
export function latestDecisions(decisions) {
  const taken = {}
  return decisions.filter((d) => {
    taken[d.reason] = (taken[d.reason] ?? 0) + 1
    return taken[d.reason] <= LATEST[d.reason]
  })
}

function requestDecisions(win, entry, from, end, disabled) {
  const { service, endpoint } = entry
  const { usualMs, slowMs } = usualLatency(entry)
  const model = endpointModel(service, endpoint)
  // The minute before the end, whole: how often it is asked now.
  const perMin = endpointAt(entry, minuteInstant(end - 60, BASE_MS)).requests
  const row = (r, reason, more) => ({
    id: `${service} ${endpoint} ${reason}`, kept: reason !== 'ordinary', reason,
    service, endpoint, durationMs: r.latencyMs, status: '200', timeMs: r.timeMs,
    traceId: reason === 'ordinary' ? null : r.traceId, ...more,
  })
  const latest = band => requestSample(model, win, { ...band, toMs: end * 1000 }, 2000)

  const out = []
  const counts = countsBetween(entry, slowMs, from, end)
  // A minute first: a busy endpoint has hundreds of slow ones in five.
  const slow = latest({ loNs: nsOf(slowMs), fromMs: Math.max(from, end - 60) * 1000 })[0]
    ?? latest({ loNs: nsOf(slowMs), fromMs: from * 1000 })[0]
  if (slow) out.push(row(slow, disabled ? UNSAMPLED : 'slow', { id: `${service} ${endpoint} slow`, usualMs, slowMs }))

  const lookBack = Math.min(end - from, Math.max(5, Math.ceil((LOOK_AT * 60) / Math.max(1, perMin))))
  const ordinary = latest({ hiNs: nsOf(slowMs), fromMs: (end - lookBack) * 1000 })
  if (!ordinary.length) return out
  if (disabled) return [...out, row(ordinary[0], UNSAMPLED)]

  // Requests are taken as they come: the nth is kept when n of them earn one
  // more than n - 1 did, once by the steady sample and once more, on a quiet
  // endpoint, by what tops it up to ten.
  const total = Math.max(ordinary.length, Math.round(counts.requests - counts.failed - counts.slow))
  const share = 1 / BASELINE_ONE_IN + rareShareOf((total * WINDOW_SEC) / (end - from))
  const keptBy = n => Math.floor(n * share + 1e-9)
  const steady = n => n % BASELINE_ONE_IN === 0
  const reasonOf = n => (keptBy(n) === keptBy(n - 1) ? 'ordinary' : share * BASELINE_ONE_IN <= 1 || steady(n) ? 'baseline' : 'rare')
  const found = new Set()
  ordinary.forEach((r, i) => {
    const nth = total - i
    const reason = nth > 0 ? reasonOf(nth) : null
    if (!reason || found.has(reason)) return
    found.add(reason)
    out.push(row(r, reason, { nth, keptSoFar: keptBy(nth) }))
  })
  return out
}

function errorDecisions(win, from, end, service, { disabled, errorCount }) {
  // The page's own window when it is no longer than this, so that these are the
  // errors the Errors page has for it, one for one.
  const last = from === win.start ? win : resolveWindow({ kind: 'absolute', from: from * 1000, to: end * 1000 })
  const out = []
  for (const kind of groupErrorSeries(errorSeriesForWindow(last, 'server'), last)) {
    if ((service && kind.service !== service) || !findEndpoint(kind.service, kind.endpoint)) continue
    // Every one of them, oldest first, so its place is its number.
    const samples = errorSamplesFor(kind, last, kind.count).reverse()
    const decided = samples.map((s, i) => {
      const nth = i + 1
      const keptSoFar = errorsKeptOf(nth, errorCount)
      const kept = disabled || keptSoFar > errorsKeptOf(nth - 1, errorCount)
      return { s, nth, keptSoFar: disabled ? nth : keptSoFar, kept }
    }).reverse()
    // The ones the Errors drawer steps through open there, so none of them is
    // named here as dropped: the newest that is not one of them is.
    const offered = new Set(errorSamplesFor(kind, last).map(s => s.traceId))
    for (const kept of [true, false]) {
      const d = decided.find(x => x.kept === kept && x.s.timeMs >= from * 1000 && (kept || !offered.has(x.s.traceId)))
      if (!d) continue
      const reason = kept ? (disabled ? UNSAMPLED : 'error') : 'repeat'
      out.push({
        id: `${kind.id} ${reason}`, kept, reason,
        service: kind.service, endpoint: kind.endpoint, durationMs: d.s.durationMs, status: d.s.httpCode, timeMs: d.s.timeMs,
        traceId: kept ? d.s.traceId : null, exception: kind.exceptionShort, nth: d.nth, keptSoFar: d.keptSoFar,
      })
    }
  }
  return out
}
