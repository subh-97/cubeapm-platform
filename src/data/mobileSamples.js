/**
 * The phones behind the Mobile page (docs/mobile/DESIGN.md 5.1, 5.3, 5.4):
 *
 *   - `quietPhones()` and `hotPhones()`: the same 4,096 sessions of the Mobile
 *     Traces generator, once on a quiet day and once inside the outage. Every
 *     figure in mobile.js is a share of the two, so no tab can hold a rate of
 *     its own;
 *   - `mobileFatalEvents(win, kind)`: the crashes and freezes of a window, each
 *     one a real session placed so that it dies at that second;
 *   - `mobilePlainEvents(win)`: the records Mobile Traces lists with no query,
 *     each with what it is counted as;
 *   - `mobileFatalSample(recordId)`: one crash or freeze, from its row's id.
 *
 * It holds no figure, and imports neither explorerSources nor
 * mobileTraceFields. Nothing is computed at import.
 */

import {
  MOBILE_ANRS, MOBILE_CRASHES, MOBILE_FATALS_PER_MIN, MOBILE_SCENARIO, buildMobileSession, mobileFatalAt,
  mobileFatalChance, mobileFirstSeen, mobileIdentity, mobileRecordAt, mobileRowsForWindow, mobileVolumeForWindow,
  mobileWord,
} from '@/data/mobileTracesExplorer'
import { BASE_TIME, REFERENCE_WINDOW, minuteInstant, sampleAt } from '@/data/timeWindow'

export { mobileFirstSeen }

const BASE_MS = BASE_TIME.getTime()
const MIN_MS = 60_000
const HOUR_MS = 60 * MIN_MS

/** How many sessions the generator can tell apart: twelve bits of its word. */
export const MOBILE_SESSIONS = 4096

// Far enough back that no request meets the incident, and well inside it.
const QUIET_AT = BASE_MS - 26 * HOUR_MS
const HOT_AT = BASE_MS - 10 * MIN_MS

const sum = (list, of) => list.reduce((a, x) => a + of(x), 0)

/* ---- the two populations ---- */

/** The phone, release and place a session ran on, in the filters' own names. */
const phoneOf = ({ common }) => ({
  os_name: common.os_name,
  os_version: common.os_version,
  device_model: common.device_model,
  maker: common.device_manufacturer,
  release: common['service.version'],
  countryCode: common.countryCode,
  connectionType: common.connectionType,
})

/** What an event other than a request is, for counting the ones that are alike. */
const whatOf = ev => [ev.kind, ev.name ?? ev.type].filter(Boolean).join('|')

/** One session, as the counts read it. */
export function mobileVisit(word, startMs = QUIET_AT) {
  const s = buildMobileSession(word, startMs)
  const out = { word, phone: phoneOf(s), lengthMs: s.lengthSec * 1000, ok: 0, calls: [], rest: [], screens: 0, screenMs: 0, install: 0, crash: 0, anr: 0 }
  s.events.forEach((ev, idx) => {
    if (ev.kind === 'request') {
      out.calls.push({ key: ev.key, code: ev.code, net: ev.network?.message ?? '', ms: ev.durMs, failed: ev.failed, idx, at: ev.at })
      if (!ev.failed) out.ok++
      return
    }
    // The record's band in the volume histogram: a crash and a freeze are in
    // the failing one and a custom event has no status, so neither is an ok.
    if (ev.kind === 'crash') out.crash = 1
    else if (ev.kind === 'anr') out.anr = 1
    else {
      out.rest.push({ what: whatOf(ev), idx, at: ev.at })
      if (ev.kind !== 'custom') out.ok++
    }
    if (ev.kind === 'install') out.install = 1
    if (ev.kind === 'screen') { out.screens++; out.screenMs += 1000 * Number(ev.interactionDuration) }
  })
  return out
}

const phonesAt = (scenario, startMs) =>
  Array.from({ length: MOBILE_SESSIONS }, (_, i) => mobileVisit(mobileWord(scenario, i), startMs))

