// What Smart sampling's figures are called and how they are written, in one
// place for the cards, the chart, the decisions and the table.

import { REASONS, UNSAMPLED, WINDOW_MIN, BASELINE_ONE_IN, RARE_KEPT } from '@/data/sampling'
import { fmtLoadTime } from '@/components/charts/chartDefaults'
import { browserColor } from '@/utils/chartPalette'
import { formatNumber } from '@/utils/format'
import { STATUS } from '@/utils/status'

// A reason's colour says which one it is and never how bad: no status hue among
// them, an error's included (CLAUDE.md rule 2). Four hues and not two shades of
// one, which read as a single reason drawn in two places: every pair, not only
// neighbours in the stack, was checked for colour vision and on both cards.
const META = {
  error: { label: 'Error', color: browserColor(1), hint: `It failed. Counted per service, endpoint and error type, every ${WINDOW_MIN} minutes.` },
  slow: { label: 'Slow', color: browserColor(2), hint: "Slower than the endpoint's own usual 99th percentile." },
  rare: { label: 'Rare', color: browserColor(8), hint: `From an endpoint with little traffic: up to ${RARE_KEPT} every ${WINDOW_MIN} minutes.` },
  baseline: { label: 'Baseline', color: browserColor(0), hint: `1 in ${BASELINE_ONE_IN} of everything else, so normal is there to compare with.` },
  // "Not sampled" would say the opposite: a sampled trace is one that was kept.
  [UNSAMPLED]: { label: 'Sampling off', color: browserColor(3), hint: 'Smart sampling is off, so every trace is kept.' },
}
const DROPPED = { label: 'Dropped', color: 'var(--smp-dropped)' }

/** A reason's name, colour and rule; a dropped trace's when it is not one. */
export const reasonMeta = reason => META[reason] ?? DROPPED

const UNSAMPLED_ONLY = [UNSAMPLED]
/** The reasons a result was kept for, in order: the four, or the one with sampling off. */
export const reasonsIn = result => (UNSAMPLED in result.reasons ? UNSAMPLED_ONLY : REASONS)

export const count = n => Math.round(n).toLocaleString('en-US')

/** A share of the whole in percent: one decimal, and never 0% or 100% for a part. */
export function share(part, whole) {
  if (!(whole > 0)) return ''
  if (part >= whole) return '100%'
  const pct = (100 * part) / whole
  if (part > 0 && pct < 0.1) return '<0.1%'
  return pct > 99.9 ? '>99.9%' : `${pct.toFixed(1)}%`
}

/** The threshold or a duration, "298 ms" and "8.60 s". */
export const duration = fmtLoadTime

/** Why one trace was kept or dropped, after its reason's name. Counts are of its sampling window. */
export function whyText(d) {
  const kept = `${count(d.keptSoFar)} of ${count(d.nth)}`
  switch (d.reason) {
    case 'error': return d.nth === 1 ? `First ${d.exception} in ${WINDOW_MIN} minutes` : `${d.exception}, ${kept} kept`
    case 'repeat': return `${d.exception} again, ${kept} kept`
    case 'slow': return `${(d.durationMs / d.usualMs).toFixed(1)}× its usual ${duration(d.usualMs)}`
    case 'rare': return `Quiet endpoint, up to ${RARE_KEPT} kept every ${WINDOW_MIN} minutes`
    case 'baseline': return `Steady sample, 1 in ${BASELINE_ONE_IN}`
    case 'ordinary': return `${kept} like it kept`
    default: return d.exception ?? ''
  }
}

/**
 * The four cards. Bare, as every KPI row is: a label and a figure, with no more
 * than a unit after it. What the figure is out of and the previous period are in
 * the card's hover text. None has a status: keeping more is what an incident
 * does to it, and is not itself a fault.
 */
export function samplingCards(now, before, previously) {
  const card = (lbl, val, title, unit = null) => ({ lbl, val, unit, title, status: STATUS.neutral, menu: false })
  // A share of nothing is no figure.
  const shareCard = (lbl, part, whole, title) => (whole > 0 ? card(lbl, share(part, whole).slice(0, -1), title, '%') : card(lbl, 'None', title))
  const plural = (n, one) => `${count(n)} ${n === 1 ? one : `${one}s`}`
  const sampled = !(UNSAMPLED in now.reasons)
  return [
    // Which requests, because a service can answer more than its endpoints here.
    card('Requests seen', formatNumber(now.seen),
      `${plural(now.seen, 'request')} to the ${plural(now.endpoints.length, 'endpoint')} listed below, every one counted before sampling. ${count(before.seen)} in ${previously}.`),
    shareCard('Traces kept', now.kept, now.seen,
      `${count(now.kept)} of ${plural(now.seen, 'trace')}. ${share(before.kept, before.seen) || 'None'} in ${previously}.`),
    // Kinds and not requests, and called so: it is the promise the rule makes.
    // One kind repeating a thousand times is still one thing to read.
    now.kinds
      ? card('Error kinds kept', `${count(now.kindsKept)} of ${count(now.kinds)}`,
        `${sampled ? 'Every kind of error has a trace, and one that repeats keeps fewer' : 'Every trace is kept, an error that repeats included'}: ${count(now.errorsKept)} of ${plural(now.errors, 'failed request')}. ${count(before.errorsKept)} of ${count(before.errors)} in ${previously}.`)
      : card('Error kinds kept', 'None', `No request failed. ${count(before.errors)} did in ${previously}.`),
    shareCard('Slow requests kept', now.slowKept, now.slow, now.slow
      ? `${plural(now.slow, 'request')} slower than their endpoint's usual 99th percentile, all kept. ${count(before.slow)} in ${previously}.`
      : `No request was over its endpoint's usual 99th percentile. ${count(before.slow)} were in ${previously}.`),
  ]
}
