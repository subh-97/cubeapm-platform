import { MAX_ERROR_COUNT } from './samplingSettings'

// The settings drawer's form, as text and ticks, and the settings it stands for.

/** What the fixed box starts at when nobody has chosen a number yet. */
const FIRST_COUNT = 10

export const formOf = ({ disabled, errorCount }) => ({
  on: !disabled,
  fixed: errorCount > 0,
  count: String(errorCount || FIRST_COUNT),
})

/** What is wrong with the number, or null. Asked only where the number is used. */
export function countProblem({ on, fixed, count }) {
  if (!on || !fixed) return null
  const text = count.trim()
  if (!text) return 'Enter how many to keep, or choose Dynamic.'
  if (!/^\d+$/.test(text)) return 'Enter a whole number.'
  const n = Number(text)
  if (n < 1) return 'Keep at least 1, or choose Dynamic.'
  if (n > MAX_ERROR_COUNT) return `Enter ${MAX_ERROR_COUNT.toLocaleString('en-US')} or less.`
  return null
}

/**
 * The form's settings. With sampling off the number is not used and may be half
 * typed: `saved`'s own then stands, for the day it is turned on again.
 */
export function settingsOf(form, saved) {
  const usable = !countProblem({ ...form, on: true })
  return {
    disabled: !form.on,
    errorCount: usable ? (form.fixed ? Number(form.count) : 0) : saved.errorCount,
  }
}
