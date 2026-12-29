// The monitor form's own half (docs/monitors/DESIGN.md 3.3): what a draft holds,
// what is wrong with it, and which status codes a pattern accepts. Pure, so
// every message is tested without rendering a field.

import { LOCATION_IDS, codeMatcher, isScript, locationsOf } from '@/data/monitors'
import { DEFAULT_GROUP } from '@/utils/alerts/catalog'
import { ACTIONS } from './script'

// ---------- Status codes ----------

/** The codes the form tries a pattern on out loud: the ones a health check meets. */
export const COMMON_CODES = [200, 201, 204, 301, 302, 304, 400, 401, 403, 404, 429, 500, 502, 503, 504]

const FIRST_CODE = 100
const LAST_CODE = 599

// Every code a pattern accepts, as a check judges it, in [first, last] runs.
// Null when it does not compile.
function acceptedRanges(pattern) {
  const accepts = codeMatcher(pattern)
  if (!accepts) return null
  const ranges = []
  for (let code = FIRST_CODE; code <= LAST_CODE; code++) {
    if (!accepts(code)) continue
    const last = ranges[ranges.length - 1]
    if (last?.[1] === code - 1) last[1] = code
    else ranges.push([code, code])
  }
  return ranges
}

/**
 * What a pattern lets through: `{ ok, common, any }`. `ok` is false when it
 * does not compile, `common` are the codes of COMMON_CODES it accepts, and
 * `any` is whether it accepts some code at all, common or not.
 */
export function acceptedCodes(pattern) {
  const accepts = codeMatcher(pattern)
  if (!accepts) return { ok: false, common: [], any: false }
  return { ok: true, common: COMMON_CODES.filter(accepts), any: acceptedRanges(pattern).length > 0 }
}

/**
 * A pattern as the codes it accepts: '200', '200-299', '200, 503'. One that
 * needs more than three ranges is clearer as it was written, and so is one that
 * accepts nothing or does not compile.
 */
export function codesText(pattern) {
  const ranges = acceptedRanges(pattern)
  if (!ranges?.length || ranges.length > 3) return String(pattern ?? '')
  return ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ')
}

const SHOWN_CODES = 6

/**
 * The line under the pattern: which common codes it accepts, and what happens
 * to the rest. Null while there is a problem to show in its place.
 */
export function acceptsText(pattern) {
  if (!String(pattern ?? '').trim()) return null
  const { ok, common, any } = acceptedCodes(String(pattern).trim())
  if (!ok || !any) return null
  if (!common.length) return 'Accepts no common status code.'
  const more = common.length - SHOWN_CODES
  const list = common.slice(0, SHOWN_CODES).join(', ')
  return `Accepts ${list}${more > 0 ? ` and ${more} more common code${more === 1 ? '' : 's'}` : ''}. Any other answer reads Unhealthy.`
}

// ---------- Drafts ----------
//
// Headers are rows while they are edited, since a half-typed name is not a key
// yet; the record keeps production's object. A script's steps are rows with a
// `key` of their own, so one that is moved takes its fields and its focus along.
// Both halves are kept while the form is open: trying the other kind of check
// and coming back loses nothing.

let stepKeys = 0
/** A step as the form holds it; `step` left out for an empty one. */
export const draftStep = ({ action = 'click', target = '', value = '', secret = false } = {}) => ({
  key: `s${++stepKeys}`, action, target, value, secret,
})

/** What a new script starts from: the one step every script has first. */
const blankSteps = () => [draftStep({ action: 'open' })]

export const blankDraft = () => ({
  name: '', group: DEFAULT_GROUP, kind: 'address', url: '', headers: [], codes: '2..',
  locations: LOCATION_IDS, every: 60, steps: blankSteps(),
})

/** A monitor as the form holds it; a clone is the same monitor under another name. */
export function draftFromMonitor(m, { clone = false } = {}) {
  const script = isScript(m)
  return {
    ...blankDraft(),
    name: clone ? `Copy of ${m.name}` : m.name,
    group: m.group_name,
    kind: script ? 'script' : 'address',
    locations: locationsOf(m),
    ...(script
      ? { every: m.every, steps: m.steps.map(draftStep) }
      : { url: m.url, headers: Object.entries(m.headers ?? {}).map(([key, value]) => ({ key, value })), codes: m.success_codes_regex }),
  }
}

const trim = v => String(v ?? '').trim()
const filled = h => trim(h.key) !== '' || trim(h.value) !== ''

// The fields that belong to one kind of check and mean nothing on the other.
const OF_ADDRESS = ['method', 'headers', 'success_codes_regex']
const OF_SCRIPT = ['type', 'every', 'steps']
const without = (record, keys) => Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)))

// A step as the record keeps it: only what its action uses.
const savedStep = (s, i) => ({
  id: i + 1, action: s.action, target: trim(s.target),
  ...(ACTIONS[s.action].value ? { value: s.value, ...(s.secret ? { secret: true } : null) } : null),
})

