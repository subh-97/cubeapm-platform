// Synthetic monitors: the addresses CubeAPM requests every 30 seconds, and
// what each check has answered since.
//
// A check records pass or fail and nothing else, as production's does: no
// status code, no response time, no error text. So a monitor's whole past is a
// list of stretches with one word each (`monitorRuns`), and every figure on
// every page — uptime, incidents, the strip, the 0 and 1 an alert rule reads,
// the gauge in Explore — is counted from that one list. Two pages cannot
// disagree about whether an address was up at 09:20.
//
// The unit is the minute, not the check: the clock this data is made from
// (timeWindow.js) is a minute wide, so both checks of one agree.
//
// Imports nothing that knows about alerts or Explore, because all three of
// them read this file.

import { BASE_TIME, INCIDENT_START_MIN, incidentWeight, noiseAt, valueAtWeight } from './timeWindow'
import { serviceProfile } from './services'
import { statusForErrorRate } from '@/utils/status'
import { resolveRange } from '@/utils/timeRange'

export const CHECK_SEC = 30

const MIN = 60
const DAY = 86400
/** The minute the page was loaded in, unix seconds. Its first check has run. */
export const MONITORS_NOW = Math.floor(BASE_TIME.getTime() / 1000 / MIN) * MIN
// The end of what is known: the current minute, which has been checked.
const END = MONITORS_NOW + MIN
// How far back answers are kept. A monitor that has not changed since then has
// been that way for "90d+": the page cannot say for how long.
const HISTORY_FROM = MONITORS_NOW - 90 * DAY
const minutesAgo = min => MONITORS_NOW - min * MIN

// ---------- The seed ----------

const SHOP = 'Cubedemo Shop'
const monitor = (id, group_name, name, url, success_codes_regex, extra) => ({
  id, group_name, name, method: 'GET', url, headers: {}, success_codes_regex, status: 'ACTIVE', ...extra,
})

/**
 * Production's record: `{ id, group_name, name, method, url, headers,
 * success_codes_regex, status }`. Three fields are ours, all optional, so that
 * an edit or a pause changes what is checked from then on and never what was:
 * `created_at` (absent on a seed, which has always been there), `pauses`
 * (`[{ from, to }]`, `to` null while it lasts) and `versions` (`[{ until, url,
 * success_codes_regex }]`, the earlier definitions, oldest first).
 */
export const MONITORS = [
  monitor(15, 'CubeAPM Public', 'Docs', 'https://docs.cubeapm.com', '200'),
  monitor(14, 'CubeAPM Public', 'Marketing Site', 'https://cubeapm.com', '200'),
  monitor(16, 'CubeAPM Public', 'Playground', 'https://playground.cubeapm.com', '200'),
  monitor(18, 'External Deps', 'Cloudflare', 'https://www.cloudflare.com', '2..'),
  monitor(19, 'External Deps', 'GitHub Status', 'https://www.githubstatus.com', '2..'),
  // Failing now, and no rule watches it: "Create alert" has a real use.
  monitor(20, SHOP, 'Payment API health', 'https://payment.cubedemo.com/actuator/health', '200'),
  monitor(21, SHOP, 'Order API health', 'https://order.cubedemo.com/actuator/health', '200', { headers: { 'X-Monitor-Key': 'cubedemo-monitor' } }),
  monitor(22, SHOP, 'Search API health', 'https://search.cubedemo.com/health', '200'),
  monitor(23, SHOP, 'Storefront', 'https://shop.cubedemo.com', '2..'),
  monitor(24, SHOP, 'Admin console', 'https://admin.cubedemo.com/login', '200', { status: 'PAUSED', pauses: [{ from: minutesAgo(3 * 1440 + 95), to: null }] }),
]

// ---------- What each address answers ----------
//
// 200, but for the stretches below; `code: null` is no answer at all. The code
// is how the mock tells unhealthy from down, and must never reach a screen:
// production does not record it, so showing one would promise data the backend
// does not have.

