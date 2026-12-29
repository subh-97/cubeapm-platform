// How the SLO page and the Detail tab's section say their figures
// (docs/slo/DESIGN.md 3.1, 3.2, 3.6). In one place, because the same objective
// is printed by the table, the notice, a drawer and the service page, and a
// share rounded two ways is read as two figures.

import { formatElapsed } from '@/utils/alerts/describe'

const trimmed = (n, digits) => n.toLocaleString('en-US', { maximumFractionDigits: digits })
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many)

// ---------- Shares and budgets ----------

/**
 * A share of requests: two decimals with no trailing zeros, four once two would
 * print a rare failure as none at all, and production's `<0.0001%` under that.
 * '-' when nothing was counted, which is not the same as 0%.
 */
export function shareText(pct) {
  if (pct == null || !Number.isFinite(pct)) return '-'
  if (pct === 0) return '0%'
  if (pct < 0.0001) return '<0.0001%'
  return `${trimmed(pct, pct < 0.005 ? 4 : 2)}%`
}

/** What is left of a budget: '27.9%', 'None left', '-' when it is not counted. */
export function leftText(left) {
  if (left == null) return '-'
  if (left <= 0) return 'None left'
  // Something left never rounds to nothing: that would be the other verdict.
  return left < 0.05 ? '<0.1%' : `${trimmed(left, 1)}%`
}

/** The same in a sentence: '27.9% left', 'none left'. */
export const leftWords = left => (left != null && left <= 0 ? 'none left' : `${leftText(left)} left`)

/** How much is spent, past 100 too: '72.1%', '2,000%'. */
export const spentText = spent => (spent == null ? '-' : `${trimmed(spent, spent >= 100 ? 0 : 1)}%`)

const msText = ms => `${trimmed(ms, 0)} ms`

/** What an objective is held to: '0.1%', '5% over 300 ms', 'Not counted'. */
export function targetText({ budget, thresholdMs, counted = true }) {
  if (!counted) return 'Not counted'
  return `${trimmed(budget, 4)}%${thresholdMs == null ? '' : ` over ${msText(thresholdMs)}`}`
}

export const TARGET_FROM = { endpoint: 'Own target', service: 'Service default', global: 'Global default' }

/** Both of an endpoint's objectives in a line: '0.1% errors, 5% over 500 ms'. */
export function bothTargetsText({ error, latency }) {
  return [
    error.counted ? `${targetText(error)} errors` : 'errors not counted',
    latency.counted ? targetText(latency) : 'latency not counted',
  ].join(', ')
}

/** What an endpoint's own object sets, leaving out what it inherits: '0.4% errors'. */
export function ownTargetsText({ error, latency }) {
  const own = [
    error.from === 'endpoint' && (error.counted ? `${targetText(error)} errors` : 'errors not counted'),
    latency.from === 'endpoint' && (latency.counted ? targetText(latency) : 'latency not counted'),
  ].filter(Boolean)
  // An object can be there for its alerts alone.
  return own.length ? own.join(', ') : 'Alerts only'
}

/** 'At most 0.1% may fail.' and 'At most 5% over 500 ms.' */
export const targetSentence = (target, objective) => (
  objective === 'latency' ? `At most ${targetText(target)}.` : `At most ${targetText(target)} may fail.`
)

// ---------- Time ----------

const HOUR_MIN = 60
const DAY_MIN = 24 * HOUR_MIN

/**
 * How long is left, rounded to what a five-minute rate can honestly say: 'about
 * 50m', 'about 3d 4h', 'under 5m'. Null when there is no answer.
 */
export function runsOutText(min) {
  if (min == null || !Number.isFinite(min)) return null
  const near = Math.round(min / 5) * 5
  if (near < 5) return 'under 5m'
  const step = near >= DAY_MIN ? HOUR_MIN : 5
  return `about ${formatElapsed(Math.round(min / step) * step * 60)}`
}

/** 'Runs out in about 50m at the last 5 minutes\' rate', or null when nothing failed in them. */
export function runsOutSentence(burning) {
  if (!burning) return null
  if (burning.runsOutMin === 0) return 'Nothing left'
  const time = runsOutText(burning.runsOutMin)
  return time && `Runs out in ${time} at the last 5 minutes' rate`
}

/** Whole minutes of downtime: '1h 44m', '0m'. */
export const minutesText = min => (Math.round(min) < 1 ? '0m' : formatElapsed(Math.round(min) * 60))

const longDay = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' })
const longDate = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

/** 'December 28, 2025', for a date that may be in another year. */
export const dateText = sec => longDate.format(sec * 1000)

/** A period as a sentence opens with it. The year is said only when it is not this one. */
export function periodText(period, nowMs) {
  const year = new Date(nowMs).getFullYear()
  return period.title.replaceAll(`, ${year}`, '')
}

// ---------- Hover text ----------

const ON_PERIOD = { days: 'on that day', weeks: 'on that week', months: 'on that month' }
const count = n => trimmed(Math.round(n), 0)

// What a cell with no share says: nothing was asked of the endpoint, or its
// latency is not counted and no level says how slow is slow.
const noShare = (cell, target) => (cell.requests > 0 && !target.counted ? 'not counted, and no target says what is slow' : 'no requests')