/**
 * The record a draft saves as. What the form does not show (the id, the method)
 * is `before`'s; without one it is a new monitor, asked for with GET, which is
 * all production does. Whether it is paused is the store's to say. A monitor
 * checked from everywhere names no location, as one always has.
 */
export function monitorFromDraft(draft, before = null) {
  const script = draft.kind === 'script'
  const locations = LOCATION_IDS.filter(id => draft.locations.includes(id))
  return {
    ...without(before ?? {}, ['locations', ...(script ? OF_ADDRESS : OF_SCRIPT)]),
    ...(script ? { type: 'browser' } : { method: before?.method ?? 'GET' }),
    name: trim(draft.name),
    group_name: trim(draft.group) || DEFAULT_GROUP,
    url: trim(script ? draft.steps[0].target : draft.url),
    ...(script ? { every: draft.every, steps: draft.steps.map(savedStep) } : {
      headers: Object.fromEntries(draft.headers.filter(filled).map(h => [trim(h.key), trim(h.value)])),
      success_codes_regex: trim(draft.codes),
    }),
    ...(locations.length < LOCATION_IDS.length ? { locations } : null),
  }
}

// An added row nobody typed in is not a change: leaving should not ask about it.
const said = d => JSON.stringify([d.name, d.group, d.kind, d.url, d.codes, d.headers.filter(filled).map(h => [h.key, h.value]),
  [...d.locations].sort(), d.every, d.steps.map(({ key: _key, ...s }) => s)])

/** Whether two drafts say different things. */
export const isDirty = (a, b) => said(a) !== said(b)

/** The steps with one moved a place up (`by` -1) or down (1); as they were where there is no such place. */
export function movedStep(steps, i, by) {
  const to = i + by
  // The first step opens the page, and nothing comes before it.
  if (i < 1 || to < 1 || to >= steps.length) return steps
  const next = [...steps]
  next.splice(to, 0, ...next.splice(i, 1))
  return next
}

/** Whether a field is one whose value should start hidden: a password asked for in the open is the exception. */
export const looksSecret = target => /pass(word|code|phrase)|secret|token|\bpin\b|\bcvc\b|\bcvv\b/i.test(target)

// ---------- What is wrong ----------

function urlProblem(url) {
  if (!url) return 'Enter the address to check.'
  try {
    // `new URL` forgives "https:/shop", so the two slashes are asked for here.
    if (/^https?:\/\/[^/]/i.test(url) && new URL(url).hostname) return null
  } catch { /* not an address */ }
  return 'Enter a full address starting with http:// or https://.'
}

function codesProblem(pattern) {
  if (!pattern) return 'Enter the status codes that count as up, for example "2.." or "200".'
  const { ok, any } = acceptedCodes(pattern)
  if (!ok) return 'This is not a valid regular expression.'
  return any ? null : 'No status code matches this, so the monitor could never be up.'
}

// The characters HTTP allows in a header's name. Names with an underscore or a
// dot are in real use, and a monitor that needs one could not be made without.
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/

function headerProblem(row, i, rows) {
  const key = trim(row.key)
  if (!filled(row)) return null
  if (!key) return 'Name this header, or remove the row.'
  if (!HEADER_NAME.test(key)) return 'Use only plain letters, digits and marks like "-", "_" and "." in a header name.'
  if (!trim(row.value)) return 'Give this header a value, or remove the row.'
  const earlier = rows.slice(0, i).some(h => trim(h.key).toLowerCase() === key.toLowerCase())
  return earlier ? 'This header is already in the list.' : null
}

function stepProblem(step, i) {
  const { target, value } = ACTIONS[step.action]
  if (i === 0) return urlProblem(trim(step.target))
  if (!trim(step.target)) return `Enter the ${target.toLowerCase()}, or remove this step.`
  if (step.action === 'open') return urlProblem(trim(step.target))
  return value && !trim(step.value) ? 'Enter the text to type, or remove this step.' : null
}

/**
 * Everything left to finish, in the order the fields stand on screen:
 * `[{ field, message }]`, `field` being 'name', 'url', 'header-<row>',
 * 'codes', 'step-<row>' or 'locations'. Empty when the draft can be saved.
 */
export function validateMonitor(draft) {
  const problems = [
    ['name', trim(draft.name) ? null : 'Give the monitor a name.'],
    ...(draft.kind === 'script' ? draft.steps.map((s, i) => [`step-${i}`, stepProblem(s, i)]) : [
      ['url', urlProblem(trim(draft.url))],
      ...draft.headers.map((h, i, rows) => [`header-${i}`, headerProblem(h, i, rows)]),
      ['codes', codesProblem(trim(draft.codes))],
    ]),
    ['locations', draft.locations.length ? null : 'Choose at least one location.'],
  ]
  return problems.filter(([, message]) => message).map(([field, message]) => ({ field, message }))
}
