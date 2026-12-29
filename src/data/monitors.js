// Synthetic monitors: what CubeAPM checks on its own, address by address every
// 30 seconds and script by script every minute or five, and what it has found.
//
// An address check records whether it passed and how long the answer took, and
// not why it failed: no status code, no error text. So a monitor's whole past
// is a list of stretches with one word each (`monitorRuns`), and every figure
// on every page (uptime, incidents, the strip, the 0 and 1 an alert rule reads,
// the gauge in Explore) is counted from that one list. Two pages cannot
// disagree about whether an address was up at 09:20.
//
// The list is one, but it is built from more: an address is checked from
// several locations (`locationRuns`) and is up until half of them fail, and a
// script's state is its last run's (`scriptRuns`, monitorScripts.js).
//
// The unit is the minute, not the check: the clock this data is made from
// (timeWindow.js) is a minute wide, so both checks of one agree.
//
// Imports nothing that knows about alerts or Explore, because all three of
// them read this file.

import { BASE_TIME } from './timeWindow'
import { DAY, END, HISTORY_FROM, MIN, MONITORS_NOW, minutesAgo } from './monitorClock'
import { locationsOf } from './monitorLocations'
import { hostOf, outagesOf, responseMs, stretchesOf } from './monitorAddresses'
import { isScript, scriptFailuresIn, scriptRunsIn, scriptStates } from './monitorScripts'
import { FIELDS, SHOP_ORIGIN, productForSku } from '@/components/shared/shop/shopCatalogue'
import { resolveRange } from '@/utils/timeRange'

export { MONITORS_NOW } from './monitorClock'
export { LOCATIONS, LOCATION_IDS, REGIONS, locationOf, locationsOf } from './monitorLocations'
export { SCRIPT_EVERY, isScript } from './monitorScripts'

export const CHECK_SEC = 30
/** How often a monitor is checked, in seconds. */
export const everyOf = m => (isScript(m) ? m.every : CHECK_SEC)

// ---------- The seed ----------

const SHOP = 'Cubedemo Shop'
const monitor = (id, group_name, name, url, success_codes_regex, extra) => ({
  id, group_name, name, method: 'GET', url, headers: {}, success_codes_regex, status: 'ACTIVE', ...extra,
})
// The shop's APIs are its own pages' to call, so they are checked from where it
// has customers and not from everywhere.
const API_LOCATIONS = { locations: ['ap-south-1', 'ap-southeast-1', 'eu-central-1', 'us-east-1'] }

/** A script's record. Its `url` is the first page it opens, so a list or a search finds it by address. */
const script = (id, name, every, locations, steps) => ({
  id, group_name: SHOP, name, type: 'browser', url: steps[0].target, every, locations, status: 'ACTIVE',
  steps: steps.map((step, i) => ({ id: i + 1, ...step })),
})
const CHECKOUT_STEPS = [
  { action: 'open', target: SHOP_ORIGIN },
  { action: 'type', target: 'Search', value: 'headphones' },
  { action: 'click', target: productForSku('SKU-61299').name },
  { action: 'click', target: 'Add to cart' },
  { action: 'click', target: 'Checkout' },
  { action: 'type', target: FIELDS.card.label, value: FIELDS.card.sample },
  { action: 'click', target: 'Pay now' },
  { action: 'expectText', target: 'Order confirmed' },
]
const LOGIN_STEPS = [
  { action: 'open', target: `${SHOP_ORIGIN}/login` },
  { action: 'type', target: FIELDS.email.label, value: FIELDS.email.sample },
  { action: 'type', target: FIELDS.password.label, value: FIELDS.password.sample, secret: true },
  { action: 'click', target: 'Sign in' },
  { action: 'expectText', target: 'Your account' },
]

/**
 * Production's record: `{ id, group_name, name, method, url, headers,
 * success_codes_regex, status }`. The rest is ours, and all optional.
 *
 * So that an edit or a pause changes what is checked from then on and never
 * what was: `created_at` (absent on a seed, which has always been there),
 * `pauses` (`[{ from, to }]`, `to` null while it lasts) and `versions` (`[{
 * until, url, success_codes_regex, … }]`, the earlier definitions, oldest
 * first).
 *
 * And what production does not have: `locations`, the ids it is checked from
 * (absent for all of them), and a script: `type: 'browser'`, `every` in
 * seconds, and `steps`, `[{ id, action, target, value?, secret? }]`.
 */
