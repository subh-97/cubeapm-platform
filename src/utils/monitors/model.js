// What the Monitors pages say (docs/monitors/DESIGN.md 5.4): the rows and
// groups of the list, the words for a state, a time and an uptime, which alert
// rules watch a monitor, and where to look when one fails.
//
// Pure, over data/monitors.js for what happened and the alerts store's rule
// views for who is told. Only the Monitors pages import it: components/alerts
// must not, since it reads the rule page's hand-offs and the two would be a
// cycle.

import { Bell, BellOff, BellPlus, BellRing } from 'lucide-react'
import {
  CHECK_SEC, MONITORS_NOW, everyOf, failedRuns, isScript, lastIncident, latestRun, locationsOf, monitorFigures, monitorIdOfQuery, monitorIncidents, monitorNow, spanBefore,
  spanFor, stripBlocks,
} from '@/data/monitors'
import { BASE_TIME } from '@/data/timeWindow'
import { BROWSER_APPS } from '@/data/browser'
import { services } from '@/data/services'
import { selectSeries } from '@/data/explore/metricsStore'
import { failingExceptions } from '@/components/alerts/rule/evidence'
import { errorsHandoff, handoffRange, tracesHandoff } from '@/components/alerts/rule/handoffs'
import { formatElapsed } from '@/utils/alerts/describe'
import { previousPeriodText } from '@/utils/errorsPage'
import { parsePromql } from '@/utils/explore/promql'
import { formatLocal, rangeLabel } from '@/utils/timeRange'
import { codesText } from './form'
import { failureText, runPlace, scriptText, stoppedThere } from './script'

/** The second the page was loaded in: what "7s ago" counts from, as the rule page's does. */
export const NOW_SEC = Math.floor(BASE_TIME.getTime() / 1000)

const DAY = 86400

// ---------- States ----------

/**
 * Each state's word and its meaning, the ones the chips, hover texts, legends
 * and the info tip share. `rank` is higher the more it needs looking at, so
 * the State column's first click puts the worst on top.
 */
export const STATE_META = {
  down: { label: 'Down', rank: 4, meaning: 'It did not answer.' },
  unhealthy: { label: 'Unhealthy', rank: 3, meaning: 'It answered, but with a status code the monitor does not accept, or a step of its script failed.' },
  up: { label: 'Up', rank: 2, meaning: 'It answered, with a status code the monitor accepts, or every step of its script passed.' },
  unknown: { label: 'Not checked', rank: 1, meaning: 'No check ran.' },
  paused: { label: 'Paused', rank: 0, meaning: 'It is not being checked.' },
}
const STATE_RANK = Object.fromEntries(Object.entries(STATE_META).map(([state, m]) => [state, m.rank]))
const WORST_FIRST = Object.keys(STATE_META)

/** Whether a state is a failed check. */
export const isFailing = state => state === 'down' || state === 'unhealthy'

/** The fields the list's search reads. Plain words skip the state, so `up` does not find "Default Group"'s own. */
export const MONITOR_FIELDS = [
  { name: 'monitor', key: 'name' },
  { name: 'group', key: 'group_name' },
  { name: 'url', key: 'url', address: true },
  { name: 'state', key: 'stateWord', free: false },
]

// ---------- Words ----------

/**
 * An uptime to two decimals, cut and never rounded: 99.999% is not 100%, which
 * is kept for a monitor that did not fail once. '—' when nothing was checked.
 */
export function formatUptime(pct) {
  if (pct == null) return '—'
  if (pct >= 100) return '100%'
  // The nudge is for floating point: 0.29 * 100 is 28.999999999999996.
  return `${Math.min(99.99, Math.floor(pct * 100 + 1e-6) / 100).toFixed(2)}%`
}

const minutesText = min => formatElapsed(min * 60)

/**
 * 'No incidents', or how many and how long of each kind: '1 incident, 20m down,
 * 1m unhealthy'. A script's failures are its failed runs and not minutes (`runs`,
 * `{ down, unhealthy }`): '4 incidents, 1 run down, 4 unhealthy'. The newest has
 * only just ended, so minutes would add up to more than its incidents lasted.
 */
