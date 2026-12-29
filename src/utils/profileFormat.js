import { niceAxis } from '@/components/charts/chartDefaults'
import { changeText } from '@/utils/changeText'
import { formatElapsed } from '@/utils/alerts/describe'
import { formatLocal } from '@/utils/timeRange'

/**
 * How the Profiles pages print what they show (docs/profiles/DESIGN.md 5.8).
 *
 * What a profile measured is a quantity with a unit, not a length of clock
 * time: `2 min 12 s` of CPU was used inside a capture that lasted `5m`.
 */

const trimmed = (v, digits) => v.toLocaleString('en-US', { maximumFractionDigits: digits })

const NS = [[3.6e12, 'h', 1], [6e10, 'min', 1], [1e9, 's', 2], [1e6, 'ms', 2], [1e3, 'µs', 2]]
const BYTES = [[1024 ** 3, 'GB'], [1024 ** 2, 'MB'], [1024, 'KB']]

// The first unit a value rounds to at least one of: 59.97 min is `1 h`.
function scaled(v, units, small) {
  const size = Math.abs(v)
  for (const [unit, name, digits = 1] of units) {
    if (Number((size / unit).toFixed(digits)) >= 1) return `${trimmed(v / unit, digits)} ${name}`
  }
  return small
}

// Between one minute and ten, with the seconds: a tenth of a minute would hide
// the change printed beside it, `1.1 min` up 5% from `1.1 min`.
function timeText(v) {
  const sec = Math.abs(v) / 1e9
  if (Number(sec.toFixed(2)) < 60) return scaled(v, NS.slice(2), `${trimmed(v, 0)} ns`)
  const whole = Math.round(sec)
  if (whole >= 600) return scaled(v, NS)
  return `${v < 0 ? '-' : ''}${Math.floor(whole / 60)} min${whole % 60 ? ` ${whole % 60} s` : ''}`
}

/** A measured amount: `2 min 12 s`, `21.59 s`, `1.3 GB`, `13,282`. */
export function formatAmount(v, unit) {
  if (!Number.isFinite(v)) return ''
  if (unit === 'ns') return timeText(v)
  if (unit === 'bytes') return scaled(v, BYTES, `${trimmed(v, 0)} B`)
  // A count per request is a fraction.
  return trimmed(v, Math.abs(v) < 100 ? 2 : 0)
}

/**
 * A value axis over amounts: `{ top, ticks }` that are round in the unit they
 * are printed in, so an axis of minutes counts 0, 1, 2 and not 0, 50 s, 1.7.
 */
export function amountAxis(max, unit, count = 2) {
  const units = unit === 'ns' ? NS : unit === 'bytes' ? BYTES : []
  const size = units.find(([u]) => max >= u)?.[0] ?? 1
  const { top, ticks } = niceAxis(max / size, count, unit === 'count' ? { decimals: 0 } : { decimals: 1 })
  return { top: top * size, ticks: ticks.map(t => t * size) }
}

/** The same with its sign, for a difference: `+21.19 s`, `-1 min 24 s`. */
export const formatDelta = (v, unit) => (v > 0 ? '+' : '') + formatAmount(v, unit)

const percent = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0)

/** A share of a whole: `16.3%`, and `0%` for nothing. */
export function formatShare(part, whole) {
  const p = percent(part, whole)
  return p > 0 && p < 0.05 ? '<0.1%' : `${trimmed(p, 1)}%`
}

/** The same in a sentence about a rate: `44%`, and `0.5%` under one. */
export const wholePercent = p => `${trimmed(p, p < 1 ? 1 : 0)}%`

/** A change without what it is against, for a column whose header says so: `↑ 73%`. */
export function shortChange(now, before) {
  const said = changeText(now, before, '')
  return said && said.replace(/ vs $/, '')
}

/** How many times larger: `54.0×`, `1.7×`. */
export const formatTimes = r => `${r.toFixed(1)}×`

const dayOf = ms => formatLocal(ms, 'yyyy-MM-dd')

/** A moment: `13:52:26` today, `Dec 27, 13:52:26` on any other day. `now` is the data's. */
export const formatMoment = (ms, now) => formatLocal(ms, dayOf(ms) === dayOf(now) ? 'HH:mm:ss' : 'MMM DD, HH:mm:ss')

/** A capture's five minutes: `13:52:26 to 13:57:26 (5m)`. */
export const formatSpan = (fromMs, toMs, now) => {
  const to = dayOf(fromMs) === dayOf(toMs) ? formatLocal(toMs, 'HH:mm:ss') : formatMoment(toMs, now)
  return `${formatMoment(fromMs, now)} to ${to} (${formatElapsed((toMs - fromMs) / 1000)})`
}

/** The first characters of a long id. */
export const shortId = id => (id.length > 10 ? `${id.slice(0, 8)}…` : id)

const TYPE_UNIT = { ns: 'time', bytes: 'bytes', count: 'count' }

/** A sample type as the select names it: `cpu (time)`. */
export const sampleTypeLabel = ({ name, unit }) => `${name} (${TYPE_UNIT[unit]})`

/**
 * What a profile's total is out of, so the figure means something: the share of
 * a core, the requests in flight, a rate. `v` is in the type's first unit and
 * was gathered over `sec` seconds.
 */
export function contextOf(type, v, sec) {
  const perSec = v / 1e9 / sec
  switch (type) {
    case 'cpu': return perSec >= 1 ? `${trimmed(perSec, 2)} cores` : `${wholePercent(perSec * 100)} of a core`
    case 'wall_time': return `${trimmed(perSec, perSec < 0.1 ? 2 : 1)} requests in flight on average`
    case 'alloc_space': return `${formatAmount(v / sec, 'bytes')}/s`
    case 'lock_time': return `${trimmed(perSec, perSec < 0.1 ? 2 : 1)} threads waiting on average`
    case 'block':
    case 'mutex': return `${formatAmount(v / sec, 'ns')} of waiting per second`
    default: return 'at the end of the capture'
  }
}

/** Why no profile was found (data/profiles' whyNoCapture), as a sentence. `where` is `on this host` or `on ip-…`. */
export function missingText({ service, reason, atMs, days }, now, where = 'on this host') {
  if (reason === 'dropped') return `Profiles are kept for ${days} days`
  const at = formatMoment(atMs, now)
  if (reason === 'started') return `${service} started ${where} at ${at}`
  if (reason === 'restarted') return `${service} restarted ${where} at ${at}, so the profile of that time was lost`
  return `Still being recorded. It will be uploaded at ${at}`
}