export const MONITORS = [
  monitor(15, 'CubeAPM Public', 'Docs', 'https://docs.cubeapm.com', '200'),
  monitor(14, 'CubeAPM Public', 'Marketing Site', 'https://cubeapm.com', '200'),
  monitor(16, 'CubeAPM Public', 'Playground', 'https://playground.cubeapm.com', '200'),
  monitor(18, 'External Deps', 'Cloudflare', 'https://www.cloudflare.com', '2..'),
  monitor(19, 'External Deps', 'GitHub Status', 'https://www.githubstatus.com', '2..'),
  // Failing now, and no rule watches it: "Create alert" has a real use.
  monitor(20, SHOP, 'Payment API health', 'https://payment.cubedemo.com/actuator/health', '200', API_LOCATIONS),
  monitor(21, SHOP, 'Order API health', 'https://order.cubedemo.com/actuator/health', '200', { headers: { 'X-Monitor-Key': 'cubedemo-monitor' }, ...API_LOCATIONS }),
  monitor(22, SHOP, 'Search API health', 'https://search.cubedemo.com/health', '200', API_LOCATIONS),
  monitor(23, SHOP, 'Storefront', 'https://shop.cubedemo.com', '2..'),
  monitor(24, SHOP, 'Admin console', 'https://admin.cubedemo.com/login', '200', { status: 'PAUSED', pauses: [{ from: minutesAgo(3 * 1440 + 95), to: null }] }),
  // What a customer meets while the payments fail: some checkouts stop at Pay now.
  // These two came after viewers had monitors of their own, which take the ids
  // from 25 up and keep them when deleted, so theirs are ones nobody was given.
  script(9, 'Checkout flow', 60, ['ap-south-1', 'ap-southeast-1', 'eu-central-1', 'us-east-1'], CHECKOUT_STEPS),
  // From three that have not lost the shop this week, so one of the two passes
  // whatever minute the page is loaded in.
  script(10, 'Login flow', 300, ['ap-southeast-1', 'eu-west-2', 'us-east-1'], LOGIN_STEPS),
]

// ---------- A monitor's past ----------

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

const openPause = m => m.pauses?.findLast(p => p.to == null)
// A script paused this minute has had this minute's run, which stands: the
// pause is there already, and the first run it stops is the next one.
const pausedOverRun = m => isScript(m) && !!openPause(m)

/**
 * The history cut wherever the monitor itself changed, oldest first: `{ from,
 * to, id, def, state, seeded }`. `def` is the definition in force; `state` is
 * set where nothing was checked at all, 'paused' or 'unknown'; `seeded` marks
 * what was already so when the history starts, on a monitor nobody made here.
 */
function stretchesInForce(m) {
  const defs = [...(m.versions ?? []), { ...m, until: END }]
  const inForce = t => defs.find(d => t < d.until) ?? m
  const pauses = (m.pauses ?? []).map(p => (isScript(inForce(p.from)) ? { ...p, from: p.from + MIN } : p))
  const cuts = new Set([HISTORY_FROM, END])
  for (const t of [m.created_at, ...pauses.flatMap(p => [p.from, p.to]), ...defs.map(d => d.until)]) {
    if (t != null && t > HISTORY_FROM && t < END) cuts.add(t)
  }
  const at = [...cuts].sort((a, b) => a - b)
  return at.slice(0, -1).map((t, i) => ({
    id: m.id, from: t, to: at[i + 1],
    def: inForce(t),
    state: m.created_at != null && t < m.created_at ? 'unknown' : pauses.some(p => t >= p.from && (p.to == null || t < p.to)) ? 'paused' : null,
    seeded: i === 0 && m.created_at == null,
  }))
}

/**
 * What an address answered over a stretch, cut wherever the answer changed: as
 * one location sees it (`only`), or as the monitor does. A location that cannot
 * get there is down on its own; the monitor is once that is half of its
 * locations, so with three or more it takes the address itself to fail it.
 */