// "125 of 313,429 requests failed (0.04%)". A latency share leaves out the
// requests that failed, so the sentence says what it is out of.
function countSentence(cell, objective, thresholdMs) {
  const share = shareText(cell.share)
  return objective === 'latency'
    ? `${count(cell.bad)} of ${count(cell.of)} requests that did not fail took over ${msText(thresholdMs)} (${share})`
    : `${count(cell.bad)} of ${count(cell.of)} requests failed (${share})`
}

/**
 * A service's cell: its pooled share, whose requests that is, then which
 * endpoints were over their own target and which are not counted. "Requests to
 * its 5 endpoints", because these are not always all the service has:
 * payment-service answers more than its five.
 */
export function serviceCellTitle({ objective, target, endpoints, leftOut }, cell, period, nowMs) {
  const when = periodText(period, nowMs)
  if (cell.share == null) return `${when}: ${noShare(cell, target)}.`
  const counted = endpoints - leftOut.length
  const whose = leftOut.length && counted ? `${counted} of its ${endpoints} endpoints` : `its ${endpoints} ${plural(endpoints, 'endpoint')}`
  const counts = `${count(cell.bad)} of ${count(cell.of)} ${objective === 'latency' ? 'successful ' : ''}requests to ${whose} ${objective === 'latency' ? 'were slow' : 'failed'} (${shareText(cell.share)}).`
  if (!counted) return `${when}: ${counts} Not counted.`
  const over = cell.endpointsOver.map(e => `${e.endpoint} (${shareText(e.share)} against ${shareText(e.budget)})`)
  return [
    `${when}: ${counts}`,
    over.length ? `Over target: ${over.join(', ')}.` : leftOut.length ? 'Every counted endpoint was within its target.' : 'Every endpoint was within its target.',
    leftOut.length ? `Not counted: ${leftOut.join(', ')}.` : '',
  ].filter(Boolean).join(' ')
}

/** An endpoint's cell, which is a button, so it says where it goes too. */
export function endpointCellTitle(row, cell, period, unit, nowMs) {
  const when = periodText(period, nowMs)
  const go = `Opens this endpoint ${ON_PERIOD[unit] ?? ON_PERIOD.days}.`
  if (cell.share == null) return `${when}: ${noShare(cell, row.target)}. ${go}`
  const target = row.target.counted ? `Target ${shareText(row.target.budget)}.` : 'Not counted.'
  return `${when}: ${countSentence(cell, row.objective, row.target.thresholdMs)}. ${target} ${go}`
}

/** CubeAPM's own cell: 'Down for 1h 44m on October 8.' */
export function downtimeCellTitle(cell, period, unit) {
  const from = longDay.format(period.from * 1000)
  const last = longDay.format((period.to - 12 * 3600) * 1000)
  const when = unit === 'months' ? `in ${period.title.replace(', so far', ' so far')}`
    : unit === 'weeks' ? `from ${from} to ${last}`
      : `on ${from}`
  // The day in progress can be younger than the twelve hours taken off above.
  const said = period.partial && unit !== 'months' ? `since ${from === last || unit === 'days' ? 'midnight' : from}` : when
  return `${cell.bad > 0 ? `Down for ${minutesText(cell.bad)}` : 'No downtime'} ${said}.`
}

// ---------- Counts and sentences ----------

/** '1 of 5 endpoints' when some are in trouble, else '5 endpoints'. */
export const endpointsText = ({ endpoints, inTrouble }) => (
  inTrouble ? `${inTrouble} of ${endpoints} ${plural(endpoints, 'endpoint')}` : `${endpoints} ${plural(endpoints, 'endpoint')}`
)

/** Where a service's figures come from: '2 own targets', else whose default. */
export const serviceTargetNote = ({ ownTargets, target }) => (
  ownTargets ? `${ownTargets} own ${plural(ownTargets, 'target')}` : TARGET_FROM[target.from]
)

/** What stands beside a tab: '1 missed', else '2 at risk', else nothing. */
export const troubleText = ({ missed, atRisk }) => (missed ? `${missed} missed` : atRisk ? `${atRisk} at risk` : null)

// Its hover text. Latency and Error count endpoints, where the State chips under
// them count the rows, which are services until one is chosen. Downtime has one
// thing to count, CubeAPM.
export const troubleTitle = ({ missed, atRisk }, tab) => {
  const n = missed || atRisk
  if (!n) return undefined
  const one = missed ? 'has missed its target' : 'is at risk'
  if (tab === 'downtime') return `CubeAPM ${one}`
  return n === 1 ? `1 endpoint ${one}, across all services` : `${n} endpoints ${missed ? 'have missed their targets' : 'are at risk'}, across all services`
}

const OBJECTIVE_WORDS = { error: 'errors', latency: 'latency' }
const STATE_PHRASE = {
  missed: 'has missed its target on',
  'at-risk': 'is at risk on',
  'on-track': 'is on track on',
  'not-counted': 'is left out on',
}

/** Why a filtered table is empty: 'No service is at risk on errors.' */
export const noMatchText = ({ state, tab, service }) => (
  `No ${service ? `endpoint of ${service}` : 'service'} ${STATE_PHRASE[state]} ${OBJECTIVE_WORDS[tab]}.`
)

/** The line under a table that ran out of record. */
export const recordText = ({ missing, asked, unit, recordStart }) => (
  `The record starts on ${dateText(recordStart)}, so ${missing} of the ${asked} ${asked === 1 ? unit.replace(/s$/, '') : unit} asked for ${missing === 1 ? 'has' : 'have'} nothing to show.`
)