export function failText({ incidents, down, unhealthy, runs }) {
  if (!incidents) return 'No incidents'
  if (runs) {
    return [
      plural(incidents, 'incident'),
      runs.down > 0 && `${plural(runs.down, 'run')} down`,
      runs.unhealthy > 0 && `${runs.down ? runs.unhealthy : plural(runs.unhealthy, 'run')} unhealthy`,
    ].filter(Boolean).join(', ')
  }
  return [
    plural(incidents, 'incident'),
    down > 0 && `${minutesText(down)} down`,
    unhealthy > 0 && `${minutesText(unhealthy)} unhealthy`,
  ].filter(Boolean).join(', ')
}

/** `failText`, and how much of the span was not checked. A span with no checks has no incidents to deny. */
export function totalsText(figures) {
  if (!figures.checked) return 'Nothing was checked'
  return `${failText(figures)}${figures.unchecked > 0 ? ` · ${minutesText(figures.unchecked)} not checked` : ''}`
}

const isToday = (sec, nowSec) => new Date(sec * 1000).toDateString() === new Date(nowSec * 1000).toDateString()

/** A clock time: '09:20' when it is today, 'Dec 27, 06:21' when it is not. */
export const whenText = (sec, nowSec = NOW_SEC) => formatLocal(sec * 1000, isToday(sec, nowSec) ? 'HH:mm' : 'MMM DD, HH:mm')

/** The same instant to the second, for hover text: 'Dec 27, 06:21:00'. */
export const stampText = sec => formatLocal(sec * 1000, 'MMM DD, HH:mm:ss')

/** A span of the strip: '09:19 to 09:21', with both dates once either end is on another day. */
function spanText(from, to, nowSec) {
  const at = t => formatLocal(t * 1000, isToday(from, nowSec) && isToday(to, nowSec) ? 'HH:mm' : 'MMM DD, HH:mm')
  return `${at(from)} to ${at(to)}`
}

/** What is asked and what counts as up: 'GET https://…, up on 200-299', or a script in a line. */
export const requestText = m => (isScript(m) ? scriptText(m) : `${m.method} ${m.url}, up on ${codesText(m.success_codes_regex)}`)

/** 'Checked every 30s', by the monitor's own interval. */
export const everyWords = m => `Checked every ${formatElapsed(everyOf(m))}`

/** The list's own line about it: addresses first, then the scripts if there are any. */
export const intervalsText = monitors => (monitors.some(isScript) && monitors.some(m => !isScript(m))
  ? `addresses checked every ${CHECK_SEC}s`
  : `checked every ${CHECK_SEC}s`)