function addressStates({ from, to, def }, only) {
  const locations = locationsOf(def)
  if (only && !locations.includes(only)) return [{ state: 'unknown', start: from, end: to }]
  const passes = codeMatcher(def.success_codes_regex) ?? NEVER
  const answers = stretchesOf(def.url)
  const outages = outagesOf(hostOf(def.url)).filter(o => (only ? o.location === only : locations.includes(o.location) && locations.length <= 2))
  const cuts = new Set([from])
  for (const s of [...answers, ...outages]) for (const t of [s.from, s.to]) if (t > from && t < to) cuts.add(t)
  const at = [...cuts].sort((a, b) => a - b)
  return at.map((t, i) => {
    const during = s => t >= s.from && t < s.to
    const failing = answers.find(during)
    const code = failing ? failing.code : 200
    // A wrong answer is the address's own trouble, and what the monitor says.
    const state = code == null ? 'down' : !passes(code) ? 'unhealthy' : outages.some(during) ? 'down' : 'up'
    return { state: only && outages.some(during) ? 'down' : state, start: t, end: at[i + 1] ?? to }
  })
}

// Pieces joined where the state goes on: no gaps, and never two in a row alike.
function joined(pieces) {
  const runs = []
  for (const p of pieces) {
    const last = runs[runs.length - 1]
    if (last?.state === p.state) last.end = p.end
    else runs.push({ ...p })
  }
  return runs
}

const buildRuns = (m, only) => joined(stretchesInForce(m).flatMap(s => {
  if (s.state) return [{ state: s.state, start: s.from, end: s.to }]
  return isScript(s.def) ? scriptStates(s) : addressStates(s, only)
}))

const runsOf = new WeakMap()
/**
 * Everything a monitor's checks have said, as `[{ state, start, end }]`: no
 * gaps, oldest first, from 90 days back to the end of the current minute, and
 * never two in a row alike. Unix seconds. `state` is 'up', 'unhealthy' (it
 * answered with a code the monitor does not accept, or a script's step failed),
 * 'down' (it did not answer), 'paused' or 'unknown' (it did not exist yet).
 *
 * Time is cut wherever anything changes and each piece judged once, by the
 * definition in force then. Kept per monitor object: an edit is a new object,
 * and a rule reads this 11,520 times.
 */
export function monitorRuns(m) {
  if (!runsOf.has(m)) runsOf.set(m, buildRuns(m))
  return runsOf.get(m)
}

const locationRunsOf = new WeakMap()
/**
 * The same list as one location has it: every failure of the address, and the
 * minutes this location alone could not reach it. 'unknown' while the monitor
 * was not checked from there. Addresses only: a script runs from one location
 * at a time, and its runs say which.
 */
export function locationRuns(m, location) {
  if (!locationRunsOf.has(m)) locationRunsOf.set(m, new Map())
  const kept = locationRunsOf.get(m)
  if (!kept.has(location)) kept.set(location, buildRuns(m, location))
  return kept.get(location)
}

/**
 * A script's runs that ended in `[from, to)`, newest first: `{ id, atSec,
 * location, ok, state, durationMs, failedStep, definition, steps: [{ …step,
 * status, ms, detail }] }`. `failedStep` counts from 1, null when all passed;
 * `status` is 'passed', 'failed' or 'skipped'; `detail` says why a step failed;
 * `definition` is the script as it was then. None for an address check.
 */
export function scriptRuns(m, { from, to }) {
  return stretchesInForce(m)
    .filter(s => !s.state && isScript(s.def) && s.to > from && s.from < to)
    .flatMap(s => scriptRunsIn(s, from, to))
    .reverse()
}

/** How many of a script's runs that ended in `[from, to)` failed, `{ down, unhealthy }`; null for an address check. */
export function failedRuns(m, from, to) {
  if (!isScript(m)) return null
  const n = { down: 0, unhealthy: 0 }
  for (const s of stretchesInForce(m)) if (!s.state && isScript(s.def)) for (const state of scriptFailuresIn(s, from, to)) n[state]++
  return n
}

/** The run that ended at `atSec`, or null when none did. */
export const scriptRunAt = (m, atSec) => scriptRuns(m, { from: atSec, to: atSec + 1 })[0] ?? null