let quiet = null
let hot = null
export const quietPhones = () => (quiet ??= phonesAt(MOBILE_SCENARIO.calm, QUIET_AT))
export const hotPhones = () => (hot ??= phonesAt(MOBILE_SCENARIO.outage, HOT_AT))

let rates = null
/**
 * What ties the population to the volume histogram: the healthy records one
 * session leaves, and with them the sessions a minute the reference hour holds.
 */
export function mobileRates() {
  if (rates) return rates
  const phones = quietPhones()
  const okPerSession = sum(phones, p => p.ok) / phones.length
  const okPerMin = sum(mobileVolumeForWindow(REFERENCE_WINDOW), v => v.ok) / REFERENCE_WINDOW.pastMinutes
  const perMin = okPerMin / okPerSession
  rates = {
    okPerSession,
    crash: perMin * sum(phones, p => p.crash) / phones.length,
    anr: perMin * sum(phones, p => p.anr) / phones.length,
  }
  return rates
}

/* ---- crashes and freezes ---- */

const FATAL = {
  crash: { scenario: MOBILE_SCENARIO.crash, idOf: s => s.crash.location },
  anr: { scenario: MOBILE_SCENARIO.anr, idOf: s => s.anr.description },
}

const WAVE = { baseline: 1, diurnal: true }

/** Every session that can end in a crash or a freeze, as { word, phone }. */
export const mobileFatalPhones = () => Object.values(FATAL).flatMap(({ scenario }) =>
  Array.from({ length: MOBILE_SESSIONS }, (_, i) => {
    const word = mobileWord(scenario, i)
    return { word, phone: phoneOf(mobileIdentity(word, QUIET_AT)) }
  }))

// Where in its session a crash or a freeze falls. The generator promises this
// does not depend on when the session is placed, so one build answers for good.
const SHAPES = new Map()
function shapeOf(kind, word) {
  const key = `${kind}|${word}`
  let shape = SHAPES.get(key)
  if (!shape) {
    const s = buildMobileSession(word, QUIET_AT)
    const idx = s.events.findIndex(ev => ev.kind === kind)
    const ev = s.events[idx]
    shape = { idx, at: ev.at, memoryMb: ev.memoryMb ?? null, phone: phoneOf(s), of: FATAL[kind].idOf(s) }
    SHAPES.set(key, shape)
  }
  return shape
}

/** The id its row has in Mobile Traces (mobileTracesExplorer's recordOf). */
const recordId = (offset, word, idx) => `mob_${offset.toString(36)}_${word.toString(36)}_${idx}`

const EVENTS = new WeakMap()

/**
 * The crashes (`kind` 'crash') or freezes ('anr') of a window, newest first:
 * [{ id, tMs, word, idx, startMs, of, phone, memoryMb }], where `of` is the
 * crash's location or the freeze's description.
 *
 * They are laid out by how long ago they happened, a minute at a time, so the
 * same ones appear in every range that covers them, and a reload a minute later
 * still knows an open sample by its id. One older than the day its crash was
 * first reported never happened.
 */
export function mobileFatalEvents(win, kind) {
  let byKind = EVENTS.get(win)
  if (!byKind) EVENTS.set(win, (byKind = {}))
  if (byKind[kind]) return byKind[kind]

  const rate = mobileRates()[kind]
  const lo = win.start * 1000
  const hi = Math.min(win.end, win.nowSec) * 1000
  const out = []
  const from = Math.max(0, Math.floor((BASE_MS - hi) / MIN_MS) - 1)
  const to = Math.ceil((BASE_MS - lo) / MIN_MS)
  for (let k = from; k < to; k++) {
    const wave = sampleAt(WAVE, minuteInstant(Math.floor((BASE_MS - (k + 1) * MIN_MS) / 1000)))
    const count = Math.min(MOBILE_FATALS_PER_MIN, Math.floor(rate * wave + mobileFatalChance(kind, k)))
    for (let j = 0; j < count; j++) {
      const { ageMs: age, word } = mobileFatalAt(kind, k, j)
      const tMs = BASE_MS - age
      if (tMs < lo || tMs >= hi) continue
      const shape = shapeOf(kind, word)
      if (kind === 'crash' && tMs < mobileFirstSeen(shape.of)) continue
      out.push({ id: recordId(age + shape.at, word, shape.idx), tMs, word, idx: shape.idx, startMs: tMs - shape.at, of: shape.of, phone: shape.phone, memoryMb: shape.memoryMb })
    }
  }
  byKind[kind] = out.sort((a, b) => b.tMs - a.tMs)
  return byKind[kind]
}

