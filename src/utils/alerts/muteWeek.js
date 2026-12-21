// A mute window drawn as a week (docs/alerts/DESIGN.md D10): seven rows of
// twenty-four hours, the window shaded on the days it runs, an overnight one
// wrapping into the next morning. Production says only "Start at 21:00 · Mute
// for 10h · Everyday", which leaves the reader to work out that Saturday
// night runs into Sunday.

import { muteCovering, nextMute } from './routing'
import { muteOf, muteWindowProblem } from './editorDraft'
import { formatDuration } from './describe'

export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DAY = 1440

/**
 * The stretches a window covers, per weekday row, in minutes of the window's
 * own day: `[{ day: 0..6 (Monday first), from, to }]`. No weekdays means every
 * day, as production's help says; a window longer than a day carries on
 * through the next rows, and nothing runs past a week.
 */
export function weekSegments(w) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(w?.start ?? '')
  const length = Math.min(7 * DAY, (Number(w?.hours) || 0) * 60 + (Number(w?.minutes) || 0))
  if (!m || !(length > 0)) return []
  const start = Number(m[1]) * 60 + Number(m[2])
  const days = w.weekdays?.length ? WEEKDAYS.map((d, i) => (w.weekdays.includes(d) ? i : -1)).filter(i => i >= 0) : WEEKDAYS.map((_, i) => i)
  const out = []
  for (const first of days) {
    let left = length
    let day = first
    let from = start
    while (left > 0) {
      const to = Math.min(DAY, from + left)
      out.push({ day, from, to })
      left -= to - from
      day = (day + 1) % 7
      from = 0
    }
  }
  return out
}

/**
 * Whether the window holds now, and until when, or when it next opens:
 * `{ active: true, end }` or `{ active: false, start }` in unix seconds, or
 * null when it never opens. Read in the window's own timezone, through the
 * same routing maths the notification log uses.
 */
export function muteWindowState(w, nowSec) {
  const interval = muteOf([w]).time_intervals[0]
  const now = muteCovering(interval, nowSec)
  if (now) return { active: true, end: now.end }
  const next = nextMute(interval, nowSec)
  return next ? { active: false, start: next.start } : null
}

// "21:00 for 10h · Mon–Fri · Asia/Calcutta", or null while the window has no
// start or no length: what a mute window card's title says after
// its number (the user's call, 2026-12-22; D10 revised).
export function windowSummary(w) {
  // Only a length the card would save: never a title that reads right over a
  // field said to be wrong (on review). A missing zone alone still titles.
  const problem = muteWindowProblem({ ...w, location: w.location || 'UTC' })
  if (problem) return null
  const sec = Number(w.hours) * 3600 + Number(w.minutes) * 60
  const days = w.weekdays.length === 0 || w.weekdays.length === 7 ? 'every day' : daysText(w.weekdays)
  return [`${w.start} for ${formatDuration(sec)}`, days, w.location].filter(Boolean).join(' · ')
}
// Three or more days in a row read as a range, a run over the weekend too
// ("Fri–Mon", on review); else the days Monday first.
function daysText(weekdays) {
  const on = new Set(weekdays.map(d => WEEKDAYS.indexOf(d)))
  const idx = [...on].sort((a, b) => a - b)
  const first = idx.find(d => !on.has((d + 6) % 7))
  if (first !== undefined && idx.length > 2) {
    let last = first
    while (on.has((last + 1) % 7)) last = (last + 1) % 7
    const length = ((last - first + 7) % 7) + 1
    if (length === idx.length) return `${WEEKDAY_SHORT[first]}–${WEEKDAY_SHORT[last]}`
  }
  return idx.map(i => WEEKDAY_SHORT[i]).join(', ')
}