// Spring's health endpoint answers 503 for as long as the Redis pool cannot
// hand out a connection, so it fails in the minutes payment-service's own error
// rate is critical. Derived from the shared incident rather than dated by hand:
// move the incident and this moves with it.
function paymentStretches() {
  const err = serviceProfile('payment-service').err
  let k = -1
  while (k < INCIDENT_START_MIN && statusForErrorRate(valueAtWeight(err, incidentWeight(k + 1))) === 'critical') k++
  return k < 0 ? [] : [{ from: minutesAgo(k), to: END, code: 503 }]
}

// The flapping monitor every team has: single failed minutes at irregular gaps,
// the shape of production's own (78 in a week, 2 to 602 minutes apart, half of
// them over 79). An exponential gap is what "at random" looks like; one dip in
// twenty-five gets no answer. Seeds 21000 to 21999 are this file's.
const DIP_SEED = 21018
function cloudflareStretches() {
  const out = []
  let k = 34
  for (let i = 0; k < 90 * 1440; i++) {
    out.push({ from: minutesAgo(k), to: minutesAgo(k - 1), code: noiseAt(DIP_SEED + 1, i) < 0.04 ? null : 403 })
    k += Math.min(602, Math.max(2, Math.round(-Math.log(1 - noiseAt(DIP_SEED, i)) * 129)))
  }
  return out.reverse()
}

const STRETCHES = {
  'payment.cubedemo.com': paymentStretches,
  // Yesterday's outage, resolved before anybody opens the page.
  'cubeapm.com': () => [{ from: minutesAgo(27 * 60 + 20), to: minutesAgo(27 * 60), code: null }],
  'www.cloudflare.com': cloudflareStretches,
}
const NO_ANSWER = [{ from: -Infinity, to: Infinity, code: null }]
const stretchesByHost = new Map()

// By host, so a monitor someone adds on a service we know fails when that
// service does. A `.invalid` name never resolves (RFC 2606 reserves it for
// exactly that), which gives anybody trying the form a way to see Down.
function stretchesOf(url) {
  let host = ''
  try {
    host = new URL(url).hostname
  } catch { /* not an address: nothing answers there */ }
  if (!host || host === 'invalid' || host.endsWith('.invalid')) return NO_ANSWER
  if (!stretchesByHost.has(host)) stretchesByHost.set(host, Object.hasOwn(STRETCHES, host) ? STRETCHES[host]() : [])
  return stretchesByHost.get(host)
}

/**
 * Which status codes a monitor's pattern lets through, `code => boolean`: the
 * pattern has to match the whole code. Null when it does not compile, which the
 * form says as it is typed (utils/monitors/form.js) and a check never passes.
 * The group matters: `^200|503$` is two halves.
 */
export function codeMatcher(pattern) {
  try {
    const re = new RegExp(`^(?:${pattern})$`)
    return code => re.test(String(code))
  } catch {
    return null
  }
}
const NEVER = () => false

// ---------- A monitor's past ----------

const runsOf = new WeakMap()

/**
 * Everything a monitor's checks have said, as `[{ state, start, end }]`: no
 * gaps, oldest first, from 90 days back to the end of the current minute, and
 * never two in a row alike. Unix seconds. `state` is 'up', 'unhealthy' (it
 * answered with a code the monitor does not accept), 'down' (it did not
 * answer), 'paused' or 'unknown' (it did not exist yet).
 *
 * Time is cut wherever anything changes and each piece judged once, by the
 * definition in force then. Kept per monitor object: an edit is a new object,
 * and a rule reads this 11,520 times.
 */
export function monitorRuns(m) {
  const kept = runsOf.get(m)
  if (kept) return kept
  const pauses = m.pauses ?? []
  const defs = [...(m.versions ?? []), { until: END, url: m.url, success_codes_regex: m.success_codes_regex }]
    .map(d => ({ until: d.until, stretches: stretchesOf(d.url), ok: codeMatcher(d.success_codes_regex) ?? NEVER }))
  const cuts = new Set([HISTORY_FROM, END])
  const cut = t => { if (t != null && t > HISTORY_FROM && t < END) cuts.add(t) }
  cut(m.created_at)
  for (const p of pauses) { cut(p.from); cut(p.to) }
  for (const d of defs) {
    cut(d.until)
    for (const s of d.stretches) { cut(s.from); cut(s.to) }
  }
  const at = [...cuts].sort((a, b) => a - b)
  const runs = []
  for (let i = 0; i + 1 < at.length; i++) {
    const t = at[i]
    const state = stateFrom(m, pauses, defs, t)
    const last = runs[runs.length - 1]
    if (last?.state === state) last.end = at[i + 1]
    else runs.push({ state, start: t, end: at[i + 1] })
  }
  runsOf.set(m, runs)
  return runs
}

