// What the Agent Configuration form does with an app's settings: the draft its
// boxes hold, what is wrong with one in a sentence, and what its three rates come
// to. Apart from the component, so the rules are tested without drawing it.

/** What the form refuses beside a percentage: how long a recording may be kept. */
export const RETENTION_LIMITS = Object.freeze({ min: 1, max: 365 })

const RATES = ['sessionSampleRate', 'replaySampleRate', 'errorReplaySampleRate']
const SELECTORS = ['maskSelectors', 'blockSelectors']

/** Settings → the form's own state: numbers as they are typed, selectors one to a line. */
export function draftOf(settings) {
  const draft = { ...settings }
  for (const k of [...RATES, 'retentionDays']) draft[k] = String(settings[k])
  for (const k of SELECTORS) draft[k] = settings[k].join('\n')
  return draft
}

const numberOf = v => (/^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN)
const linesOf = v => [...new Set(v.split('\n').map(l => l.trim()).filter(Boolean))]

/** A draft without problems → the settings to keep. */
export function settingsOf(draft) {
  const settings = { ...draft }
  for (const k of [...RATES, 'retentionDays']) settings[k] = numberOf(draft[k])
  for (const k of SELECTORS) settings[k] = linesOf(draft[k])
  return settings
}

/**
 * Whether a draft says anything the settings it was opened on do not. A space
 * around a number, or a selector written twice, is nothing to lose.
 */
export function isChanged(draft, settings) {
  const now = draftOf(settingsOf(draft))
  const then = draftOf(settings)
  return Object.keys(then).some(k => now[k] !== then[k])
}

// The browser's own reading of a selector; without one (a test) any is taken.
function isSelector(text) {
  if (typeof document === 'undefined') return true
  try {
    document.createDocumentFragment().querySelector(text)
    return true
  } catch { return false }
}

/**
 * What is wrong with a draft, by field, each in a sentence; empty when nothing
 * is. `readable` is how a selector is checked, for the tests.
 */
export function problemsOf(draft, readable = isSelector) {
  const problems = {}
  for (const k of RATES) {
    const v = numberOf(draft[k])
    if (!(v >= 0 && v <= 100)) problems[k] = 'Enter a percentage from 0 to 100.'
  }
  const { min, max } = RETENTION_LIMITS
  const days = numberOf(draft.retentionDays)
  if (!(Number.isInteger(days) && days >= min && days <= max)) problems.retentionDays = `Enter a whole number of days from ${min} to ${max}.`
  for (const k of SELECTORS) {
    const bad = linesOf(draft[k]).find(l => !readable(l))
    if (bad) problems[k] = `“${bad}” is not a CSS selector.`
  }
  return problems
}

// Out of a hundred sessions: whole where it can be, or one decimal.
const outOf100 = v => String(+v.toFixed(1))

/**
 * What the three rates come to, since each is a share of what the one before it
 * leaves. '' while one of them is not a rate.
 */
export function recordedText(draft) {
  const [collect, record, late] = RATES.map(k => numberOf(draft[k]))
  if (![collect, record, late].every(v => v >= 0 && v <= 100)) return ''
  if (collect === 0) return 'No session is collected, so none is recorded.'
  const full = (collect * record) / 100
  const fromError = ((collect - full) * late) / 100
  if (full + fromError === 0) return 'No session is recorded.'
  if (full === 0) return `No session is recorded from its start, and up to ${outOf100(fromError)} of every 100 from their first error on.`
  const inFull = `${outOf100(full)} of every 100 sessions ${full === 1 ? 'is' : 'are'} recorded from start to finish`
  return fromError > 0 ? `${inFull}, and up to ${outOf100(fromError)} more from their first error on.` : `${inFull}.`
}