/** Every crash location, or every freeze's description, the app has. */
export const mobileFatalIds = kind => (kind === 'crash' ? MOBILE_CRASHES.map(c => c.location) : MOBILE_ANRS.map(a => a.description))

// How many events before its crash the agent sends along with it.
const TRAIL_EVENTS = 8
const RECORD_ID = /^mob_([0-9a-z]+)_([0-9a-z]+)_(\d+)$/

/**
 * One crash or freeze, whole, from the id of its row: the session it ended,
 * rebuilt, with its place in it. Null for an id that is not one.
 *
 *   { kind, row, session, tMs, phone, trail }
 *
 * `trail` is it and the events before it, oldest first, each `{ ev, row }`:
 * the event, and the record it has in Mobile Traces.
 */
export function mobileFatalSample(id) {
  const m = RECORD_ID.exec(String(id ?? ''))
  if (!m) return null
  const [offset, word] = [parseInt(m[1], 36), parseInt(m[2], 36)]
  if (!Number.isSafeInteger(offset) || word > 0xffff) return null
  const session = buildMobileSession(word, BASE_MS - offset)
  const idx = Number(m[3])
  const ev = session.events[idx]
  if (ev?.kind !== 'crash' && ev?.kind !== 'anr') return null
  const from = Math.max(0, idx - TRAIL_EVENTS)
  const trail = session.events.slice(from, idx + 1).map((e, i) => ({ ev: e, row: mobileRecordAt(session, from + i) }))
  return { kind: ev.kind, row: trail[trail.length - 1].row, session, tMs: session.startMs + ev.at, phone: phoneOf(session), trail }
}

/* ---- the plain list of Mobile Traces ---- */

/**
 * Mobile Traces' rows, each as the event the counts know it by:
 * { row, word, idx, at, tMs, phone, kind, key, code, failed, what }, where
 * `what` is `mobileVisit`'s for anything but a request.
 */
export function mobileEventsOf(rows) {
  const visits = new Map()
  return rows.map((row) => {
    const [, offset, word, idx] = RECORD_ID.exec(row.id)
    const id = `${offset}_${word}`
    if (!visits.has(id)) visits.set(id, buildMobileSession(parseInt(word, 36), BASE_MS - parseInt(offset, 36)))
    const s = visits.get(id)
    const ev = s.events[Number(idx)]
    return {
      row, word: s.word, idx: Number(idx), at: ev.at, tMs: s.startMs + ev.at, phone: phoneOf(s),
      kind: ev.kind, key: ev.key, code: ev.code, failed: Boolean(ev.failed), what: whatOf(ev),
    }
  })
}

const PLAIN = new WeakMap()

/** The records Mobile Traces lists with no query, newest first, as those events. */
export function mobilePlainEvents(win) {
  if (!PLAIN.has(win)) PLAIN.set(win, mobileEventsOf(mobileRowsForWindow(win)))
  return PLAIN.get(win)
}

/** The row event `idx` of a session has when that event is recorded at `tMs`. */
export const mobileRowAt = ({ word, idx, at }, tMs) => mobileRecordAt(buildMobileSession(word, tMs - at), idx)
