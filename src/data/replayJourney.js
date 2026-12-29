// The journey from a visit to a paid order, counted over the recorded sessions
// of a window: how many reached each step, how many of those stopped there, and
// what the ones who stopped had seen.
//
// It counts the list's own rows (replaysForWindow) and nothing else, so a figure
// here is the length of the list it opens. Every session is in one place, the
// furthest step it reached, and stands at every step before it too. That makes
// "left here" and "went on" add up to "reached" by themselves.
//
//   journeyForWindow(win, appId) → { on, total, hasPrev, steps }
//     on        whether the app is recorded at all
//     hasPrev   whether the window before has recordings to compare with; the
//               retention cuts that off at long ranges
//     steps     one per REPLAY_STEPS, in the journey's order:
//       id, label
//       reached     sessions that got at least this far
//       share       % of all sessions
//       left        those that got no further; none for Paid, the last step
//       went        those that did: the next step's `reached`
//       leftPct     left, as a % of reached
//       withError   of those who left, the ones that saw an error on this step
//       payFailed   of those who left, the ones that saw a payment fail
//       payFailedPct  sessions that saw a payment fail, as a % of everyone who
//                     reached the step, whether they left or paid in the end
//       last        what most of them did last: { label, title, count }, or null
//       prev        { reached, share, left, leftPct } one window earlier, or null
//       rows        the sessions the step lists: those who left there, or on
//                   Paid those who paid. The list's rows, newest first
//   storyOf(journey) → which step to open on, and why
//   storyText(story, period) → it in words

import { previousWindow } from './errors'
import { replaysForWindow } from './replays'
import { REPLAY_STEPS } from '@/utils/browserUrl'

const LABELS = { visit: 'Visit', product: 'Product', cart: 'Cart', checkout: 'Checkout', paid: 'Paid' }

export const JOURNEY_STEPS = REPLAY_STEPS.map(id => ({ id, label: LABELS[id] }))
const LAST = REPLAY_STEPS.at(-1)

const pct = (n, of) => (of > 0 ? (n / of) * 100 : 0)

/** Sessions by the furthest step they reached. */
function byStep(rows) {
  const at = Object.fromEntries(REPLAY_STEPS.map(id => [id, []]))
  for (const r of rows) at[r.furthest].push(r)
  return at
}

/** `{ reached, share, left, leftPct }` for each step, from how many stopped at each. */
function countSteps(at) {
  const total = REPLAY_STEPS.reduce((a, id) => a + at[id].length, 0)
  let reached = total
  return REPLAY_STEPS.map((id) => {
    const left = id === LAST ? 0 : at[id].length
    const step = { reached, share: pct(reached, total), left, leftPct: pct(left, reached) }
    reached -= left
    return step
  })
}

function commonest(rows) {
  const seen = new Map()
  let top = null
  for (const r of rows) {
    const { label, title } = r.lastEvent
    const key = `${label} ${title}`
    const e = seen.get(key) ?? { label, title, count: 0 }
    seen.set(key, e)
    e.count += 1
    if (!top || e.count > top.count) top = e
  }
  return top
}

const count = (rows, is) => rows.reduce((n, r) => n + (is(r) ? 1 : 0), 0)

const MEMO = new WeakMap()

export function journeyForWindow(win, appId) {
  const kept = MEMO.get(win)?.get(appId)
  if (kept) return kept
  const { rows, on } = replaysForWindow(win, appId)
  const at = byStep(rows)
  const before = replaysForWindow(previousWindow(win), appId).rows
  const was = before.length ? countSteps(byStep(before)) : null
  // Only a session that reached the checkout can have seen a payment fail.
  const payFailures = count(rows, r => r.payFailures > 0)
  const counted = countSteps(at)
  const steps = JOURNEY_STEPS.map(({ id, label }, i) => {
    const own = at[id]
    const { reached, left } = counted[i]
    return {
      id,
      label,
      ...counted[i],
      went: reached - left,
      withError: id === LAST ? 0 : count(own, r => r.errorAtLast),
      payFailed: id === LAST ? 0 : count(own, r => r.payFailures > 0),
      payFailedPct: id === 'checkout' ? pct(payFailures, reached) : 0,
      last: commonest(own),
      prev: was?.[i] ?? null,
      rows: own,
    }
  })
  const journey = { on, total: rows.length, hasPrev: was != null, steps }
  if (!MEMO.has(win)) MEMO.set(win, new Map())
  MEMO.get(win).set(appId, journey)
  return journey
}

/* ---- what it says ---- */

// A step got worse when it lost this many times the share it lost before, and
// this many sessions more than that share would have been. Below either it is the
// noise of a short window, or a rise nobody would act on.
const WORSE = { times: 1.25, sessions: 5 }

/**
 * The one thing to read off a journey: the step that lost more people than it
 * did a window earlier, the most extra sessions first, or with none, simply the
 * step that loses the largest share. Which step loses the most is how shopping
 * goes and hardly changes, so a rise is the news and comes first.
 *
 * → { kind: 'worse' | 'steady', step } , or null when nobody was recorded
 */
export function storyOf({ total, steps }) {
  if (!total) return null
  const losing = steps.filter(s => s.id !== LAST)
  let worst = null
  let most = 0
  for (const s of losing) {
    if (!s.prev || s.prev.reached === 0) continue
    const extra = s.left - (s.prev.leftPct / 100) * s.reached
    if (s.leftPct < s.prev.leftPct * WORSE.times || extra < WORSE.sessions || extra <= most) continue
    worst = s
    most = extra
  }
  if (worst) return { kind: 'worse', step: worst }
  return { kind: 'steady', step: losing.reduce((a, s) => (s.leftPct > a.leftPct ? s : a)) }
}

/** A share as this page prints it: whole from 10% up, one decimal below, and never 0% for something. */
export function fmtShare(v) {
  if (v == null || !Number.isFinite(v)) return ''
  if (v === 0) return '0%'
  if (v < 0.1) return '<0.1%'
  return v < 9.95 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`
}

const n = v => v.toLocaleString('en-US')

/**
 * The story as a sentence and the reason under it. `period` is the window before
 * in words ("the previous hour", previousPeriodText); the reason is what the
 * people who left had seen, and is left out when few of them saw anything.
 */
export function storyText({ kind, step }, period) {
  const { label, left, leftPct, prev, payFailed, withError } = step
  if (kind === 'steady') {
    const most = `Most leave at ${label}: ${fmtShare(leftPct)} of those who reached it`
    return prev
      ? { title: `No step lost noticeably more people than in ${period}.`, reason: `${most}, ${fmtShare(prev.leftPct)} in ${period}.` }
      : { title: `${most}.`, reason: '' }
  }
  const title = `More people than usual left at ${label}: ${fmtShare(leftPct)} of those who reached it, against ${fmtShare(prev.leftPct)} in ${period}.`
  const of = `Of the ${n(left)} who left there,`
  if (payFailed >= left / 4) return { title, reason: `${of} ${n(payFailed)} saw a payment fail.` }
  if (withError >= left / 4) return { title, reason: `${of} ${n(withError)} saw an error on that page.` }
  return { title, reason: '' }
}
