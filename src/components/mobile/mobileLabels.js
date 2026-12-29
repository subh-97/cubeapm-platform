// The Mobile page's words: how a session's length and a gap are spoken, why a
// request failed, what an event of a session was, what a filter says, and the
// same rows in Mobile Traces' own fields. Kept out of the components so they
// can be tested, and so those files export nothing but components.

import { httpReason } from '@/utils/errorsPage'
import { formatElapsed } from '@/utils/alerts/describe'
import {
  MOBILE_THRESHOLDS, STATUS_LABELS, statusForAnrRate, statusForCrashRate, statusForMobileHttpErrors,
} from '@/utils/status'
import { isAppFrame } from '@/components/errors/stackTrace.js'
import { fmtLoadTime } from '@/components/charts/chartDefaults'
import { VERSION_FIELD, mobileTracesFilters } from '@/utils/mobileUrl'

const HOUR_SEC = 3600

/* ---- times ---- */

/**
 * How long a session lasted: "42s", "4m 55s", "1h 5m". The app's elapsed time
 * with its seconds kept under an hour, because sessions average under five
 * minutes in every range and the minute alone would hide every change.
 */
export function fmtSession(sec) {
  if (sec == null || Number.isNaN(sec)) return ''
  const s = Math.max(0, Math.round(sec))
  if (s < 60 || s >= HOUR_SEC || s % 60 === 0) return formatElapsed(s)
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

/**
 * The time between two events of a session: "366 ms", "6.49 s", "1m 3s". The
 * seconds stay past a minute, or every event before a slow request reads alike.
 */
export const fmtGap = ms => (ms < 60_000 ? fmtLoadTime(Math.min(ms, 59_990)) : fmtSession(ms / 1000))

/** A percentage inside a sentence: one decimal is enough to read past. */
export const fmtPctWord = v => (v == null || Number.isNaN(v) ? '' : `${v.toFixed(1)}%`)

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/* ---- severity ---- */

const linesText = ({ warn, critical }) => `Warning from ${warn}%, critical from ${critical}%.`
const { crashRatePct, anrRatePct, httpErrorPct } = MOBILE_THRESHOLDS

/** The three judged figures: who judges each, and the sentence that says how. */
export const JUDGED = {
  crashRate: { statusOf: statusForCrashRate, lines: linesText(crashRatePct) },
  anrRate: { statusOf: statusForAnrRate, lines: linesText(anrRatePct) },
  httpErrPct: { statusOf: statusForMobileHttpErrors, lines: linesText(httpErrorPct) },
}

const RATED = new Set(['warning', 'critical'])

/** The chip beside a judged figure; null while it is fine, or was not measured. */
export function ratingFor(figure, pct) {
  const { statusOf, lines } = JUDGED[figure]
  const status = statusOf(pct)
  return RATED.has(status) ? { status, label: STATUS_LABELS[status], title: lines } : null
}

/* ---- backends ---- */

/**
 * Why a call's own service reads better than the phones do: phones count the
 * calls a gateway answered for it, and the ones that never arrived. Said
 * wherever a reader can leave for that service. `errPct` is the phones' rate;
 * in a window of a few minutes they can fail no more often than the service,
 * and then there is nothing to explain. '' without a figure for the service.
 */
export function backendSentence(backend, errPct) {
  if (backend?.errPct == null) return ''
  const own = `${backend.service} itself failed ${backend.errPct}% of the calls it handled.`
  return errPct > backend.errPct ? `${own} Phones also count calls that never reached it.` : own
}

/* ---- failures ---- */

export const NO_ANSWER = 'No answer'

/** What a request came back with: "503 Service Unavailable", or "No answer". */
export function answerText(code) {
  if (String(code) === '0') return NO_ANSWER
  return `${code} ${httpReason(code)}`.trim()
}

// The phones' own network errors, in both platforms' spellings. Anything else
// is printed as it came.
const REASONS = [
  [/TimedOut|SocketTimeoutException/, 'timed out'],
  [/NetworkConnectionLost|Connection reset/, 'connection lost'],
  [/NotConnectedToInternet|UnknownHostException/, 'offline'],
]
export const reasonWord = message => REASONS.find(([re]) => re.test(message))?.[1] ?? message

const capital = s => s.charAt(0).toUpperCase() + s.slice(1)

/** "Connection lost 55, timed out 15, offline 7", most first; '' when every request was answered. */
export function reasonsText(reasons) {
  const by = new Map()
  for (const { value, count } of reasons) by.set(reasonWord(value), (by.get(reasonWord(value)) ?? 0) + count)
  return capital([...by].sort((a, b) => b[1] - a[1]).map(([word, n]) => `${word} ${n.toLocaleString()}`).join(', '))
}

/** An address's answers: "503 126, 502 112, no answer 9". */
export const codesText = codes => capital(codes
  .map(({ value, count }) => `${value === '0' ? 'no answer' : value} ${count.toLocaleString()}`).join(', '))

const KIND_WORDS = {
  api: 'App API', cdn: 'CDN', maps: 'Maps', analytics: 'Analytics', attribution: 'Attribution',
  captcha: 'Captcha', payments: 'Payment providers', push: 'Push',
}
/** What a call was for. */
export const kindWord = category => (Object.hasOwn(KIND_WORDS, category) ? KIND_WORDS[category] : category)

/** A failed-request group as ErrorGroupsPanel's row: what failed, and what came back. */
export function errorRow(group, by) {
  const kind = kindWord(group.category)
  const reasons = reasonsText(group.reasons)
  const said = by === 'path'
    ? { exception: codesText(group.codes), message: kind }
    : { exception: answerText(group.code), message: group.code === '0' ? reasons : by === 'status' ? kind : '' }
  return {
    ...group,
    ...said,
    endpoint: by === 'kind' ? kind : group.endpoint,
    // The phone's own words, for whoever wants the exact text.
    title: group.reasons.map(r => `${r.count.toLocaleString()} × ${r.value}`).join('\n'),
  }
}

/* ---- crashes ---- */

/** "ImageCache.swift line 133" of "ImageCache.swift line 133 in Cubedemo.ImageCache.evict". */
export const shortLocation = location => String(location).split(' in ')[0]

/** The exception's class without its package. */
export const shortException = name => String(name ?? '').split('.').pop()

const PLATFORM_WORDS = { ios: 'iOS', android: 'Android' }
export const platformWord = platform => PLATFORM_WORDS[platform] ?? platform

const APP_PREFIXES = ['Cubedemo.', 'com.cubedemo.']
/** Whether a stack frame is the app's own code, on either platform. */
export const isMobileAppFrame = frame => isAppFrame(frame, APP_PREFIXES)

function frameText({ className, fileName, lineNumber, methodName, symbolInfo }) {
  // A frame of the system's has no file: its library stands where the file would.
  if (!fileName) return `${className}.${methodName}(${symbolInfo})`
  return `${symbolInfo.split('(')[0]}(${fileName}:${lineNumber})`
}

/**
 * A crash record's stack as text, throw first, in the one spelling the stack
 * view reads. '' when the record has none that can be read.
 */
export function crashStackText(tags) {
  let frames
  try {
    frames = JSON.parse(tags?.stacktrace ?? '')?.stack
  } catch {
    frames = null
  }
  if (!Array.isArray(frames) || !frames.length) return ''
  return [`${tags.exception_name}: ${tags.exception_cause}`, ...frames.map(f => `    at ${frameText(f)}`)].join('\n')
}

/* ---- the events of a session ---- */

const bare = name => String(name).replace(/^(Display|Tap) /, '').replace(/(ViewController|Activity)$/, '')
const address = t => `${t.domain}${t.path}`

const EVENT_ATTR = { CheckoutStep: 'step', SearchPerformed: 'searchTerm', PromoApplied: 'promoCode', CartUpdated: 'addedSku' }

/**
 * An event of a session in words: `kind` what it was, `text` which one, and for
 * a request `answer` and `took`, how it went.
 */
export function eventWords(ev) {
  switch (ev.kind) {
    case 'crash': return { kind: 'Crash', text: `${shortException(ev.crash.name)}: ${ev.crash.cause}` }
    case 'request': return {
      kind: 'Request', text: `${ev.target.method} ${address(ev.target)}`,
      answer: ev.code === '0' ? NO_ANSWER : ev.code, took: fmtLoadTime(ev.durMs),
    }
    case 'screen': return { kind: 'Screen', text: bare(ev.name) }
    case 'tap': return { kind: 'Tap', text: bare(ev.name) }
    case 'breadcrumb': return { kind: 'Breadcrumb', text: ev.name }
    case 'custom': {
      const detail = ev.attrs?.[EVENT_ATTR[ev.type]]
      return { kind: 'App event', text: detail ? `${ev.type}: ${detail}` : ev.type }
    }
    case 'launch': return { kind: 'App launch', text: 'The app was opened' }
    case 'session': return { kind: 'Session start', text: 'The session began' }
    case 'install': return { kind: 'Install', text: 'First launch after an install' }
    default: return { kind: 'Event', text: String(ev.name ?? ev.kind) }
  }
}

/** The failed request a crash followed: "GET host/path got no answer (connection lost) after 554 ms". */
export function failedRequestText(ev) {
  const what = `${ev.target.method} ${address(ev.target)}`
  return ev.code === '0'
    ? `${what} got no answer (${reasonWord(ev.network?.message ?? '')}) after ${fmtLoadTime(ev.durMs)}`
    : `${what} came back ${answerText(ev.code)} after ${fmtLoadTime(ev.durMs)}`
}

/* ---- filters ---- */

const COUNTRIES = { US: 'United States', IN: 'India', CA: 'Canada', DE: 'Germany', GB: 'United Kingdom' }
export const countryWord = code => (Object.hasOwn(COUNTRIES, code) ? COUNTRIES[code] : code)

// The page's five `filters` selects. `options` is which list of
// mobileFilterOptions it draws; `value` turns an option into what the phones
// record, and `label` a recorded value into what is read.
export const FILTER_SELECTS = [
  { field: 'os_name', label: 'Platform', options: 'platform' },
  { field: 'os_version', label: 'OS', options: 'os', value: o => o.split(' ')[1], word: (v, all) => all.find(o => o.split(' ')[1] === v) ?? v },
  { field: 'device_model', label: 'Device', options: 'device' },
  { field: 'countryCode', label: 'Country', options: 'country', word: countryWord },
  { field: 'connectionType', label: 'Connection', options: 'connection' },
]

/** A select's options as they read, and back from one to the value it filters by. */
export function filterOptionsOf(select, options) {
  const values = options[select.options]
  const words = select.value ? values : values.map(v => (select.word ? select.word(v, values) : v))
  return { words, valueOf: word => (select.value ? select.value(word) : values[words.indexOf(word)]) }
}

/**
 * What a select shows for the filters on its field: "Pixel 8", and for the
 * operators only a link can bring, "Not Pixel 8" and "Pixel 8, Pixel 7a".
 */
export function filterText(select, filters, options) {
  const all = options[select.options]
  const say = v => (select.word ? select.word(v, all) : v)
  return filters.filter(f => f.field === select.field).map(({ operator, values }) => {
    const names = values.map(say).join(', ')
    return operator === '!=' || operator === '!in' ? `Not ${names}` : names
  }).join('; ')
}

const andList = names => (names.length < 2 ? names.join('')
  : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

// The releases a link asked for, or '' where it asked with an operator that is
// not one of Mobile's.
function releasesAsked({ operator, values }) {
  const names = operator === '=' || operator === '!=' ? values.slice(0, 1) : values
  if (!names.length) return ''
  if (operator === '!=' || operator === '!in') return `every release but ${andList(names)}`
  if (operator !== '=' && operator !== 'in') return ''
  return `${names.length === 1 ? 'release' : 'releases'} ${andList(names)}`
}

/**
 * What a link filtered by that Mobile cannot, for the toast that says so. A
 * field with a filter of its own on this page is not called one Mobile cannot
 * filter by: what it could not do is said instead.
 */
export function droppedText({ unreadable, fields, known = [] }) {
  if (unreadable) return 'This link\'s filters could not be read, so Mobile opened without them.'
  const said = []
  const left = names => `so ${names.length === 1 ? 'it was' : 'they were'} left out`
  const other = fields.filter(f => !known.some(k => k.spelled === f))
  if (other.length) said.push(`filtered by ${andList(other)}, which Mobile cannot filter by, ${left(other)}`)
  const releases = known.filter(k => k.field === VERSION_FIELD).map(releasesAsked).filter(Boolean)
  if (releases.length) said.push(`asked for ${andList(releases)}. Mobile can filter by one release only, so that was left out`)
  const awkward = [...new Set(known.filter(k => k.field !== VERSION_FIELD || !releasesAsked(k)).map(k => k.spelled))]
  if (awkward.length) said.push(`filtered by ${andList(awkward)} in a way Mobile cannot, ${left(awkward)}`)
  return said.map((s, i) => `${i ? 'It' : 'This link'} also ${s}.`).join(' ')
}

/* ---- the same rows in Mobile Traces ---- */

const eq = (field, value) => ({ field, op: 'eq', value })
const FAILED = eq('eventType', 'MobileRequestError')

/** One address's requests. */
export const requestFilters = ({ endpoint, path }) => {
  const [method, domain] = endpoint.split(' ')
  return [eq('requestMethod', method), eq('requestDomain', domain), ...(path ? [eq('requestPath', path)] : [])]
}

/** A failed-request group's requests, whichever way it was grouped. */
export function errorGroupFilters(group, by) {
  if (by === 'kind') return [eq('category', group.category), eq('statusCode', group.code)]
  const at = requestFilters({ endpoint: `${group.method} ${group.domain}`, path: group.path })
  return by === 'path' ? [...at, FAILED] : [...at, eq('statusCode', group.code)]
}

/** A device's, an OS's or a release's events, off one of its phones. */
export function phoneFilters(dim, phone) {
  if (dim === 'device') return [eq('device_model', phone.device_model)]
  if (dim === 'os') return [eq('os_name', phone.os_name), eq('os_version', phone.os_version)]
  return [eq('service.version', phone.release)]
}

/**
 * `extra` with the page's own filters, for openLink({ view: 'mtraces' }): what
 * is on this page is what is asked for over there. One said twice is asked once.
 */
export function tracesFilters(extra, state) {
  const own = mobileTracesFilters(state).filter(f => !extra.some(e => e.field === f.field && e.op === f.op && e.value === f.value))
  return [...extra, ...own]
}

/** The page's own filter that leaves only a breakdown row's phones, as a state patch. */
export function phonePatch(dim, phone, { filters }) {
  if (dim === 'release') return { sv: phone.release }
  const field = dim === 'device' ? 'device_model' : 'os_version'
  const value = dim === 'device' ? phone.device_model : phone.os_version
  return { filters: [...filters.filter(f => f.field !== field), { field, operator: '=', values: [value] }] }
}

/* ---- reading a record ---- */

const LONG_TAGS = new Set(['stacktrace', 'analytics_events', 'thread_dump'])

/** A record as its event shows it opened: every field it has, but not the ones the page prints whole. */
export function recordJson(row) {
  const kept = Object.entries(row.tags).filter(([k, v]) => v !== 'UNSET' && v !== '' && !LONG_TAGS.has(k))
  return JSON.stringify(Object.fromEntries(kept), null, 2)
}

/** An id with its middle left out, for a line that has other things to say. */
export const shortId = id => (String(id).length > 12 ? `${id.slice(0, 4)}…${id.slice(-4)}` : String(id))
