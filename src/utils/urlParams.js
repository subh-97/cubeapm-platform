// Reading a query string somebody else may have written: what the address
// modules of the newer sections share (mobileUrl, monitorsUrl, profilesUrl,
// slo/sloUrl, and route.js for Kafka and Nginx). Writing one is searchParams.js.

import { TIME_PRESETS } from '@/utils/timeRange'

/** The range presets a link can name in `time`. */
export const PRESETS = new Set(TIME_PRESETS.map(p => p.value))

/** A key's value with the space round it gone; '' when the link has no such key. */
export const text = v => String(v ?? '').trim()

export const paramsOf = search => new URLSearchParams(String(search ?? '').replace(/^\?/, ''))

/**
 * `v` when it is one of `list`, or else `fallback`. includes, never a lookup on
 * an object: `tab=constructor` must not find anything.
 */
export const oneOf = (list, v, fallback) => (list.includes(v) ? v : fallback)

// 2026-12-28T10:00:00Z, or with an offset, or in the reader's own time without.
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?$/

/**
 * A link's `time` → the range to give App: a preset, or production's
 * `<iso>~<iso>` as an absolute range. Null for anything else.
 *
 * It keeps the From/To picker's rules, a range starting before it ends and none
 * of it in the future, except that an end still to come is brought back to now:
 * the sender's clock may run ahead of this one, and there is nobody to ask.
 */
export function rangeOfTime(time, nowMs = Date.now()) {
  if (PRESETS.has(time)) return { kind: 'preset', value: time }
  const ends = text(time).split('~')
  if (ends.length !== 2 || !ends.every(end => ISO.test(end))) return null
  const [from, end] = ends.map(Date.parse)
  const to = Math.min(end, nowMs)
  return from < to ? { kind: 'absolute', from, to } : null
}

/**
 * The `time` a link carries, in the link's own words, or null when there is
 * none that can be read. A page gives it to App once, on arrival, through
 * `rangeOfTime`, and never writes it back: written, it would pin every later
 * link to the range the page was opened with.
 */
export function timeIn(params, nowMs = Date.now()) {
  // The + of an offset that was not escaped is read as a space.
  const time = (params.get('time') ?? '').replace(/ (?=\d\d:\d\d(~|$))/g, '+')
  return rangeOfTime(time, nowMs) ? time : null
}