function stateFrom(m, pauses, defs, t) {
  if (m.created_at != null && t < m.created_at) return 'unknown'
  if (pauses.some(p => t >= p.from && (p.to == null || t < p.to))) return 'paused'
  const def = defs.find(d => t < d.until) ?? defs[defs.length - 1]
  const failing = def.stretches.find(s => t >= s.from && t < s.to)
  const code = failing ? failing.code : 200
  return code == null ? 'down' : def.ok(code) ? 'up' : 'unhealthy'
}

// The first run that ends after `t`. A bisection: a flapping monitor has two
// thousand of them, and a strip asks thirty times.
function runIndexAt(runs, t) {
  let lo = 0
  let hi = runs.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (runs[mid].end > t) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** The monitor's state at one instant; 'unknown' where nothing was checked, the future included. */
export function monitorStateAt(m, tSec) {
  if (!(tSec >= HISTORY_FROM && tSec < END)) return 'unknown'
  const runs = monitorRuns(m)
  return runs[runIndexAt(runs, tSec)].state
}

// The two gauges production exports per monitor. Null is no sample, which is
// not 0: a paused monitor is not failing.
/** `cube_synthetic_monitor`: 1 when the check passed, 0 when it did not, null when none ran. */
export function upSample(m, tSec) {
  const state = monitorStateAt(m, tSec)
  return state === 'up' ? 1 : state === 'down' || state === 'unhealthy' ? 0 : null
}
/** `cube_synthetic_monitor_error`: 1 when nothing answered. A wrong code is an answer. */
export function errorSample(m, tSec) {
  const state = monitorStateAt(m, tSec)
  return state === 'down' ? 1 : state === 'up' || state === 'unhealthy' ? 0 : null
}

// ---------- The monitors there are now ----------
//
// Explore's metrics exist per monitor, so its store has to know about one the
// viewer just made, paused or deleted. The alerts store owns those edits and
// says here what the list has become (utils/alerts/store.js).

let live = MONITORS
/** The monitors as edited; the seed until a store has said otherwise. A change is a new array. */
export const liveMonitors = () => live
export function setLiveMonitors(list) {
  live = list
}

/**
 * The monitor a query reads, when it names exactly one by id, on either
 * metric; else null (by name, by group, by pattern, or two of them).
 */
export function monitorIdOfQuery(query) {
  const ids = new Set()
  for (const [, body = ''] of String(query ?? '').matchAll(/\bcube_synthetic_monitor(?:_error)?\b\s*(?:\{((?:[^{}"]|"(?:[^"\\]|\\.)*")*)\})?/g)) {
    const id = [...body.matchAll(/([A-Za-z_]\w*)\s*(=~|!~|!=|=)\s*"((?:[^"\\]|\\.)*)"/g)]
      .find(([, label, op]) => label === 'id' && op === '=')?.[3]
    ids.add(/^\d+$/.test(id ?? '') ? Number(id) : null)
  }
  return ids.size === 1 ? [...ids][0] : null
}

// ---------- Changing a monitor ----------
//
// A change takes effect at `tSec` and leaves every earlier minute as it was
// judged, so nothing here ever rewrites a monitor's history.

/** The monitor, not checked from `tSec` on. */
export function pausedMonitor(m, tSec) {
  if (m.status === 'PAUSED') return m
  return { ...m, status: 'PAUSED', pauses: [...(m.pauses ?? []), { from: tSec, to: null }] }
}

/** The monitor, checked again from `tSec` on. A pause that lasted no time at all is forgotten. */
export function resumedMonitor(m, tSec) {
  if (m.status !== 'PAUSED') return m
  const pauses = (m.pauses ?? []).map(p => (p.to == null ? { ...p, to: tSec } : p)).filter(p => p.to > p.from)
  return { ...m, status: 'ACTIVE', pauses }
}

/**
 * `before` saved as `after`, from `tSec` on. Whether it is paused and when it
 * was made are not the form's to say, so they stay `before`'s. The old
 * definition is kept only when what counts as up changed (the address or the
 * codes), and only when it was in force for any time: two saves inside one
 * minute are one edit.
 */
export function revisedMonitor(before, after, tSec) {
  const { created_at, pauses, versions = [], url, success_codes_regex } = before
  const changed = url !== after.url || success_codes_regex !== after.success_codes_regex
  const heldSince = Math.max(created_at ?? -Infinity, versions[versions.length - 1]?.until ?? -Infinity)
  const next = changed && heldSince < tSec ? [...versions, { until: tSec, url, success_codes_regex }] : versions
  const out = { ...after, id: before.id, status: before.status }
  for (const [key, value] of [['created_at', created_at], ['pauses', pauses], ['versions', next.length ? next : undefined]]) {
    if (value === undefined) delete out[key]
    else out[key] = value
  }
  return out
}

// ---------- Reading a monitor's past ----------

/**
 * The monitor now: `{ state, since, open, lastCheck }`. `open` when it has been
 * so since before the history starts, so the page says "90d+" rather than a
 * date it made up. `lastCheck` is when a check last ran: the last half minute,
 * or the one before it was paused; null when none has.
 */
export function monitorNow(m) {
  const runs = monitorRuns(m)
  const { state, start } = runs[runs.length - 1]
  const checked = runs.findLast(r => r.state !== 'paused' && r.state !== 'unknown')
  const lastCheck = !checked ? null
    : checked.end === END ? Math.floor(BASE_TIME.getTime() / 1000 / CHECK_SEC) * CHECK_SEC : checked.end - CHECK_SEC
  return { state, since: start, open: start === HISTORY_FROM, lastCheck }
}

/**
 * The whole minutes a page's range covers: `{ from, to, minutes, endsNow,
 * beforeFrom }`. Read off the range's own ends and not `resolveWindow`'s, which
 * floors its start to the chart's step: that would make Last 24 hours 1,451
 * minutes and this page's uptime part from its own "Last 24 hours" card. The
 * minute in progress is left out, as it is on every chart, unless the range has
 * no other (Today, in the first minute of the day) or a monitor changed in it
 * (`spanFor`).
 *
 * `beforeFrom` is where the period it is compared with starts: its own length
 * back, but for Today yesterday's midnight, since that is what the pages say
 * they compare it with (`previousPeriodText`).
 */
export function checkSpan(range) {
  const { rawStart, rawEnd } = resolveRange(range, BASE_TIME.getTime())
  const from = Math.min(Math.floor(rawStart / MIN) * MIN, MONITORS_NOW)
  const to = Math.max(from + MIN, Math.min(MONITORS_NOW, Math.ceil(rawEnd / MIN) * MIN))
  const today = range?.kind === 'preset' && range.value === 'today'
  return { from, to, minutes: (to - from) / MIN, endsNow: to >= MONITORS_NOW, beforeFrom: today ? dayBefore(from) : 2 * from - to }
}

// By the calendar, so a day whose clocks change is still one day.
export function dayBefore(midnight) {
  const d = new Date(midnight * 1000)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime() / 1000
}

/** The period `span` is compared with: the same length of time, from `beforeFrom`. */
export function spanBefore(span) {
  const to = Math.min(span.from, span.beforeFrom + span.to - span.from)
  return { from: span.beforeFrom, to, minutes: (to - span.beforeFrom) / MIN, endsNow: false }
}

/**
 * `span` as one monitor is counted over it: a minute later when it ends now and
 * the monitor became what it is within the minute in progress. One just made,
 * resumed or edited has been checked since, and a page that says Unhealthy
 * cannot also say 100% uptime or that nothing was checked. As long as the span
 * it stands in for, so its strip lines up with its neighbours'.
 */
export function spanFor(m, span) {
  const { state, start } = monitorRuns(m).at(-1)
  if (span.to !== MONITORS_NOW || start !== MONITORS_NOW || state === 'paused' || state === 'unknown') return span
  return { ...span, from: span.from + MIN, to: END }
}

const overlap = (r, from, to) => Math.max(0, Math.min(to, r.end) - Math.max(from, r.start)) / MIN

/**
 * What the checks of `[from, to)` said, in minutes: `{ minutes, up, down,
 * unhealthy, unchecked, checked, uptimePct, incidents }`. Time that was not
 * checked counts for nothing either way, and with none checked there is no
 * uptime to give (null), not 0% or 100%.
 */
export function monitorFigures(m, from, to) {
  const f = { minutes: (to - from) / MIN, up: 0, down: 0, unhealthy: 0, unchecked: 0 }
  const runs = monitorRuns(m)
  for (let i = runIndexAt(runs, from); i < runs.length && runs[i].start < to; i++) {
    const { state } = runs[i]
    f[state === 'paused' || state === 'unknown' ? 'unchecked' : state] += overlap(runs[i], from, to)
  }
  // Before the history and after it, nothing was checked either.
  f.unchecked = f.minutes - f.up - f.down - f.unhealthy
  f.checked = f.up + f.down + f.unhealthy
  f.uptimePct = f.checked ? (f.up / f.checked) * 100 : null
  f.incidents = monitorIncidents(m, from, to).length
  return f
}

const incidentsOf = new WeakMap()

// Every incident in the history, oldest first: unbroken runs of failed checks,
// of either kind. A run that did not answer for any of its minutes is Down.
function allIncidents(m) {
  if (incidentsOf.has(m)) return incidentsOf.get(m)
  const out = []
  let open = null
  for (const r of monitorRuns(m)) {
    if (r.state === 'down' || r.state === 'unhealthy') {
      if (!open) { open = { state: r.state, start: r.start, end: r.end, endedBy: null, down: 0, unhealthy: 0 }; out.push(open) }
      open.end = r.end
      // To the start of the current minute, so one that is still going has
      // lasted as long as its "for 21m" says.
      open[r.state] += (Math.min(r.end, MONITORS_NOW) - r.start) / MIN
      if (r.state === 'down') open.state = 'down'
    } else if (open) {
      open.endedBy = r.state
      open = null
    }
  }
  incidentsOf.set(m, out)
  return out
}

/**
 * The incidents that touch `[from, to)`, newest first: `{ state, start, end,
 * ongoing, endedBy, down, unhealthy, inRange }`. Start, end and the minutes of
 * each kind are the incident's own, however little of it the range shows;
 * `inRange` is the minutes it does. `endedBy` is 'up', 'paused' (a pause cut
 * it short: nobody knows when it recovered), or null while it goes on, when
 * `end` is null too.
 */
export function monitorIncidents(m, from, to) {
  return allIncidents(m)
    .filter(i => i.end > from && i.start < to)
    .map(i => ({ ...i, end: i.endedBy == null ? null : i.end, ongoing: i.endedBy == null, inRange: overlap(i, from, to) }))
    .reverse()
}

/** The newest incident of the last 7 days, or null. */
export const lastIncident = m => monitorIncidents(m, MONITORS_NOW - 7 * DAY, END)[0] ?? null

// Production's widths where it has one (2 minutes at an hour, 1 hour at a day,
// 8 hours at a week), and round steps between and beyond.
const BLOCK_MINUTES = [1, 2, 5, 10, 15, 30, 60, 120, 180, 480, 720, 1440, 2880, 4320, 10080]
const MAX_BLOCKS = 30

/**
 * The strip over `[from, to)`: `{ blockMin, blocks: [{ from, to, state, bad,
 * …monitorFigures }] }`, at most 30 blocks, counted from the start of the span
 * (the last may be short). A block is as bad as its worst minute; `bad`, 0 to
 * 1, is how much of what was checked failed.
 */
export function stripBlocks(m, from, to) {
  const minutes = (to - from) / MIN
  const blockMin = BLOCK_MINUTES.find(b => minutes / b <= MAX_BLOCKS) ?? Math.ceil(minutes / MAX_BLOCKS)
  const blocks = []
  for (let t = from; t < to; t += blockMin * MIN) {
    const end = Math.min(to, t + blockMin * MIN)
    const f = monitorFigures(m, t, end)
    blocks.push({
      from: t, to: end, ...f,
      state: f.down ? 'down' : f.unhealthy ? 'unhealthy' : f.up ? 'up' : 'unknown',
      bad: f.checked ? (f.down + f.unhealthy) / f.checked : 0,
    })
  }
  return { blockMin, blocks }
}
