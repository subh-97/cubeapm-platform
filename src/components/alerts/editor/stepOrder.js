/**
 * The first step before `n` with something missing in it, or 0 when there is
 * none: the step that keeps `n` from opening, since the editor's steps open
 * in order (docs/alerts/DESIGN.md D6 as revised 2026-12-17). Going back is
 * never held. `missingIn(k)` counts what step k is missing.
 */
export function blockerBefore(n, missingIn) {
  for (let k = 1; k < n; k += 1) if (missingIn(k) > 0) return k
  return 0
}

/**
 * Where asking for step `n` from step `current` stops: going back is always
 * open (0); going on stops at the first step before `n` with something
 * missing (`blockerBefore`). The bar's lock and a press's stop both read it,
 * so what the bar shows locked is what a press is held at, for a new rule,
 * an edit and a clone alike.
 */
export function stopFor(n, current, missingIn) {
  return n > current ? blockerBefore(n, missingIn) : 0
}

/**
 * What holds the way on from step `n` (its Continue, or Save on the last
 * step), or '' when nothing does: each step up to `n` with something missing,
 * counted as the bar counts it, then the first thing missing (`firstIn(k)`,
 * step k's first). The held button's hover title, since a button that cannot
 * go on looks it (the user's call, 2026-12-17); a press still stops at the
 * first of it and says so (`stopFor`).
 */
export function heldNote(n, missingIn, titles, firstIn) {
  const left = []
  for (let k = 1; k <= n; k += 1) if (missingIn(k) > 0) left.push(k)
  if (!left.length) return ''
  return `${left.map(k => `${titles[k]}: ${missingIn(k)} to finish`).join('; ')}. ${firstIn(left[0])}`
}

/**
 * What a stop tells a screen reader, and the draft it was said of; each stop
 * counts on from the last, so that each is a new node in the live region and
 * pressing on again is heard again.
 */
export function nextStopNote(last, draft, text) {
  return { draft, text, n: (last?.n ?? 0) + 1 }
}

/**
 * The stop's words, while the draft is the one they were said of: any edit
 * retires them, so they never come back by themselves, nor stand once the
 * draft has moved on (on review, 2026-12-17).
 */
export function liveStopNote(note, draft) {
  return note && note.draft === draft ? note : null
}