/** The last run a script finished, or null: it never ran, or what is saved now is not a script. */
export function latestRun(m) {
  const last = stretchesInForce(m).findLast(s => !s.state && isScript(s.def))
  return last ? scriptRunsIn(last, Math.max(last.from, last.to - 2 * last.def.every), last.to).at(-1) ?? null : null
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
  if (tSec >= MONITORS_NOW && pausedOverRun(m)) return 'paused'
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

// What a check judges by, the fields an edit has to remember. A record holds the
// ones it uses, so production's own two are all most of them have.
const JUDGED_BY = ['type', 'url', 'success_codes_regex', 'locations', 'every', 'steps']
const definitionOf = m => Object.fromEntries(JUDGED_BY.filter(key => m[key] !== undefined).map(key => [key, m[key]]))
// Hiding a step's text changes what is shown and nothing that is checked.
const judgedBy = m => JSON.stringify(definitionOf(m), (key, value) => (key === 'secret' ? undefined : value))
/** Whether two records are checked the same way, whatever else about them differs. */
export const sameDefinition = (a, b) => judgedBy(a) === judgedBy(b)

// An earlier definition with what the monitor hides now hidden in it too: its
// runs are on the same page. By the text, and by the field, whose earlier text
// is as private.
function hiddenLike(def, steps = []) {
  const secret = steps.filter(s => s.secret)
  if (!secret.length || !def.steps) return def
  const hides = s => s.action === 'type' && secret.some(h => h.value === s.value || h.target === s.target)
  return { ...def, steps: def.steps.map(s => (hides(s) ? { ...s, secret: true } : s)) }
}

/**
 * `before` saved as `after`, from `tSec` on. Whether it is paused and when it
 * was made are not the form's to say, so they stay `before`'s. The old
 * definition is kept only when what is checked changed (the address, the codes,
 * where from, or a script's steps), and only when it was in force for any time:
 * two saves inside one minute are one edit. A script saved is run at once, and
 * that run is the minute's.
 */
export function revisedMonitor(before, after, tSec) {
  const { created_at, pauses, versions = [] } = before
  const heldSince = Math.max(created_at ?? -Infinity, versions[versions.length - 1]?.until ?? -Infinity)
  const kept = !sameDefinition(before, after) && heldSince < tSec ? [...versions, { until: tSec, ...definitionOf(before) }] : versions
  const next = kept.map(def => hiddenLike(def, after.steps))
  const out = { ...after, id: before.id, status: before.status }
  for (const [key, value] of [['created_at', created_at], ['pauses', pauses], ['versions', next.length ? next : undefined]]) {
    if (value === undefined) delete out[key]
    else out[key] = value
  }
  return out
}

// ---------- Reading a monitor's past ----------

// A monitor's list, or one location's of it: what every reading below counts.
const pastOf = (m, location) => (location ? locationRuns(m, location) : monitorRuns(m))

/**
 * The monitor now: `{ state, since, open, lastCheck }`. `open` when it has been
 * so since before the history starts, so the page says "90d+" rather than a
 * date it made up. `lastCheck` is when a check last ran: the last half minute,
 * a script's last run, or the last one before it was paused; null when none has.
 */
export function monitorNow(m, location) {
  const runs = pastOf(m, location)
  const { state, start } = pausedOverRun(m) ? { state: 'paused', start: Math.max(HISTORY_FROM, openPause(m).from) } : runs[runs.length - 1]
  const checked = runs.findLast(r => r.state !== 'paused' && r.state !== 'unknown')
  const lastCheck = !checked ? null
    : isScript(m) ? latestRun(m)?.atSec ?? null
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
 * cannot also say 100% uptime or that nothing was checked. A script always is:
 * its newest run is a whole result, and the runs listed under the figure have
 * to be the ones counted in it, pausing it since or not. As long as the span it
 * stands in for, so its strip lines up with its neighbours'.
 */
export function spanFor(m, span) {
  const { state, start } = monitorRuns(m).at(-1)
  if (span.to !== MONITORS_NOW || !(start === MONITORS_NOW || isScript(m)) || state === 'paused' || state === 'unknown') return span
  return { ...span, from: span.from + MIN, to: END }
}

const overlap = (r, from, to) => Math.max(0, Math.min(to, r.end) - Math.max(from, r.start)) / MIN

/**
 * What the checks of `[from, to)` said, in minutes: `{ minutes, up, down,
 * unhealthy, unchecked, checked, uptimePct, incidents }`. Time that was not
 * checked counts for nothing either way, and with none checked there is no
 * uptime to give (null), not 0% or 100%. Of one location when it is named, as
 * in every function below that takes one.
 */
export function monitorFigures(m, from, to, location) {
  const f = { minutes: (to - from) / MIN, up: 0, down: 0, unhealthy: 0, unchecked: 0 }
  const runs = pastOf(m, location)
  for (let i = runIndexAt(runs, from); i < runs.length && runs[i].start < to; i++) {
    const { state } = runs[i]
    f[state === 'paused' || state === 'unknown' ? 'unchecked' : state] += overlap(runs[i], from, to)
  }
  // Before the history and after it, nothing was checked either.
  f.unchecked = f.minutes - f.up - f.down - f.unhealthy
  f.checked = f.up + f.down + f.unhealthy
  f.uptimePct = f.checked ? (f.up / f.checked) * 100 : null
  f.incidents = monitorIncidents(m, from, to, location).length
  return f
}

const incidentsOf = new WeakMap()

// Every incident in the history, oldest first: unbroken runs of failed checks,
// of either kind. A run that did not answer for any of its minutes is Down.
function allIncidents(runs) {
  if (incidentsOf.has(runs)) return incidentsOf.get(runs)
  const out = []
  let open = null
  for (const r of runs) {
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
  incidentsOf.set(runs, out)
  return out
}

// How an incident ended and when. A pause ends one when it is made, though the
// run it came just after stands until the next would have been.
function endOf(m, { end, endedBy }) {
  if (endedBy == null && !pausedOverRun(m)) return { end: null, endedBy, ongoing: true }
  if (endedBy != null && endedBy !== 'paused') return { end, endedBy, ongoing: false }
  return { end: m.pauses.findLast(p => p.from <= end).from, endedBy: 'paused', ongoing: false }
}

/**
 * The incidents that touch `[from, to)`, newest first: `{ state, start, end,
 * ongoing, endedBy, down, unhealthy, inRange }`. Start, end and the minutes of
 * each kind are the incident's own, however little of it the range shows;
 * `inRange` is the minutes it does. `endedBy` is 'up', 'paused' (a pause cut
 * it short: nobody knows when it recovered), or null while it goes on, when
 * `end` is null too.
 */
export function monitorIncidents(m, from, to, location) {
  return allIncidents(pastOf(m, location))
    .filter(i => i.end > from && i.start < to)
    .map(i => ({ ...i, ...endOf(m, i), inRange: overlap(i, from, to) }))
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
export function stripBlocks(m, from, to, location) {
  const minutes = (to - from) / MIN
  const blockMin = BLOCK_MINUTES.find(b => minutes / b <= MAX_BLOCKS) ?? Math.ceil(minutes / MAX_BLOCKS)
  const blocks = []
  for (let t = from; t < to; t += blockMin * MIN) {
    const end = Math.min(to, t + blockMin * MIN)
    const f = monitorFigures(m, t, end, location)
    blocks.push({
      from: t, to: end, ...f,
      state: f.down ? 'down' : f.unhealthy ? 'unhealthy' : f.up ? 'up' : 'unknown',
      bad: f.checked ? (f.down + f.unhealthy) / f.checked : 0,
    })
  }
  return { blockMin, blocks }
}

// ---------- How long it takes to answer ----------

// Enough checks for a steady middle, and a quarter is not read check by check.
const MAX_READ = 360

/**
 * The time a check from one location usually waited for its answer in `[from,
 * to)`, in ms: the median of the checks that got one, whether or not it was the
 * answer the monitor accepts. Null when none did.
 */
export function usualResponse(m, location, from, to) {
  const runs = locationRuns(m, location)
  const step = Math.max(1, Math.ceil((to - from) / CHECK_SEC / MAX_READ)) * CHECK_SEC
  const times = []
  for (const { def, state: idle, ...s } of stretchesInForce(m)) {
    if (idle || isScript(def)) continue
    const host = hostOf(def.url)
    const until = Math.min(to, s.to, MONITORS_NOW + CHECK_SEC)
    for (let t = from + Math.max(0, Math.ceil((s.from - from) / step)) * step; t < until; t += step) {
      if (t < HISTORY_FROM) continue
      const { state } = runs[runIndexAt(runs, t)]
      if (state === 'up' || state === 'unhealthy') times.push(responseMs(host, location, t))
    }
  }
  if (!times.length) return null
  times.sort((a, b) => a - b)
  const mid = times.length >> 1
  return times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2
}
