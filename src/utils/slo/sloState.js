// What an objective's state is called, and how urgent it is (docs/slo/DESIGN.md
// D2). One table, read by /slo, the service page's section and the notice, so
// the same objective never has two verdicts.
//
// The word is about the budget; the colour is about the budget AND how fast it
// is going. "At risk" covers three rows on purpose, because in none of them is
// the budget gone, but one with fifty minutes left must not look like one that
// has sat at 24% for a week: a fast burn makes it critical.

import { statusForBudgetSpent } from '@/utils/status'

/** The states in the page's order, worst first; `id` is also the address's `state=`. */
export const SLO_STATES = [
  { id: 'missed', label: 'Missed' },
  { id: 'at-risk', label: 'At risk' },
  { id: 'on-track', label: 'On track' },
  { id: 'not-counted', label: 'Not counted' },
]
const LABELS = Object.fromEntries(SLO_STATES.map(s => [s.id, s.label]))

/** A burn rate as it is said: '62×', and with one decimal under 10, where it matters ('6.4×', '7×'). */
export const burnRateText = rate => `${rate < 10 ? Math.round(rate * 10) / 10 : Math.round(rate)}×`

/**
 * An objective's state: `{ id, label, status, rank, note }`. `spent` is how much
 * of the 28-day budget is gone, in percent; `burning` is `burningNow`'s answer
 * (data/slo.js) or null; `counted` is false for one left out on purpose. `rank`
 * orders a list worst first, finer than `id`: burning fast, then burning
 * slowly, then the rest of At risk. `note` is the second line, '' when there is
 * nothing to add.
 */
export function sloStateOf({ spent, burning = null, counted = true }) {
  const state = (id, rank, status, note = '') => ({ id, label: LABELS[id], status, rank, note })
  if (!counted) return state('not-counted', 5, statusForBudgetSpent(null))
  const status = statusForBudgetSpent(spent)
  // Nothing left outranks how fast it is going: there is nothing left to burn.
  if (spent >= 100) return state('missed', 0, status)
  if (burning) {
    const note = `Burning ${burnRateText(burning.rate)} too fast`
    return burning.speed === 'fast' ? state('at-risk', 1, 'critical', note) : state('at-risk', 2, 'warning', note)
  }
  return status === 'warning' ? state('at-risk', 3, status) : state('on-track', 4, status)
}