/** An address without its scheme, for a column of them. */
export const shortUrl = url => String(url).replace(/^https?:\/\//i, '')

/** How long the monitor has been as it is: '21m', or '90d+' when that is longer than the history. */
export const heldText = (row, nowSec = NOW_SEC) => (row.open ? '90d+' : formatElapsed(nowSec - row.since))

/** The list's last incident: 'Ongoing, 21m', '33m ago, for 1m', or that there was none. */
export function lastIncidentText(incident, nowSec = NOW_SEC) {
  if (!incident) return 'None in 7 days'
  if (incident.ongoing) return `Ongoing, ${formatElapsed(nowSec - incident.start)}`
  return `${formatElapsed(nowSec - incident.end)} ago, for ${formatElapsed(incident.end - incident.start)}`
}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
const minuteWord = n => (n === 1 ? 'minute' : 'minutes')

/** '1 unhealthy, 8 up, 1 paused': the states there are, worst first. */
export const countsText = counts => WORST_FIRST
  .filter(state => counts[state])
  .map(state => `${counts[state]} ${STATE_META[state].label.toLowerCase()}`)
  .join(', ')

const countStates = rows => rows.reduce((acc, r) => ({ ...acc, [r.state]: (acc[r.state] ?? 0) + 1 }), {})

/** The hover text of an uptime: how many minutes it is of, and what it was before. */
export function uptimeTitle(figures, before, timeRange) {
  const prev = previousPeriodText(timeRange)
  if (!figures.checked) return `Nothing was checked in ${rangeLabel(timeRange)}.`
  const was = before.checked ? ` ${formatUptime(before.uptimePct)} in ${prev}.` : ''
  const left = figures.unchecked > 0 ? ` ${minutesText(figures.unchecked)} was not checked, and is left out.` : ''
  return `${figures.up.toLocaleString()} of ${figures.checked.toLocaleString()} ${minuteWord(figures.checked)} up in ${rangeLabel(timeRange)}.${left}${was}`
}

/**
 * How many locations a monitor is checked from, and how many of them cannot
 * reach it now: `{ total, failing }`. A script runs from one at a time, so none
 * of its locations is up or down on its own.
 */
export function locationCounts(monitor) {
  const ids = locationsOf(monitor)
  return { total: ids.length, failing: isScript(monitor) ? 0 : ids.filter(id => isFailing(monitorNow(monitor, id).state)).length }
}

/** '8', or '7 of 8 up' when some fail. */
export const locationsText = ({ total, failing }) => (failing ? `${total - failing} of ${total} up` : String(total))

// ---------- The strip ----------

/** What one block says on hover: '09:19 to 09:21: 1 of 2 minutes unhealthy'. */
export function blockTitle(b, nowSec = NOW_SEC) {
  const at = spanText(b.from, b.to, nowSec)
  if (!b.checked) return `${at}: not checked`
  const bad = b.down + b.unhealthy
  if (!bad) return `${at}: up`
  const of = `${bad} of ${b.checked} ${minuteWord(b.checked)}`
  if (b.down && b.unhealthy) return `${at}: ${of} failed, ${b.down} down and ${b.unhealthy} unhealthy`
  return `${at}: ${of} ${b.down ? 'down' : 'unhealthy'}`
}

/** What a strip says as a whole, to a screen reader. */
export function stripLabel(name, figures, timeRange) {
  const parts = [
    figures.checked > 0 && `${figures.up} of ${figures.checked} ${minuteWord(figures.checked)} up`,
    figures.down > 0 && `${figures.down} down`,
    figures.unhealthy > 0 && `${figures.unhealthy} unhealthy`,
    figures.unchecked > 0 && `${figures.unchecked} ${figures.checked ? '' : 'minutes '}not checked`,
  ].filter(Boolean)
  return `${name}, ${rangeLabel(timeRange)}: ${parts.join(', ')}`
}

// ---------- Rows and groups ----------

// A monitor's figures over a span, with a script's failed runs.
const countedOver = (m, { from, to }) => ({ ...monitorFigures(m, from, to), ...(isScript(m) ? { runs: failedRuns(m, from, to) } : null) })

const failed = f => f.down + f.unhealthy
const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' })
// Now first, then the range: a monitor that failed last night leads the ones
// that did not, though both are up.
const byTrouble = (a, b) => b.rank - a.rank || failed(b.figures) - failed(a.figures)

/**
 * The monitors as the list and the monitor's page draw them, worst first. The
 * state is always now; `figures`, `before` and `strip` are `span`'s, and a
 * row's own `span` is what they were counted over (`spanFor`).
 */
export function monitorRows(monitors, rules, span) {
  const prev = spanBefore(span)
  const reads = rules.map(rule => ({ rule, ids: monitorsOfRule(rule) })).filter(r => r.ids.length)
  return monitors.map(m => {
    const now = monitorNow(m)
    const own = spanFor(m, span)
    const figures = countedOver(m, own)
    const last = lastIncident(m)
    return {
      ...m,
      monitor: m,
      ...now,
      stateWord: STATE_META[now.state].label,
      rank: STATE_RANK[now.state],
      span: own,
      figures,
      before: monitorFigures(m, prev.from, prev.to),
      strip: stripBlocks(m, own.from, own.to),
      uptimePct: figures.uptimePct,
      lastIncident: last,
      lastIncidentAt: last ? last.end ?? MONITORS_NOW : null,
      requestText: requestText(m),
      run: isScript(m) ? latestRun(m) : null,
      locationCounts: locationCounts(m),
      rules: watching(reads, m),
    }
  }).sort((a, b) => byTrouble(a, b) || byName(a, b))
}

const SUMMED = ['minutes', 'up', 'down', 'unhealthy', 'unchecked', 'checked', 'incidents']

// Several monitors as one: the minutes of all of them, added up.
function sumFigures(list) {
  const f = Object.fromEntries(SUMMED.map(key => [key, list.reduce((n, x) => n + x[key], 0)]))
  return { ...f, uptimePct: f.checked ? (f.up / f.checked) * 100 : null }
}

/**
 * Rows in their groups, the group of the worst monitor first, each with its
 * monitors' figures added up. A group has no last check or last incident: its
 * row shows none, and an order by either is its monitors' alone.
 */
export function monitorGroups(rows) {
  const kidsOf = new Map()
  for (const r of rows) {
    if (!kidsOf.has(r.group_name)) kidsOf.set(r.group_name, [])
    kidsOf.get(r.group_name).push(r)
  }
  return [...kidsOf].map(([name, kids]) => {
    const counts = countStates(kids)
    const figures = sumFigures(kids.map(k => k.figures))
    return {
      key: `group:${name}`,
      name,
      kids,
      counts,
      countsText: counts.up === kids.length ? 'All up' : counts.paused === kids.length ? 'Paused' : countsText(counts),
      figures,
      before: sumFigures(kids.map(k => k.before)),
      rank: kids[0].rank,
      uptimePct: figures.uptimePct,
    }
  }).sort((a, b) => byTrouble(a.kids[0], b.kids[0]) || byName(a, b))
}

/** Whether a group opens on its own: something in it is failing, or failed in the range. */
export const groupFailed = g => failed(g.figures) > 0 || g.kids.some(k => isFailing(k.state))

/**
 * What to try when a search is a state's own name and found nothing: plain
 * words skip the state (MONITOR_FIELDS). Null when no monitor is in it, since
 * asking for it by name would find nothing either.
 */
export function stateSearch(q, rows) {
  const word = q.trim().toLowerCase()
  return rows.some(r => r.stateWord.toLowerCase() === word) ? `state:${word}` : null
}

/** All the monitors by state, for the panel's head. */
export const allCountsText = rows => countsText(countStates(rows))

// ---------- Who is told ----------

const MONITOR_METRIC = /^cube_synthetic_monitor(_error)?$/

function monitorSelectors(node, out = []) {
  if (Array.isArray(node)) node.forEach(n => monitorSelectors(n, out))
  else if (node && typeof node === 'object') {
    if (node.type === 'selector' && MONITOR_METRIC.test(node.name)) out.push(node)
    Object.values(node).forEach(v => monitorSelectors(v, out))
  }
  return out
}

function monitorsOfQuery(query) {
  if (!String(query ?? '').includes('cube_synthetic_monitor')) return []
  try {
    return monitorSelectors(parsePromql(query))
      .flatMap(s => selectSeries([{ label: '__name__', op: '=', value: s.name }, ...s.matchers]))
      .map(s => Number(s.metric.id))
  } catch {
    // Not a query our parser reads. An id written out in it still counts.
    const id = monitorIdOfQuery(query)
    return id == null ? [] : [id]
  }
}

/**
 * The ids of the monitors a rule reads, however it names them: its selectors
 * are answered by Explore's own store, so by id, by name, by group and by
 * pattern all find what the rule really evaluates. "Nobody is told" is a claim,
 * and one missed rule would make it false. Its `kind` tag is not asked: a rule
 * that lost it reads the monitor all the same.
 */
export const monitorsOfRule = rule => [...new Set([rule?.query, rule?.query2].flatMap(monitorsOfQuery))]

// The rules that read this monitor, worst first: `[{ rule, alone }]`, `alone`
// when a rule reads no other.
const watching = (reads, monitor) => reads
  .filter(r => r.ids.includes(monitor.id))
  .map(({ rule, ids }) => ({ rule, alone: ids.length === 1 }))
  .sort((a, b) => a.rule.rank - b.rule.rank || byName(a.rule, b.rule))

/** Whether any of them can fire. */
export const isWatched = rules => rules.some(w => w.rule.state !== 'paused')

// Whether an alert is about this monitor. A rule over several says which by its
// labels; one that adds them all up does not, and then it is about the ones
// that are failing.
function isAbout(labels = {}, monitor) {
  if (labels.id != null) return String(labels.id) === String(monitor.id)
  if (labels.name != null) return labels.name === monitor.name
  if (labels.group != null && labels.group !== monitor.group_name) return false
  return isFailing(monitorNow(monitor).state)
}

const alerting = (state, watched, monitor) => watched.filter(({ rule, alone }) => (
  rule.state !== 'paused' && (rule.instances ?? []).some(i => i.state === state && (alone || isAbout(i.labels, monitor)))
)).length

/**
 * What the alert button says, `{ label, icon }`: that nobody is told, that
 * someone is being told now, or how many rules there are.
 */
export function alertButton(watched, monitor) {
  if (!watched.length) return { label: 'Create alert', icon: BellPlus }
  if (!isWatched(watched)) return { label: `${plural(watched.length, 'rule')}, paused`, icon: BellOff }
  const firing = alerting('firing', watched, monitor)
  if (firing) return { label: `${firing} firing`, icon: BellRing }
  const pending = alerting('pending', watched, monitor)
  if (pending) return { label: `${pending} pending`, icon: Bell }
  return { label: plural(watched.length, 'rule'), icon: Bell }
}

/** Why nobody hears of a failure, for the monitor's page; null when a rule would tell somebody. */
export function unwatchedNote(watched) {
  if (isWatched(watched)) return null
  if (!watched.length) return 'No alert rule watches this monitor, so nobody is told when it fails.'
  return `${watched.length === 1 ? 'Its alert rule is' : 'Its alert rules are'} paused, so nobody is told when it fails.`
}

// ---------- Where to look next ----------

/**
 * What answers at an address, when CubeAPM traces it: `{ kind: 'service', id }`
 * or `{ kind: 'browser', id }`; else null. `payment.cubedemo.com` is
 * payment-service, by the peer names the traces themselves carry.
 */
export function targetOf(url) {
  let at
  try {
    at = new URL(url)
  } catch {
    return null
  }
  const app = BROWSER_APPS.find(a => a.origin === at.origin)
  if (app) return { kind: 'browser', id: app.id }
  const host = /^([a-z0-9-]+)\.cubedemo\.com$/i.exec(at.hostname)
  const service = host && services.find(s => s.id === `${host[1].toLowerCase()}-service`)
  return service ? { kind: 'service', id: service.id } : null
}

/**
 * What a monitor's failure is about: what answers at its address, or for a
 * script the service its last run stopped at, with the endpoint it called. The
 * page a script opens is the shop's; the step that failed names who to ask.
 */
export function targetOfRow(row) {
  const { service, endpoint } = isFailing(row.state) && row.run?.failedStep ? row.run.steps[row.run.failedStep - 1].detail : {}
  return service ? { kind: 'service', id: service, endpoint } : targetOf(row.url)
}

/** Every monitor's result in Explore. */
export const EXPLORE_ALL = { view: 'explore', datasource: 'prometheus', query: 'max(cube_synthetic_monitor) by (group, name)' }

/**
 * The ways out of a monitor's page, as RuleBanner draws them: the service that
 * answers at the address, what it recorded when the failure began, and the
 * monitor's own metric. `follow()` gives the `{ link, range }` of a press: the
 * failing traces have to name what they threw, which is read then and not on
 * every render.
 */
export function monitorHandoffs(row, nowSec = NOW_SEC) {
  const target = targetOfRow(row)
  const out = []
  const add = (id, label, title, link) => out.push({ id, label, title, follow: () => ({ link, range: null }) })
  if (target?.kind === 'service') {
    const failing = isFailing(row.state)
    add('service', `Open ${target.id}`, `The ${target.id} service page${failing ? ', on its Errors tab' : ''}`,
      { view: 'service', serviceId: target.id, subTab: failing ? 'errors' : 'overview' })
    if (failing) {
      // An error-rate rule on that service hands off the same way, so its own
      // builders are used. A health address is not one of the service's
      // endpoints, so only a script, which knows the call that failed, names one.
      const { endpoint } = target
      const view = { metric: 'error', scope: { service: target.id, ...(endpoint ? { endpoint } : null) } }
      const anchorSec = row.lastIncident?.ongoing ? row.lastIncident.start : row.since
      out.push({
        id: 'traces',
        label: 'Failing traces',
        title: `Failed spans of ${endpoint ? `${endpoint} on ${target.id}` : target.id}, 5 minutes either side of when the failure began`,
        follow: () => tracesHandoff(view, { anchorSec, nowSec, exceptions: failingExceptions(handoffRange(anchorSec, nowSec), target.id, endpoint) }),
      })
      add('errors', 'Errors', `${target.id}'s exceptions on the Errors page`, errorsHandoff(view))
    }
  } else if (target) {
    add('browser', `Open ${target.id} in Browser`, `What ${target.id}'s visitors saw`, { view: 'browser', service: target.id })
  }
  add('explore', 'Open in Explore', 'This monitor\'s result in Explore',
    { view: 'explore', datasource: 'prometheus', query: `max(cube_synthetic_monitor{id="${row.id}"})` })
  return out
}

/** A failing monitor's banner: how long, how, and what a check cannot say. Null while it is not failing. */
export function bannerSentence(row, nowSec = NOW_SEC) {
  if (!isFailing(row.state)) return null
  const lead = `${row.stateWord} for ${heldText(row, nowSec)}.`
  if (isScript(row)) return { lead, ...scriptBanner(row, nowSec) }
  const target = targetOf(row.url)
  const looked = `A check records that ${row.state === 'down' ? 'nothing answered' : 'it failed and how long it took'}, not why`
  return {
    lead,
    reading: row.state === 'down' ? 'It does not answer.' : `It answers, but with a status code that does not match ${codesText(row.success_codes_regex)}.`,
    cause: target?.kind === 'service'
      ? `${looked}; ${target.id} answers at this address, and what it recorded is one click away.`
      : target
        ? `${looked}; ${target.id} is served from this address, and what its visitors saw is one click away.`
        : `${looked}, and no service CubeAPM traces answers at this address.`,
  }
}

// A script does know more: which step, how often, and what the shop's own call
// came back with.
function scriptBanner({ run, monitor }, nowSec) {
  const step = run.steps[run.failedStep - 1]
  const { failed: n, of, since } = stoppedThere(monitor, run)
  const often = n > 1 ? `: ${n} of the ${of} runs since ${whenText(since, nowSec)} stopped there` : ''
  if (step.action === 'open') {
    // A code is the address's own answer; silence can be the way there.
    const own = step.detail.code == null ? ' Each run starts from one location, so the trouble can be that location\'s own.' : ''
    return { reading: `Fails at step 1, ${shortUrl(step.target)}${often}.`, cause: `The last run, from ${runPlace(run)}: ${failureText(run).short}${own}` }
  }
  return {
    reading: `Fails at step ${run.failedStep}, ${step.target}${often}.`,
    cause: `The last run's call to ${step.detail.service}, ${step.detail.endpoint}, ${failureText(run).short}.`,
  }
}

// ---------- One monitor's own figures ----------

// The newest run is dated by the minute in progress, and so is one a pause came just after.
function runsOf(monitor, { start, end, endedBy }) {
  const n = failedRuns(monitor, start, end == null ? MONITORS_NOW + 60 : endedBy === 'paused' ? end + 60 : end)
  return n ? n.down + n.unhealthy : 0
}

/** The cards' fixed spans, ending now, each with the one before it. */
export function fixedFigures(monitor, days) {
  const start = MONITORS_NOW - days * DAY
  return { figures: countedOver(monitor, spanFor(monitor, { from: start, to: MONITORS_NOW })), before: monitorFigures(monitor, start - days * DAY, start) }
}

/**
 * The incidents of a span, with the fields its table sorts by, and of a script
 * how many failed runs each was, the ones its totals count (`runs`).
 */
export const incidentRows = (monitor, span) => monitorIncidents(monitor, span.from, span.to).map(i => ({
  ...i,
  runs: runsOf(monitor, i),
  minutes: i.down + i.unhealthy,
  // One still going resolves after every one that has.
  endAt: i.end ?? Infinity,
  rank: STATE_RANK[i.state],
}))
