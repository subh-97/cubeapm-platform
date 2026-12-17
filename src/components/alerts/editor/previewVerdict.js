import { formatElapsed, formatThreshold } from '@/utils/alerts/describe'

// "once", "twice", "5 times".
export const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

// The clause the answer ends on when the range runs to now and ends inside a
// firing stretch: its tier in words, so the severity's hue is never alone (D17).
export const firingNowText = severity => `It would be firing now, at ${severity}.`

// The offer made to a rule that fires most of the range (D7).
export const suggestionText = threshold => `This would fire most of the time. ${threshold} is about where the query sits 95% of the range.`

/**
 * Whether the window runs to now: it reaches the current minute, where
 * `resolveWindow` ends every preset (Today later still) and where a zoom into
 * the newest buckets ends too. Only then is a firing stretch still open at its
 * end firing now. Not `win.trailing`, which asks only whether the axis may
 * count back from now, within one chart step of it: true of a day that stopped
 * a quarter of an hour ago (its step is half an hour), false of a zoom that
 * ends this minute once the clock is 15 s past it (its step is 15 s).
 */
export function runsToNow(win) {
  if (!win) return false
  const nowMin = win.nowSec - (((win.nowSec % 60) + 60) % 60)
  return win.end >= nowMin
}

/**
 * The preview's answer in a few words, for the head's folded preview
 * (HeadPreview, docs/alerts/DESIGN.md D6 as revised 2026-12-16): what the box
 * says while the chart is out of sight. It reads the result `previewRule`
 * returned, the one the open preview draws, and the open preview takes its
 * firing stretch and its offer from here too, so the two cannot part. It
 * adds nothing, except to say "No threshold yet" where the open preview says
 * that a rule with no tier "wouldn't have fired".
 *
 *   kind        busy | error | empty | unset | quiet | fired
 *   text        the words the box shows
 *   firingNow   the window runs to now (`runsToNow`) and ends inside a
 *               firing stretch; `severity` is its tier. A range that ends
 *               before the current minute, picked or zoomed into, says
 *               nothing of now: its last stretch is open only because the
 *               range stops inside it.
 *   suggestion  the threshold the open preview offers, in the rule's unit, or null
 */
export function previewVerdict(result, view, win) {
  const plain = { firingNow: false, severity: null, suggestion: null }
  if (!result) return { kind: 'busy', text: 'Working it out…', ...plain }
  if (result.error) return { kind: 'error', text: 'Can\'t run this query', ...plain }
  if (!result.series?.length) return { kind: 'empty', text: 'No data yet', ...plain }
  const lead = view?.tiers?.warning ?? view?.tiers?.critical ?? null
  if (!lead) return { kind: 'unset', text: 'No threshold yet', ...plain }
  const firing = runsToNow(win) ? (result.lane ?? []).find(iv => iv.state === 'firing' && iv.end == null) ?? null : null
  // Offered only to a rule that fires most of the range, and only when it is
  // not already the threshold.
  const suggestion = result.suggestion != null && result.suggestion !== lead.threshold
    ? formatThreshold(view, result.suggestion)
    : null
  return {
    kind: result.incidents === 0 ? 'quiet' : 'fired',
    text: result.incidents === 0
      ? 'Wouldn\'t have fired'
      : `Would have fired ${times(result.incidents)} · ${formatElapsed(result.firingSec)}`,
    firingNow: !!firing,
    severity: firing ? firing.severity ?? 'warning' : null,
    suggestion,
  }
}

/**
 * The same answer as one sentence, the open preview's own words: what the
 * box says aloud when a new answer comes (a screen reader hears each answer
 * once, not every keystroke) and shows on hover.
 */
export function previewSentence(result, view, win) {
  const v = previewVerdict(result, view, win)
  const range = win?.label?.toLowerCase() ?? 'this range'
  if (v.kind === 'busy') return 'Working out where this rule would have fired.'
  if (v.kind === 'error') return `The preview can't run this query: ${result.error}`
  if (v.kind === 'empty') return `This query returns no series over ${range}.`
  if (v.kind === 'unset') return `No threshold yet, so nothing would fire. ${result.series.length} series over ${range}.`
  const share = Math.round(result.share * 1000) / 10
  let text = v.kind === 'quiet'
    ? `Wouldn't have fired over ${range}.`
    : `Would have fired ${times(result.incidents)} over ${range}, for ${formatElapsed(result.firingSec)} (${share}% of it).`
  if (v.firingNow) text += ` ${firingNowText(v.severity)}`
  if (v.suggestion) text += ` ${suggestionText(v.suggestion)}`
  return text
}

/**
 * Which answer the preview speaks for, and with what. Fresh, the answer on
 * the page, read with the thresholds and range it was worked out for. While a
 * newer one is on its way, the last fresh one (`held`), never the old answer
 * read against the new draft, which could say for a moment what the preview
 * never found, and say it aloud. Before any answer has been fresh, none.
 */
export function spokenAnswer({ result, stale, view, win }, held) {
  if (result && !stale) return { result, view, win }
  return held ?? { result: null, view, win }
}
