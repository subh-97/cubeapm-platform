/**
 * The Mobile page's figures: the Cubedemo Shop app as the phones it runs on see
 * it (docs/mobile/DESIGN.md 5).
 *
 * Four decisions carry them:
 *
 *   1. ONE POPULATION. The Mobile Traces generator has exactly 4,096 sessions
 *      it can tell apart. They are built twice, quiet and inside the outage
 *      (mobileSamples.js), and every figure on every tab is a share of the two,
 *      mixed by how much of the outage a bucket holds. So a filter is a subset
 *      of the same sessions, whatever it filters by, and a failing payment has
 *      its real consequence: the checkout stops, and fewer orders are sent.
 *
 *   2. THE VOLUME IS MOBILE TRACES' OWN. `mobileVolumeForWindow`, the histogram
 *      over there, sets how many sessions, refusals and failures a bucket
 *      holds. Failed requests + crashes + ANRs is its `warn` + `fail`, exactly,
 *      in every bucket.
 *
 *   3. WHOLE THINGS ARE DEALT OUT, NEVER ROUNDED APART. A bucket's sessions are
 *      dealt to the kinds of phone, its failures to the calls that can fail,
 *      each as whole numbers that add up to the bucket (`deal`). Every card,
 *      row, path, phone and release counts the same ones, so a column adds up
 *      to its card, and a filter plus its opposite is everything.
 *
 *   4. CRASHES AND FREEZES ARE EVENTS, each a session that can be opened
 *      (mobileSamples.js), not a rate.
 *
 * And because they are whole things, Mobile Traces can be handed them: the
 * events counted here, its own list's records among them, are the one set every
 * query there is a filter over (`mobileExactFor`), so a link lists what its
 * figure said and a narrower query never finds more.
 *
 * Nothing is computed at import; the population is built on the first call.
 */

import {
  MOBILE_CRASHES, MOBILE_INSTALL_SPAN, MOBILE_SERVICE, MOBILE_TARGETS, buildMobileSession, mobileFieldsAt, mobileIdentity,
  mobileRecordAt, mobileRecordsForId, mobileVolumeForWindow,
} from '@/data/mobileTracesExplorer'
import {
  MOBILE_SESSIONS, hotPhones, mobileEventsOf, mobileFatalEvents, mobileFatalIds, mobileFatalPhones, mobileFirstSeen,
  mobilePlainEvents, mobileRates, mobileRowAt, mobileVisit, quietPhones,
} from '@/data/mobileSamples'
import { endpointFiguresForWindow } from '@/data/endpoints'
import { previousWindow } from '@/data/errors'
import { noiseAt } from '@/data/timeWindow'
import { applyChipsToLog } from '@/components/QueryBuilder'
import { getMobileFieldValue, mobileBandOf } from '@/utils/mobileTraceFields'
import { flattenLeaves, isGroup } from '@/utils/queryTree'
import { statusForAnrRate, statusForCrashRate, statusForMobileHttpErrors, worstStatus } from '@/utils/status'

export const MOBILE_APPS = [{ id: MOBILE_SERVICE, name: MOBILE_SERVICE }]

/** Phones the app is installed on. A filter's share of them is its share of the sessions. */
const MOBILE_FLEET = 180_000

const SEED = { refused: 23030, failed: 23031, install: 23040, screen: 23041, length: 23042, response: 23043, phones: 23044, spread: 23047, row: 1 << 20, hot: 1 << 21 }
const JITTER = 0.08

/** The app's own API, the only host any of its calls has a backend service behind. */
const OWN_API = 'api.cubedemo.com'

/**
 * The calls the demo's own services answer, mapped by hand as browser.js maps
 * its Ajax calls: 'METHOD path' → the service and the endpoint as its page
 * names it (data/endpoints.js). The app's other paths have no service here.
 */
export const MOBILE_BACKENDS = new Map([
  ['POST /v1/payments', { service: 'payment-service', endpoint: 'POST /v1/payments' }],
  ['POST /v1/orders', { service: 'order-service', endpoint: 'POST /v1/order' }],
  ['GET /v1/shipments', { service: 'shipment-service', endpoint: 'GET /v1/shipment' }],
  ['GET /v1/search', { service: 'search-service', endpoint: 'GET /v1/search' }],
])

// Every call the app makes: `endpoint` is who it asks, method and host, and
// `path` what it asks for.
const CALLS = Object.entries(MOBILE_TARGETS).map(([key, t]) => ({
  key,
  endpoint: `${t.method} ${t.domain}`,
  method: t.method,
  domain: t.domain,
  path: t.path,
  category: t.category,
  backend: t.domain === OWN_API ? MOBILE_BACKENDS.get(`${t.method} ${t.path}`) ?? null : null,
}))
const CALL_INDEX = new Map(CALLS.map((c, i) => [c.key, i]))

/** What each table of phones groups by, and what one of its rows is called. */
const DIMS = {
  device: p => `${p.maker} ${p.device_model}`,
  os: p => `${p.os_name} ${p.os_version}`,
  release: p => p.release,
}

/* ---- small helpers ---- */

const total = list => list.reduce((a, x) => a + x, 0)
const share = (part, whole) => (whole > 0 ? (part / whole) * 100 : null)
const sameNum = (a, b) => a.localeCompare(b, 'en', { numeric: true })

/**
 * `count` whole things dealt out by weight: whole numbers that add up to it.
 * `phase` (0 to 1) says where the dealing starts, so that over many buckets no
 * weight is favoured for standing first.
 */
function deal(count, weights, phase) {
  const sum = total(weights)
  if (!(sum > 0) || !(count > 0)) return weights.map(() => 0)
  let run = 0
  let dealt = Math.floor(phase)
  return weights.map(w => {
    run += w
    const upTo = Math.floor(count * Math.min(1, run / sum) + phase + 1e-9)
    const mine = upTo - dealt
    dealt = upTo
    return mine
  })
}

const MEMO = new WeakMap()
function memo(win, key, build) {
  let m = MEMO.get(win)
  if (!m) MEMO.set(win, (m = new Map()))
  if (!m.has(key)) m.set(key, build())
  return m.get(key)
}

const prevOf = win => memo(win, 'prev', () => previousWindow(win))
const nothingMeasured = win => !(win.pastMinutes > 0)

// A chart's points. null, not 0, for what has not happened or was not measured.
const points = (win, valueAt) => win.buckets.map((b, i) => ({
  m: b.m, t: b.t, label: b.label, exactTime: b.exactTime, value: b.future ? null : valueAt(i),
}))

/* ---- the population, sorted into kinds of phone ---- */

const mixSums = () => ({ lengthMs: 0, screens: 0, screenMs: 0 })

let base = null
/** What every record of a visit says of its phone: all it carries but the visit's own ids. */
const phoneTags = (word) => {
  const { session_id: _s, device_id: _d, ...tags } = mobileIdentity(word, 0).common
  return tags
}
const kindKey = p => [p.device_model, p.os_version, p.release, p.countryCode, p.connectionType].join('|')

/**
 * What no window changes: the kinds of phone (one per device, OS, release,
 * country and connection that occurs, a few hundred), what a session on each
 * does, and every call that failed. Kinds stand sorted by device, OS and
 * release, and a dealt bucket leans least across neighbours. A few dozen are
 * the phone of a crash or a freeze and of no other session: they have no share
 * of the traffic, and are there for the one launch such a crash ends.
 */
function population() {
  if (base) return base
  const phones = [quietPhones(), hotPhones()]
  const kinds = [...new Map([...mobileFatalPhones(), ...phones[0]].map(s => [kindKey(s.phone), s])).entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, { word, phone }]) => ({ id, word, phone, tags: phoneTags(word), n: 0, installs: 0, mix: [mixSums(), mixSums()], lengths: [], sessions: [[], []] }))
  const at = new Map(kinds.map((k, i) => [k.id, i]))
  const C = kinds.length
  const ok = [0, 1].map(() => ({ n: new Float64Array(CALLS.length * C), ms: new Float64Array(CALLS.length * C) }))
  const refused = []
  const failed = []
  const order = new Map()
  const rest = new Map()
  const answers = []

  phones.forEach((list, hot) => list.forEach(s => {
    const c = at.get(kindKey(s.phone))
    const kind = kinds[c]
    kind.sessions[hot].push(s)
    const mix = kind.mix[hot]
    mix.lengthMs += s.lengthMs
    mix.screens += s.screens
    mix.screenMs += s.screenMs
    if (!hot) { kind.n++; kind.installs += s.install; kind.lengths.push(s.lengthMs) }
    for (const { what, idx, at: when } of s.rest) {
      if (!rest.has(what)) rest.set(what, { what, seen: { word: s.word, idx, at: when }, n: [new Float64Array(C), new Float64Array(C)] })
      rest.get(what).n[hot][c]++
    }
    for (const { key, code, net, ms, failed: bad, idx, at: when } of s.calls) {
      const k = CALL_INDEX.get(key)
      if (!bad) {
        answers[k] ??= { word: s.word, idx, at: when }
        ok[hot].n[k * C + c]++
        ok[hot].ms[k * C + c] += ms
        continue
      }
      const id = `${key}|${code}|${net}`
      if (!order.has(id)) order.set(id, order.size)
      ;(code[0] === '4' ? refused : failed).push({ c, k, code, net, ms, hot, rank: order.get(id), word: s.word, idx, at: when })
    }
  }))

  // What one of those few dozen is seen doing is the session that crashed.
  for (const k of kinds) if (!k.n) k.sessions[0].push(mobileVisit(k.word))

  // A failure waits as long as its kind does on average. A timeout is up to a
  // minute, so ten of them drawn one by one would reorder the slow endpoints.
  const waits = new Map()
  for (const f of [...refused, ...failed]) {
    const w = waits.get(f.rank) ?? { n: 0, ms: 0 }
    waits.set(f.rank, { n: w.n + 1, ms: w.ms + f.ms })
  }
  for (const f of [...refused, ...failed]) f.ms = waits.get(f.rank).ms / waits.get(f.rank).n

  // One list, refusals first: a failure is then one number wherever it is counted.
  const byRank = (a, b) => a.rank - b.rank || a.c - b.c
  base = { kinds, C, at, ok, answers, rest: [...rest.values()], refused: refused.sort(byRank), failed: failed.sort(byRank) }
  base.failures = [...base.refused, ...base.failed]
  return base
}

/* ---- scopes ---- */

const OPS = {
  '=': (v, values) => v === values[0],
  '!=': (v, values) => v !== values[0],
  in: (v, values) => values.includes(v),
  '!in': (v, values) => !values.includes(v),
}

const SCOPES = new Map()

function scopeOf(key, any, test) {
  let scope = SCOPES.get(key)
  if (scope) return scope
  scope = { key, any, test, read: null }
  SCOPES.set(key, scope)
  return scope
}

/**
 * The phones a release and a set of filters leave: one object per question, so
 * the figures it has been asked for are found again. `any` says it is narrower
 * than everyone.
 */
export function mobileScope({ sv = '', filters = [] } = {}) {
  const usable = filters.filter(f => OPS[f.operator] && f.values?.length)
  return scopeOf(JSON.stringify([sv, usable.map(f => [f.field, f.operator, f.values])]), Boolean(sv || usable.length),
    p => (!sv || p.release === sv) && usable.every(f => OPS[f.operator](p[f.field], f.values)))
}

const EVERYONE = mobileScope()

/** A scope's phones of one device, OS or release. */
const narrow = (scope, dim, value) =>
  scopeOf(`${scope.key}|${dim}=${value}`, true, p => scope.test(p) && DIMS[dim](p) === value)

// The devices kinds of phone stand for, by their share of the sessions. Phones
// no ordinary session was on are still one in as many as there are.
const fleetFor = kinds => (kinds.length ? MOBILE_FLEET * Math.max(1, total(kinds.map(k => k.n))) / MOBILE_SESSIONS : 0)

// What the population says about a scope, once: which kinds are in it, how many
// of them run Android, and what a session of theirs is like.
function read(scope) {
  if (scope.read) return scope.read
  const { kinds, C, ok } = population()
  const inside = Uint8Array.from(kinds, k => (scope.test(k.phone) ? 1 : 0))
  const android = Uint8Array.from(kinds, (k, i) => (inside[i] && k.phone.os_name === 'Android' ? 1 : 0))
  const mine = kinds.filter((_, i) => inside[i])
  const sessions = total(mine.map(k => k.n))
  const mix = [0, 1].map(hot => ({
    sessions,
    lengthMs: total(mine.map(k => k.mix[hot].lengthMs)),
    screens: total(mine.map(k => k.mix[hot].screens)),
    screenMs: total(mine.map(k => k.mix[hot].screenMs)),
  }))
  const calls = CALLS.map((_, k) => [0, 1].map(hot => {
    let n = 0, ms = 0
    for (let c = 0; c < C; c++) if (inside[c]) { n += ok[hot].n[k * C + c]; ms += ok[hot].ms[k * C + c] }
    return { n, ms }
  }))
  const lengths = mine.flatMap(k => k.lengths).sort((a, b) => a - b)
  scope.read = {
    inside, android, sessions, mix, calls,
    medianMs: lengths.length ? lengths[Math.floor(lengths.length / 2)] : null,
    fleet: fleetFor(mine),
    androidFleet: fleetFor(kinds.filter((_, i) => android[i])),
  }
  return scope.read
}

/* ---- a window's whole numbers ---- */

/**
 * Everything the window holds, dealt out once for everyone: sessions and
 * installs per kind of phone and bucket, answered calls per call and kind, and
 * how often each failure happened in each bucket. A scope only ever adds up its
 * part of these.
 */
function dealt(win) {
  return memo(win, 'dealt', () => {
    const { kinds, C, at, ok, refused, failed, failures } = population()
    const volume = mobileVolumeForWindow(win)
    const { okPerSession } = mobileRates()
    const B = win.buckets.length
    const crashes = mobileFatalEvents(win, 'crash')
    const anrs = mobileFatalEvents(win, 'anr')
    const bucketOf = tMs => {
      let i = Math.min(B - 1, Math.floor((tMs / 1000 - win.start) / win.step))
      while (i > 0 && win.buckets[i].t * 1000 > tMs) i--
      return i
    }
    // Every crash and freeze is the end of a session of its own.
    const sessions = new Uint32Array(C * B)
    const fatals = new Array(B).fill(0)
    const heldBy = new Array(C).fill(0)
    for (const e of [...crashes, ...anrs]) {
      const [c, i] = [at.get(kindKey(e.phone)), bucketOf(e.tMs)]
      sessions[c * B + i]++
      fatals[i]++
      heldBy[c]++
    }

    // How many sessions' worth of traffic a bucket holds, quiet and hot.
    const load = win.buckets.map((b, i) => {
      const all = b.future ? 0 : volume[i].ok / okPerSession
      return [all * (1 - b.w), all * b.w]
    })

    // The rest of the sessions go to the kinds over the whole range first, each
    // up to its share, so an hour's split between phones is the population's to
    // the session, and then each kind's to the buckets by the room left in
    // them. Dealing out all of what is left fills every bucket exactly.
    const room = load.map(([quiet, hot], i) => Math.max(0, Math.round(quiet + hot) - fatals[i]))
    const whole = total(room) + total(fatals)
    const owed = kinds.map((k, c) => Math.max(0, whole * k.n / MOBILE_SESSIONS - heldBy[c]))
    deal(total(room), owed, 0.5).forEach((n, c) => {
      deal(n, room, noiseAt(SEED.phones, c)).forEach((m, i) => { sessions[c * B + i] += m; room[i] -= m })
    })

    const installs = new Uint32Array(C * B)
    const installWeights = kinds.map(k => k.installs)
    const installShare = total(installWeights) / MOBILE_SESSIONS
    const counts = new Uint32Array(failures.length * B)
    const okWeights = CALLS.map((_, k) => kinds.map((__, c) => [0, 1].map(hot => ok[hot].n[k * C + c])))

    win.buckets.forEach((b, i) => {
      if (b.future) return
      const all = load[i][0] + load[i][1]
      deal(Math.floor(all * installShare + noiseAt(SEED.install, b.t)), installWeights, noiseAt(SEED.install + 1000, b.t))
        .forEach((n, c) => { installs[c * B + i] = n })
      const weigh = f => (f.hot ? b.w : 1 - b.w)
      deal(volume[i].warn, refused.map(weigh), noiseAt(SEED.refused, b.t))
        .forEach((n, a) => { counts[a * B + i] = n })
      deal(Math.max(0, volume[i].fail - fatals[i]), failed.map(weigh), noiseAt(SEED.failed, b.t))
        .forEach((n, a) => { counts[(refused.length + a) * B + i] = n })
    })

    const [quiet, hot] = [0, 1].map(h => total(load.map(l => l[h])))
    const weights = okWeights.flatMap(row => row.map(([q, h]) => (quiet * q + hot * h) / MOBILE_SESSIONS))
    const answered = Uint32Array.from(deal(Math.round(total(weights)), weights, 0.5))
    const seated = seatPlain(win, { bucketOf, sessions, answered, counts, fatals: [...crashes, ...anrs] })
    return { B, load, sessions, installs, answered, crashes, anrs, bucketOf, ...seated }
  })
}

// How alike two kinds of phone are. The first four are the rows of Devices, OS
// and Release Versions: with all of them the same, no table can tell.
const ALIKE = [['os_name', 32], ['release', 16], ['os_version', 8], ['device_model', 4], ['countryCode', 2], ['connectionType', 1]]
const SAME_ROWS = 60
const SAME_KIND = 63
const alike = (a, b) => ALIKE.reduce((n, [key, weight]) => n + (a[key] === b[key] ? weight : 0), 0)

/** The one of `0` to `n - 1` with some to spare that scores highest, or -1. */
function best(n, spare, score) {
  let [found, top] = [-1, -1]
  for (let x = 0; x < n; x++) {
    if (spare(x) <= 0) continue
    const v = score(x)
    if (v > top) [found, top] = [x, v]
  }
  return found
}
const nearest = (B, i, spare) => best(B, spare, j => B - Math.abs(j - i))

/**
 * Mobile Traces' own list is a couple of dozen whole visits, and a query over
 * there has to find their records among the ones counted here. So each of them
 * IS one of those counted: it takes the place of a dealt one of its kind (the
 * same call with the same answer, or a launch), on its kind of phone where one
 * was dealt there. Where none was, the kind of phone most like it lends its own,
 * and the two differ in where they are or on what network; for a rare failure,
 * in the phone too, and then the two phones trade another failure back.
 *
 * Its crashes and freezes need no place, being this window's own already. Nor
 * do the screens and taps, which no figure here counts.
 *
 * → { failures, counts }: every kind of failure with how often it happened in
 * each bucket, the list's own at the end, each `i` the bucket it was counted in.
 */
function seatPlain(win, { bucketOf, sessions, answered, counts, fatals }) {
  const { kinds, C, at, failures } = population()
  const B = win.buckets.length
  const like = c => m => alike(kinds[c].phone, kinds[m].phone)
  const plain = mobilePlainEvents(win).map(e => ({ ...e, c: at.get(kindKey(e.phone)), k: CALL_INDEX.get(e.key) }))

  const calls = new Uint32Array(answered.length)
  const opened = new Uint32Array(C)
  for (const e of plain) {
    if (e.kind === 'request' && !e.failed) calls[e.k * C + e.c]++
    if (e.kind === 'session') opened[e.c]++
  }
  calls.forEach((wanted, x) => {
    const [row, c] = [x - (x % C), x % C]
    while (answered[x] < wanted) {
      const from = best(C, m => answered[row + m] - calls[row + m], like(c))
      if (from >= 0) answered[row + from]--
      answered[x]++
    }
  })

  const ended = new Uint32Array(C * B)
  for (const e of fatals) ended[at.get(kindKey(e.phone)) * B + bucketOf(e.tMs)]++
  const launches = c => total(sessions.subarray(c * B, (c + 1) * B))
  opened.forEach((wanted, c) => {
    for (let short = wanted - launches(c); short > 0; short--) {
      const from = best(C, m => launches(m) - Math.max(opened[m], total(ended.subarray(m * B, (m + 1) * B))), like(c))
      if (from < 0) return
      const i = best(B, j => sessions[from * B + j] - ended[from * B + j], () => 0)
      sessions[from * B + i]--
      sessions[c * B + i]++
    }
  })

  // The failures, those with a place on their own kind of phone first.
  const left = failures.map((_, a) => total(counts.subarray(a * B, (a + 1) * B)))
  const move = (a, i, n) => { counts[a * B + i] += n; left[a] += n }
  const sameAnswer = (e, f) => f.k === e.k && f.code === e.code
  const sameBand = (e, f) => (f.code[0] === '4') === (e.code[0] === '4')
  const rows = kinds.map(({ phone }) => ALIKE.filter(([, w]) => SAME_ROWS & w).map(([key]) => phone[key]).join('|'))
  const inRows = new Map(rows.map(row => [row, []]))
  failures.forEach((f, x) => inRows.get(rows[f.c]).push(x))
  // What a phone in the rows of `c` can give the phone of failure `a` for it:
  // one the other has as well, answered or not alike and the nearest as slow.
  const tradeFor = (a, c) => {
    const f = failures[a]
    const theirs = new Map(inRows.get(rows[f.c]).map(x => [failures[x].rank, x]))
    const ours = inRows.get(rows[c]).filter(x => (failures[x].code === '0') === (f.code === '0') && theirs.has(failures[x].rank))
    const gap = x => Math.abs(failures[x].ms - f.ms)
    const x = ours[best(ours.length, y => left[ours[y]], y => 1 / (1 + gap(ours[y])))]
    return x == null ? null : { from: x, to: theirs.get(failures[x].rank), gap: gap(x) }
  }
  const waiting = new Set(plain.filter(e => e.failed))
  const own = []
  for (const [least, could] of [[SAME_KIND, sameAnswer], [SAME_ROWS, sameAnswer], [0, sameAnswer], [0, sameBand]]) {
    for (const e of waiting) {
      const score = x => like(e.c)(failures[x].c)
      const trades = failures.map((f, x) => (!least && left[x] && sameAnswer(e, f) ? tradeFor(x, e.c) : null))
      const a = best(failures.length, x => (could(e, failures[x]) && score(x) >= least ? left[x] : 0),
        x => (trades[x] ? 100 + 1 / (1 + trades[x].gap) : score(x)))
      if (a < 0) continue
      const f = failures[a]
      const i = nearest(B, bucketOf(e.tMs), j => counts[a * B + j])
      move(a, i, -1)
      waiting.delete(e)
      own.push({ ...f, k: e.k, code: e.code, net: sameAnswer(e, f) ? f.net : '', c: e.c, i, tMs: e.tMs })
      if (!trades[a]) continue
      const { from, to } = trades[a]
      const j = nearest(B, i, n => counts[from * B + n])
      if (j < 0) continue
      move(to, j, 1)
      move(from, j, -1)
    }
  }
  const all = new Uint32Array((failures.length + own.length) * B)
  all.set(counts)
  own.forEach((f, n) => { all[(failures.length + n) * B + f.i] = 1 })
  return { failures: [...failures, ...own], counts: all }
}

const jitterAt = (seed, b) => 1 + (noiseAt(seed, b.t) - 0.5) * JITTER

/**
 * Per call, bucket by bucket: how many were answered and how long those took
 * together, and the same of the ones that failed. `none` is the failures that
 * never got an answer.
 */
function callsOf(win, scope) {
  return memo(win, `calls|${scope.key}`, () => {
    const { C } = population()
    const { inside, calls } = read(scope)
    const { B, load, failures, counts, answered } = dealt(win)
    const out = CALLS.map((_, k) => {
      let n = 0
      for (let c = 0; c < C; c++) if (inside[c]) n += answered[k * C + c]
      const [q, h] = calls[k]
      const weights = load.map(([quiet, hot]) => quiet * q.n + hot * h.n)
      const ok = deal(n, weights, 0.5)
      const okMs = ok.map((m, i) => (m ? m * ((load[i][0] * q.ms + load[i][1] * h.ms) / weights[i]) * jitterAt(SEED.response, win.buckets[i]) : 0))
      return { ok, okMs, err: new Array(B).fill(0), errMs: new Array(B).fill(0), none: new Array(B).fill(0) }
    })
    failures.forEach((f, a) => {
      if (!inside[f.c]) return
      const call = out[f.k]
      for (let i = 0; i < B; i++) {
        const n = counts[a * B + i]
        if (!n) continue
        call.err[i] += n
        call.errMs[i] += n * f.ms
        if (f.code === '0') call.none[i] += n
      }
    })
    return out
  })
}

const addUp = (lists, B) => {
  const out = new Array(B).fill(0)
  for (const list of lists) for (let i = 0; i < B; i++) out[i] += list[i]
  return out
}

// The requests of the calls `ks`, as totals and as lines.
function requestFigures(win, scope, ks) {
  const { B } = dealt(win)
  const all = callsOf(win, scope)
  const of = field => addUp(ks.map(k => all[k][field]), B)
  const [ok, okMs, err, errMs, none] = ['ok', 'okMs', 'err', 'errMs', 'none'].map(of)
  const requests = ok.map((n, i) => n + err[i])
  const [nRequests, nErr, nNone] = [total(requests), total(err), total(none)]
  return {
    requests: nRequests,
    failed: nErr,
    httpErrPct: share(nErr, nRequests),
    responseMs: nRequests ? (total(okMs) + total(errMs)) / nRequests : null,
    noAnswer: nNone,
    noAnswerPct: share(nNone, nErr),
    series: {
      requests: points(win, i => requests[i]),
      failed: points(win, i => err[i]),
      httpErrPct: points(win, i => share(err[i], requests[i])),
      responseMs: points(win, i => (requests[i] ? (okMs[i] + errMs[i]) / requests[i] : null)),
      noAnswer: points(win, i => none[i]),
    },
  }
}

/**
 * Different phones seen in `n` sessions of a fleet of `fleet`, each session on
 * any of them: it falls short of the sessions as the same phones come back.
 */
const phonesIn = (n, fleet) => (fleet > 0 ? fleet * (1 - Math.exp(-n / fleet)) : 0)

const running = list => { let sum = 0; return list.map(n => (sum += n)) }

const EVERY_CALL = CALLS.map((_, k) => k)

// Every figure of a scope, without the period before it. The app's and a
// table row's are the same function, so a row cannot disagree with its card.
function figures(win, scope, ks = EVERY_CALL) {
  const { inside, android, mix, medianMs, fleet, androidFleet } = read(scope)
  const d = dealt(win)
  const { B, load } = d
  const perBucket = (grid, mask) => {
    const out = new Array(B).fill(0)
    for (let c = 0; c < mask.length; c++) if (mask[c]) for (let i = 0; i < B; i++) out[i] += grid[c * B + i]
    return out
  }
  const launches = perBucket(d.sessions, inside)
  const onAndroid = perBucket(d.sessions, android)
  const installs = perBucket(d.installs, inside)
  const inBuckets = events => {
    const out = new Array(B).fill(0)
    for (const e of events) out[d.bucketOf(e.tMs)]++
    return out
  }
  const crashed = d.crashes.filter(e => scope.test(e.phone))
  const crashes = inBuckets(crashed)
  const anrs = inBuckets(d.anrs.filter(e => scope.test(e.phone)))
  const [nLaunches, nAndroid, nCrashes, nAnrs] = [launches, onAndroid, crashes, anrs].map(total)
  const hasAndroid = androidFleet > 0

  // A mean per bucket, quiet and outage mixed, and the range's as the
  // session-weighted mean of its own line.
  const meanLine = (top, under, seed) => win.buckets.map((b, i) => {
    const n = load[i][0] * mix[0][under] + load[i][1] * mix[1][under]
    return n > 0 ? ((load[i][0] * mix[0][top] + load[i][1] * mix[1][top]) / n) * jitterAt(seed, b) : null
  })
  const lengthLine = meanLine('lengthMs', 'sessions', SEED.length)
  const screenLine = meanLine('screenMs', 'screens', SEED.screen)
  const overSessions = line => (nLaunches ? total(line.map((v, i) => (v ?? 0) * launches[i])) / nLaunches : null)

  const seen = running(launches)
  const lost = running(crashes)
  // Out of whole devices, as the counts beside it are written.
  const wholePhones = n => Math.round(phonesIn(n, fleet))
  const crashFreeAt = i => (wholePhones(seen[i]) ? 100 * (1 - wholePhones(lost[i]) / wholePhones(seen[i])) : null)
  const memory = crashed.filter(e => e.memoryMb != null)
  const req = requestFigures(win, scope, ks)
  const meanMemory = i => {
    const here = memory.filter(e => d.bucketOf(e.tMs) === i)
    return here.length ? total(here.map(e => e.memoryMb)) / here.length : null
  }
  const memoryLine = win.buckets.map((_, i) => meanMemory(i))

  return {
    ...req,
    launches: nLaunches,
    installs: total(installs),
    sessionMs: overSessions(lengthLine),
    sessionMedianMs: medianMs,
    interactionMs: overSessions(screenLine),
    crashes: nCrashes,
    crashRate: share(nCrashes, nLaunches),
    crashFree: crashFreeAt(B - 1) ?? null,
    devices: wholePhones(nLaunches),
    crashedDevices: wholePhones(nCrashes),
    memoryMb: memory.length ? total(memory.map(e => e.memoryMb)) / memory.length : null,
    anrs: nAnrs,
    anrRate: hasAndroid ? share(nAnrs, nAndroid) : null,
    anrUserRate: hasAndroid ? share(phonesIn(nAnrs, androidFleet), phonesIn(nAndroid, androidFleet)) : null,
    hasAndroid,
    series: {
      ...req.series,
      launches: points(win, i => launches[i]),
      installs: points(win, i => installs[i]),
      sessionMs: points(win, i => lengthLine[i]),
      interactionMs: points(win, i => screenLine[i]),
      crashes: points(win, i => crashes[i]),
      crashRate: points(win, i => share(crashes[i], launches[i])),
      crashFree: points(win, crashFreeAt),
      memoryMb: points(win, i => memoryLine[i]),
      anrs: points(win, i => anrs[i]),
      anrRate: points(win, i => (hasAndroid ? share(anrs[i], onAndroid[i]) : null)),
      anrUserRate: points(win, i => (hasAndroid
        ? share(phonesIn(anrs[i], androidFleet), phonesIn(onAndroid[i], androidFleet)) : null)),
      devices: points(win, i => wholePhones(launches[i])),
      crashedDevices: points(win, i => wholePhones(crashes[i])),
    },
  }
}

/* ---- the whole app, or one picked row of it ---- */

const callsAt = ({ endpoint, path }) => EVERY_CALL.filter(k =>
  (!endpoint || CALLS[k].endpoint === endpoint) && (!path || CALLS[k].path === path))

/**
 * Every figure a card shows, with the period before (`prev`) and the lines
 * (`series`, one per figure). `at` narrows it to a picked row:
 * `{ endpoint, path }` to one address's requests, `{ dim, value }` to one
 * device, OS or release.
 *
 * null when nothing of the range has happened yet, `{ empty: 'filters' }` when
 * nothing came from phones like that, and `{ empty: 'call' }` for an address the
 * app never calls. In a few minutes a phone's requests can arrive without its
 * launch, which was before them: that is figures with no launches, not nothing.
 */
export function mobileSummaryForWindow(win, scope = EVERYONE, at = null) {
  if (nothingMeasured(win)) return null
  const on = at?.dim ? narrow(scope, at.dim, at.value) : scope
  const ks = at?.endpoint ? callsAt(at) : EVERY_CALL
  if (!ks.length) return { empty: 'call' }
  return memo(win, `summary|${on.key}|${ks === EVERY_CALL ? '' : ks}`, () => {
    const cur = figures(win, on, ks)
    if (!cur.launches && !figures(win, on).requests) return { empty: 'filters' }
    // The lines of the hour before are nobody's; its figures are the change.
    const { series: _, ...prev } = figures(prevOf(win), on, ks)
    return { ...cur, prev }
  })
}

/** The apps the picker lists, each with the worst of its three judged figures. */
export function mobileAppsForWindow(win) {
  const s = mobileSummaryForWindow(win)
  const status = !s ? 'neutral'
    : worstStatus(statusForCrashRate(s.crashRate), statusForAnrRate(s.anrRate), statusForMobileHttpErrors(s.httpErrPct))
  return MOBILE_APPS.map(app => ({ ...app, status }))
}

let options = null
/** What each filter offers, as the values its phones carry, most used first. */
export function mobileFilterOptions() {
  if (options) return options
  const { kinds } = population()
  const byUse = of => {
    const n = new Map()
    for (const k of kinds) n.set(of(k.phone), (n.get(of(k.phone)) ?? 0) + k.n)
    return [...n].sort((a, b) => b[1] - a[1]).map(([v]) => v)
  }
  options = {
    release: byUse(DIMS.release).sort((a, b) => sameNum(b, a)),
    platform: byUse(p => p.os_name),
    // iOS first and newest first within each, the order a release note has.
    os: byUse(DIMS.os).sort((a, b) => sameNum(b.split(' ')[0], a.split(' ')[0]) || sameNum(b, a)),
    device: byUse(p => p.device_model),
    country: byUse(p => p.countryCode),
    connection: byUse(p => p.connectionType),
  }
  return options
}

/* ---- backends ---- */

/** A call's service with how much of it that service itself fails, or null. */
function backendFor(win, call) {
  if (!call.backend) return null
  return memo(win, `backend|${call.key}`, () => ({
    ...call.backend,
    errPct: endpointFiguresForWindow(call.backend.service, call.backend.endpoint, win)?.errPct ?? null,
  }))
}

/** The External endpoint, 'METHOD host', that answers a path most often; '' for a path the app never asks. */
export function mobileEndpointFor(path) {
  const calls = read(EVERYONE).calls
  const best = EVERY_CALL.filter(k => CALLS[k].path === path)
    .sort((a, b) => calls[b][0].n - calls[a][0].n)[0]
  return best == null ? '' : CALLS[best].endpoint
}

/* ---- External ---- */

/**
 * Who the app called: a row per endpoint (method and host) with its paths
 * under it, and each endpoint's lines for the graph. `errors` and `errPct` are
 * the failed requests and their share. `nth` is its place among all the app's
 * endpoints, which its line's colour is keyed on: the rows are ranked, so their
 * own order would hand one endpoint two colours in two windows.
 */
export function mobileExternalForWindow(win, scope = EVERYONE) {
  const none = { rows: [], series: { requests: [], responseMs: [], errors: [] } }
  if (nothingMeasured(win)) return none
  return memo(win, `external|${scope.key}`, () => {
    if (!read(scope).sessions) return none
    const measure = ks => {
      const f = requestFigures(win, scope, ks)
      return { requests: f.requests, responseMs: f.responseMs, errors: f.failed, errPct: f.httpErrPct, series: f.series }
    }
    const endpoints = [...new Set(CALLS.map(c => c.endpoint))]
    const rows = endpoints.map((endpoint, nth) => {
      const ks = callsAt({ endpoint })
      const paths = ks.map(k => {
        const { series: _, ...row } = measure([k])
        return { ...row, id: `${endpoint}${CALLS[k].path}`, endpoint, path: CALLS[k].path, backend: backendFor(win, CALLS[k]) }
      }).filter(p => p.requests > 0).sort((a, b) => b.errors - a.errors || b.requests - a.requests)
      return { ...measure(ks), id: endpoint, endpoint, nth, paths }
    }).filter(r => r.requests > 0).sort((a, b) => b.errors - a.errors || b.requests - a.requests)
    const lines = key => rows.map(r => ({ endpoint: r.endpoint, series: r.series[key] }))
    return {
      rows: rows.map(({ series: _, ...r }) => r),
      series: { requests: lines('requests'), responseMs: lines('responseMs'), errors: lines('failed') },
    }
  })
}

/**
 * One endpoint's paths, for the graph once it is picked: the rows External has
 * under it, each with its line. A path's `nth` is its place among all the
 * endpoint has.
 */
export function mobilePathsForWindow(win, scope, endpoint) {
  const paths = mobileExternalForWindow(win, scope).rows.find(r => r.endpoint === endpoint)?.paths ?? []
  return memo(win, `paths|${endpoint}|${scope.key}`, () => {
    const ks = callsAt({ endpoint })
    const found = paths.map((p) => {
      const nth = ks.findIndex(k => CALLS[k].path === p.path)
      return { row: { ...p, nth }, series: requestFigures(win, scope, [ks[nth]]).series }
    })
    const lines = key => found.map(({ row, series }) => ({ endpoint: row.path, series: series[key] }))
    return {
      rows: found.map(f => f.row),
      series: { requests: lines('requests'), responseMs: lines('responseMs'), errors: lines('failed') },
    }
  })
}

/* ---- Errors ---- */

const GROUP_BY = {
  status: (call, code) => `${call.key}|${code}`,
  path: call => call.key,
  kind: (call, code) => `${call.category}|${code}`,
}

// How often each group's failures happened, per bucket, with what they were.
function failureGroups(win, scope, group) {
  const { inside } = read(scope)
  const { B, failures, counts } = dealt(win)
  const groups = new Map()
  failures.forEach((f, a) => {
    if (!inside[f.c]) return
    let n = 0
    for (let i = 0; i < B; i++) n += counts[a * B + i]
    if (!n) return
    const call = CALLS[f.k]
    const id = GROUP_BY[group](call, f.code)
    let g = groups.get(id)
    if (!g) groups.set(id, (g = { id, call, code: f.code, count: 0, byBucket: new Array(B).fill(0), codes: new Map(), reasons: new Map() }))
    g.count += n
    g.codes.set(f.code, (g.codes.get(f.code) ?? 0) + n)
    if (f.net) g.reasons.set(f.net, (g.reasons.get(f.net) ?? 0) + n)
    for (let i = 0; i < B; i++) g.byBucket[i] += counts[a * B + i]
  })
  return groups
}

const ranked = counts => [...counts].map(([value, count]) => ({ value, count }))
  .sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1))

/**
 * The failed requests, grouped as production groups them: by `status` (one
 * address and one answer), by `path` (one address), or by `kind` (what the call
 * was for, and the answer). Most first.
 *
 * `codes` are a group's answers and `reasons` the phone's own words for the
 * ones that never came, each with its count.
 */
export function mobileErrorGroupsForWindow(win, scope = EVERYONE, group = 'status') {
  if (nothingMeasured(win)) return { total: 0, prevTotal: 0, groups: [] }
  return memo(win, `errors|${group}|${scope.key}`, () => {
    const cur = failureGroups(win, scope, group)
    const before = failureGroups(prevOf(win), scope, group)
    const groups = [...cur.values()].map(g => ({
      id: g.id,
      ...(group === 'kind' ? {} : { method: g.call.method, domain: g.call.domain, path: g.call.path, endpoint: `${g.call.endpoint}${g.call.path}` }),
      category: g.call.category,
      code: group === 'path' ? null : g.code,
      codes: ranked(g.codes),
      reasons: ranked(g.reasons),
      count: g.count,
      prevCount: before.get(g.id)?.count ?? 0,
      series: points(win, i => g.byBucket[i]),
      backend: group === 'kind' ? null : backendFor(win, g.call),
    })).sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1))
    return { total: total(groups.map(g => g.count)), prevTotal: total([...before.values()].map(g => g.count)), groups }
  })
}

/** Failed requests by what the call was for, most first: one line per kind, `nth` as External's. */
export function mobileErrorKindsForWindow(win, scope = EVERYONE) {
  if (nothingMeasured(win)) return []
  return memo(win, `kinds|${scope.key}`, () => {
    const { B } = dealt(win)
    const all = callsOf(win, scope)
    return [...new Set(CALLS.map(c => c.category))].map((category, nth) => {
      const byBucket = addUp(EVERY_CALL.filter(k => CALLS[k].category === category).map(k => all[k].err), B)
      return { category, nth, errors: total(byBucket), series: points(win, i => byBucket[i]) }
    }).filter(k => k.errors > 0).sort((a, b) => b.errors - a.errors)
  })
}

/* ---- crashes and ANRs ---- */

const fatalsIn = (win, scope, kind) => dealt(win)[kind === 'crash' ? 'crashes' : 'anrs'].filter(e => scope.test(e.phone))
const fleetOf = (scope, kind) => (kind === 'crash' ? read(scope).fleet : read(scope).androidFleet)
const devicesIn = (n, scope, kind) => Math.round(phonesIn(n, fleetOf(scope, kind)))

const newestRelease = () => mobileFilterOptions().release[0]

function fatalRows(win, scope, kind) {
  const before = new Map()
  for (const e of fatalsIn(prevOf(win), scope, kind)) before.set(e.of, (before.get(e.of) ?? 0) + 1)
  const by = new Map()
  for (const e of fatalsIn(win, scope, kind)) {
    if (!by.has(e.of)) by.set(e.of, [])
    by.get(e.of).push(e)
  }
  return [...by].map(([of, events]) => ({
    of,
    count: events.length,
    prevCount: before.get(of) ?? 0,
    devices: devicesIn(events.length, scope, kind),
    releases: [...new Set(events.map(e => e.phone.release))].sort((a, b) => sameNum(b, a)),
    lastSeen: events[0].tMs,
  })).sort((a, b) => b.count - a.count || (a.of < b.of ? -1 : 1))
}

/** Where the app crashed, most often first. */
export function mobileCrashesForWindow(win, scope = EVERYONE) {
  if (nothingMeasured(win)) return { total: 0, rows: [] }
  return memo(win, `crashes|${scope.key}`, () => {
    const rows = fatalRows(win, scope, 'crash').map(({ of, ...r }) => {
      const crash = MOBILE_CRASHES.find(c => c.location === of)
      return {
        location: of, exception: crash.name, platform: crash.platform, ...r,
        isNew: crash.firstSeenIn === newestRelease(), firstSeenIn: crash.firstSeenIn, firstSeen: mobileFirstSeen(of),
      }
    })
    return { total: total(rows.map(r => r.count)), rows }
  })
}

/** What the app froze on, most often first. */
export function mobileAnrsForWindow(win, scope = EVERYONE) {
  if (nothingMeasured(win)) return { total: 0, rows: [] }
  return memo(win, `anrs|${scope.key}`, () => {
    const rows = fatalRows(win, scope, 'anr').map(({ of, ...r }) => ({ description: of, ...r }))
    return { total: total(rows.map(r => r.count)), rows }
  })
}

/**
 * One crash location or one freeze: how many, how much of them all, on how many
 * devices and which releases, since when; its line beside every other's; whom
 * it hits; and the events themselves, newest first.
 *
 * `known` is false for one the app has never reported, and `inRange` is how many
 * there are with no filter set, which tells "filtered out" from "none here".
 */
export function mobileFatalForWindow(win, scope, kind, id) {
  const known = mobileFatalIds(kind).includes(id)
  if (!known || nothingMeasured(win)) return { known, inRange: 0, count: 0, total: 0 }
  return memo(win, `fatal|${kind}|${id}|${scope.key}`, () => {
    const all = fatalsIn(win, scope, kind)
    const events = all.filter(e => e.of === id)
    const inRange = scope.any ? fatalsIn(win, EVERYONE, kind).filter(e => e.of === id).length : events.length
    const { bucketOf, sessions, B } = dealt(win)
    const line = list => {
      const out = new Array(B).fill(0)
      for (const e of list) out[bucketOf(e.tMs)]++
      return points(win, i => out[i])
    }
    const { kinds } = population()
    const breakdown = dim => {
      const by = new Map()
      for (const e of events) by.set(DIMS[dim](e.phone), (by.get(DIMS[dim](e.phone)) ?? 0) + 1)
      const launches = new Map()
      kinds.forEach((k, c) => {
        if (!read(scope).inside[c]) return
        const value = DIMS[dim](k.phone)
        let n = 0
        for (let i = 0; i < B; i++) n += sessions[c * B + i]
        launches.set(value, (launches.get(value) ?? 0) + n)
      })
      return ranked(by).map(({ value, count }) => ({
        value, count, share: share(count, events.length), rate: share(count, launches.get(value)),
        // The filter that would leave only these, in the page's own fields.
        phone: kinds.find(k => DIMS[dim](k.phone) === value).phone,
      }))
    }
    const crash = kind === 'crash' ? MOBILE_CRASHES.find(c => c.location === id) : null
    return {
      known, inRange,
      count: events.length,
      total: all.length,
      prevCount: fatalsIn(prevOf(win), scope, kind).filter(e => e.of === id).length,
      share: share(events.length, all.length),
      devices: devicesIn(events.length, scope, kind),
      releases: [...new Set(events.map(e => e.phone.release))].sort((a, b) => sameNum(b, a)),
      exception: crash?.name ?? null,
      cause: crash?.cause ?? null,
      platform: crash?.platform ?? 'android',
      firstSeen: crash ? mobileFirstSeen(id) : null,
      firstSeenIn: crash?.firstSeenIn ?? null,
      series: { here: line(events), all: line(all) },
      breakdown: { device: breakdown('device'), os: breakdown('os'), release: breakdown('release') },
      events,
    }
  })
}

/* ---- Devices, OS and Release Versions ---- */

const GROUP_SERIES = ['launches', 'requests', 'responseMs', 'httpErrPct', 'interactionMs', 'devices', 'crashedDevices', 'crashRate']

/**
 * A row per device, OS or release of the scope, worst crash rate first, with
 * the same figures its card shows when it is picked, and each one's lines.
 * `adoption` is a release's share of the devices the rows count together, and
 * `nth` is as External's.
 */
export function mobileGroupsForWindow(win, scope = EVERYONE, dim = 'device') {
  const none = { rows: [], series: Object.fromEntries(GROUP_SERIES.map(k => [k, []])) }
  if (nothingMeasured(win)) return none
  return memo(win, `groups|${dim}|${scope.key}`, () => {
    const { kinds } = population()
    const { inside } = read(scope)
    const phones = new Map(kinds.filter((_, c) => inside[c]).map(k => [DIMS[dim](k.phone), k.phone]))
    const found = [...phones].map(([value, phone]) => ({ value, phone, ...figures(win, narrow(scope, dim, value)) }))
      .filter(r => r.launches > 0 || r.requests > 0)
      .sort((a, b) => (b.crashRate ?? 0) - (a.crashRate ?? 0) || b.launches - a.launches)
    const active = total(found.map(r => r.devices))
    const all = [...new Set(kinds.map(k => DIMS[dim](k.phone)))]
    const newest = newestRelease()
    return {
      rows: found.map(({ series: _, ...r }) => ({ ...r, nth: all.indexOf(r.value), adoption: share(r.devices, active), isNewest: dim === 'release' && r.value === newest })),
      series: Object.fromEntries(GROUP_SERIES.map(key => [key, found.map(r => ({ endpoint: r.value, series: r.series[key] }))])),
    }
  })
}

/* ---- the same events, in Mobile Traces ---- */

// What a query can ask of an event that every event like it answers alike: all
// 503s from one address, all taps on one button.
const EVENT_FIELDS = new Set([
  'eventType', 'category', 'event.domain', 'cube.eventType', 'service', 'span_name', 'span_kind', '_msg', 'message',
  'status_code', 'statusCode', 'requestMethod', 'requestDomain', 'requestPath', 'requestUrl', 'actionType',
  'errorType', 'networkError', 'networkErrorCode', 'crash_location', 'exception_name', 'exception_cause', 'description',
])
// What a record has from when its visit happened rather than from which it was.
// The first five can be read back into the visit.
const IDS = new Set(['trace_id', 'span_id', 'session_id', 'sessionId', 'device_id'])
const PLACED = new Set([...IDS, 'timestamp', 'crash_timestamp', 'app_exit_id', 'process_id', 'analytics_events'])
const IS = new Set(['eq', 'in'])
/** How many rows a query is given, unless more of the page's own list match. */
const MAX_ROWS = 50

const asList = v => (Array.isArray(v) ? v : [v]).map(String)
const spanOf = win => [win.start * 1000, Math.min(win.end, win.nowSec) * 1000]
// The kind of event one is counted as.
const classOf = e => (e.kind !== 'request' ? e.what : e.failed ? 'failed' : `ok|${e.key}`)
const lazily = (build) => { let made; return () => (made ??= build()) }

/**
 * Every event of the window, laid out once for all queries:
 *
 *   listed    the records Mobile Traces lists with no query;
 *   fatals    the crashes and freezes that are not among them;
 *   classes   the rest: for each kind of event, a cell per kind of phone with
 *             how many fall in each bucket (`n`) and the records that stand for
 *             them (`of`), out of the outage's sessions or the quiet ones.
 *
 * The `g`th event of a cell in a bucket has its record and its second from
 * those three alone (`recordAt`, `timeAt`). A query only ever picks among them,
 * so one it adds a condition to cannot find a row it did not have before.
 *
 * Together they are the volume histogram, band by band and bucket by bucket.
 */
function eventsOf(win) {
  return memo(win, 'events', () => {
    const { kinds, C, at, rest, answers, failures } = population()
    const { B, load, sessions, installs, answered, bucketOf, crashes, anrs, ...d } = dealt(win)
    const volume = mobileVolumeForWindow(win)
    const listed = mobilePlainEvents(win).map(e => ({ ...e, c: at.get(kindKey(e.phone)), i: bucketOf(e.tMs), id: classOf(e) }))
    const own = new Set(listed.map(e => e.row.id))

    // Deals each kind's `n` to the buckets by the room left in them, as its
    // sessions were. `room` holds at least as many as there are to deal.
    const spread = (n, room, seed) => {
      const out = new Uint32Array(C * B)
      n.forEach((count, c) => {
        if (count) deal(count, room, noiseAt(SEED.spread + seed, c)).forEach((m, i) => { out[c * B + i] = m; room[i] -= m })
      })
      return out
    }
    const calls = CALLS.map((call, k) => lazily(() => {
      const n = Array.from(answered.subarray(k * C, (k + 1) * C))
      const room = [...callsOf(win, EVERYONE)[k].ok]
      for (const e of listed) if (e.id === `ok|${call.key}`) { n[e.c]--; room[e.i] = Math.max(0, room[e.i] - 1) }
      return spread(n, room, k)
    }))
    const visits = new Map(rest.filter(r => /^(session|launch|install)/.test(r.what)).map(r => [r.what, lazily(() => {
      const out = (r.what.startsWith('install') ? installs : sessions).slice()
      for (const e of listed) {
        if (e.id !== r.what) continue
        const i = nearest(B, e.i, j => out[e.c * B + j])
        if (i >= 0) out[e.c * B + i]--
      }
      return out
    })]))
    // Screens, taps, breadcrumbs and custom events are what is left of the
    // volume, shared out as the population has them.
    const others = lazily(() => {
      const free = { ok: volume.map(v => v.ok), none: volume.map(v => v.none), warn: [], fail: [] }
      for (const table of [...calls, ...visits.values()]) table().forEach((n, x) => { free.ok[x % B] -= n })
      for (const e of listed) free[mobileBandOf(e.row)][e.i]--
      const [quiet, hot] = [0, 1].map(h => total(load.map(l => l[h])))
      return new Map(['ok', 'none'].flatMap((band) => {
        const room = free[band].map(n => Math.max(0, n))
        const mine = rest.filter(r => !visits.has(r.what) && (r.what.startsWith('custom') ? 'none' : 'ok') === band)
        const n = deal(total(room), mine.flatMap(r => Array.from(r.n[0], (q, c) => quiet * q + hot * r.n[1][c])), 0.5)
        return mine.map((r, w) => [r.what, spread(n.slice(w * C, (w + 1) * C), room, rest.indexOf(r) + CALLS.length)])
      }))
    })

    // A failure of the list's own is drawn when it happened, so another moves to
    // the bucket it was counted in.
    const counts = d.counts.slice(0, failures.length * B)
    for (const f of d.failures.slice(failures.length)) {
      const i = bucketOf(f.tMs)
      if (i === f.i) continue
      const a = best(failures.length, x => ((failures[x].code[0] === '4') === (f.code[0] === '4') ? counts[x * B + i] : 0),
        x => (failures[x].k === f.k && failures[x].code === f.code ? 1 : 0))
      if (a >= 0) { counts[a * B + i]--; counts[a * B + f.i]++ }
    }

    const kindsWith = (index, table, find) => lazily(() => kinds.map((k, c) => ({
      seed: index * C + c, c, n: table().subarray(c * B, (c + 1) * B),
      of: (hot) => {
        const records = h => k.sessions[h].flatMap(s => find(s).map(ev => ({ word: s.word, idx: ev.idx, at: ev.at })))
        const list = records(hot)
        return list.length ? list : records(1 - hot)
      },
    })))
    const seen = record => lazily(() => mobileRowAt(record, win.start * 1000))
    const classes = [
      ...CALLS.map((call, k) => ({
        id: `ok|${call.key}`, band: 'ok', seen: seen(answers[k]),
        cells: kindsWith(k, calls[k], s => s.calls.filter(ev => !ev.failed && ev.key === call.key)),
      })),
      ...rest.map((r, w) => ({
        id: r.what, band: r.what.startsWith('custom') ? 'none' : 'ok', seen: seen(r.seen),
        cells: kindsWith(CALLS.length + w, visits.get(r.what) ?? (() => others().get(r.what)), s => s.rest.filter(ev => ev.what === r.what)),
      })),
    ]
    const first = classes.length * C
    const byRank = new Map()
    failures.forEach((f, a) => {
      if (!byRank.has(f.rank)) byRank.set(f.rank, { id: 'failed', band: f.code[0] === '4' ? 'warn' : 'fail', seen: seen(f), list: [] })
      byRank.get(f.rank).list.push({ seed: first + a, c: f.c, n: counts.subarray(a * B, (a + 1) * B), of: () => [f] })
    })
    for (const { list, ...of } of byRank.values()) classes.push({ ...of, cells: () => list })

    return {
      listed, classes,
      fatals: [['crash', crashes], ['anr', anrs]].flatMap(([kind, events]) => events.filter(e => !own.has(e.id))
        .map(e => ({ ...e, id: `${kind}|${e.of}`, rowId: e.id, c: at.get(kindKey(e.phone)), i: bucketOf(e.tMs) })))
        .sort((a, b) => b.tMs - a.tMs),
    }
  })
}

// The `g`th event of a cell in bucket `i`, `before` of its events being in the
// buckets ahead of it: when it happened, and which of the cell's records it is.
const timeAt = (win, cell, i, g) => {
  const b = win.buckets[i]
  return b.t * 1000 + Math.floor((b.durMin * 60_000 - 1) * noiseAt(SEED.row + cell.seed, b.t + g))
}
const isHot = (win, cell, i, g) => (win.buckets[i].w > 0 && noiseAt(SEED.hot + cell.seed, win.buckets[i].t + g) < win.buckets[i].w ? 1 : 0)

/** What a query found, as the page takes it: how many, how many in each bucket and band, and rows. */
function tally(win) {
  const volume = win.buckets.map(b => ({ m: b.m, t: b.t, label: b.label, exactTime: b.exactTime, ok: 0, none: 0, warn: 0, fail: 0, total: 0 }))
  const add = (band, i, n = 1) => { volume[i][band] += n; volume[i].total += n }
  const count = () => total(volume.map(v => v.total))
  return {
    volume, add, count,
    addRow: row => add(mobileBandOf(row), dealt(win).bucketOf(row.time.getTime())),
    withRows: (rows) => {
      const own = new Set(mobilePlainEvents(win).map(e => e.row.id))
      const sorted = [...new Map(rows.map(r => [r.id, r])).values()].sort((a, b) => b.time - a.time)
      return { total: count(), volume, rows: sorted, extra: sorted.filter(r => !own.has(r.id)) }
    },
  }
}

/** A list of records that is the whole answer. */
function only(win, rows) {
  const found = tally(win)
  const each = [...new Map(rows.map(r => [r.id, r])).values()]
  each.forEach(found.addRow)
  return found.withRows(each)
}

/**
 * What a Mobile Traces query comes to.
 *
 *   chips   the applied query
 *   ticks   the rail's, { field: Set(values) }
 *
 * → { total, volume, rows, extra }: how many events there are, how many in each
 * bucket and band, and some of them as records, newest first: every one that is
 * in the page's own list, made up to fifty with the newest of the rest, which
 * are `extra`. They are the events the Mobile page's figures add up, so the
 * count over there is the figure that was pressed here.
 *
 * null only for a range nothing has happened in yet.
 */
export function mobileExactFor(win, chips, ticks = {}) {
  if (nothingMeasured(win)) return null
  const all = chips.every((c, i) => i === 0 || c.connector !== 'OR')
  const nodes = [
    ...(all ? chips : [{ kind: 'group', children: chips }]),
    ...Object.entries(ticks).filter(([, set]) => set?.size).map(([field, set]) => ({ field, op: 'in', value: [...set] })),
  ].map(({ connector: _, ...node }) => node)
  return memo(win, `exact|${JSON.stringify(nodes)}`, () => {
    if (!nodes.length) {
      const volume = mobileVolumeForWindow(win)
      return { total: total(volume.map(v => v.total)), volume, rows: mobilePlainEvents(win).map(e => e.row), extra: [] }
    }
    return named(win, nodes) ?? counted(win, nodes)
  })
}

const passesAll = nodes => row => applyChipsToLog(row, nodes, getMobileFieldValue)
const leafOn = (nodes, test) => nodes.find(n => !isGroup(n) && IS.has(n.op) && test(n))
// Where one record is looked for. An id counts back from when the page was
// loaded, and a range that ends now ends on the last whole minute: a record of its
// last seconds is past that end in a tab opened later in the minute.
const reachOf = (win) => {
  const [lo, hi] = spanOf(win)
  return [lo, win.nowSec - win.end < 60 ? win.nowSec * 1000 : hi]
}
const recordsFor = (win, value) => asList(value).flatMap(id => mobileRecordsForId(id, ...reachOf(win)))
// Every install has the one span id, which is then no record's own.
const isOwnId = n => IDS.has(n.field) && !asList(n.value ?? '').includes(MOBILE_INSTALL_SPAN)

/**
 * The answer to a query that says which record or which visit it is after, by
 * an id or by the moment, or null. A visit is given whole: its other records
 * need not be among the window's counted events.
 */
function named(win, nodes) {
  const id = leafOn(nodes, isOwnId)
  if (id) return only(win, recordsFor(win, id.value).filter(passesAll(nodes)))
  const when = leafOn(nodes, n => n.field === 'timestamp')
  if (!when) return null
  const { listed, classes } = eventsOf(win)
  const { bucketOf } = dealt(win)
  const passes = passesAll(nodes)
  const [lo, hi] = reachOf(win)
  const times = asList(when.value).map(Number).filter(t => t >= lo && t < hi)
  const rows = times.flatMap(t => [
    ...listed.filter(e => e.tMs === t).map(e => e.row),
    ...classes.flatMap(({ cells }) => cells().flatMap((cell) => {
      const out = []
      const i = bucketOf(t)
      for (let g = 0; g < cell.n[i]; g++) if (timeAt(win, cell, i, g) === t) out.push(mobileRowAt(recordAt(win, cell, i, g), t))
      return out
    })),
  ]).filter(passes)
  if (rows.length) return only(win, rows)
  return only(win, inLostVisit(win, passes) ?? times.flatMap(t => besideAt(win, t)).filter(passes))
}

// Every visit of the population by its word, and the longest any goes on for.
const everyVisit = lazily(() => {
  const all = population().kinds.flatMap(k => k.sessions.flat())
  return { byWord: new Map(all.map(s => [s.word, s])), longestMs: all.reduce((ms, s) => Math.max(ms, s.lengthMs), 0) }
})

/** What happened at `t` in the visits of the counted events, but is not one of them itself. */
function besideAt(win, t) {
  const { bucketOf } = dealt(win)
  const [lo, hi] = spanOf(win)
  const { byWord, longestMs } = everyVisit()
  const [first, last] = [bucketOf(Math.max(lo, t - longestMs)), bucketOf(Math.min(hi - 1, t + longestMs))]
  const out = []
  for (const { cells } of eventsOf(win).classes) for (const cell of cells()) {
    let before = beforeIn(cell, first)
    for (let i = first; i <= last; i++) {
      for (let g = 0; g < cell.n[i]; g++) {
        const { word, at } = recordAt(win, cell, i, g, before)
        const then = at + t - timeAt(win, cell, i, g)
        const s = then >= 0 && byWord.get(word)
        const ev = s && (s.calls.find(e => e.at === then) ?? s.rest.find(e => e.at === then))
        if (ev) out.push(mobileRowAt({ word, idx: ev.idx, at: then }, t))
      }
      before += cell.n[i]
    }
  }
  return out
}

const beforeIn = (cell, i) => { let n = 0; for (let j = 0; j < i; j++) n += cell.n[j]; return n }
function recordAt(win, cell, i, g, before = beforeIn(cell, i)) {
  const list = cell.of(isHot(win, cell, i, g))
  return list[(before + g) % list.length]
}

// What no event that is only counted can answer, asked of it: which side of a
// moment it is on, or how one of its ids is spelled.
const NEVER = { field: 'service', op: 'empty' }
const PLACED_OPS = new Set(['eq', 'in', 'neq', 'not_in', 'exists', 'empty'])
const answerable = node => (isGroup(node) ? { ...node, children: node.children.map(answerable) }
  : PLACED.has(node.field) && !PLACED_OPS.has(node.op) ? { ...NEVER, ...(node.connector && { connector: node.connector }) } : node)
const typeValue = (row, field) => {
  const v = getMobileFieldValue(row, field)
  return PLACED.has(field) && v != null && v !== MOBILE_INSTALL_SPAN ? '\0' : v
}

/**
 * The answer to every other query, counted. The conditions go to whom they can
 * be asked of: a kind of phone, a kind of event, the two together, and what is
 * left (a duration, a cart's value) each record that stands for some of them.
 */
function counted(win, nodes) {
  const { kinds } = population()
  const { B, bucketOf } = dealt(win)
  const { listed, fatals, classes } = eventsOf(win)
  const passes = passesAll(nodes)
  const ofPhone = f => Object.hasOwn(kinds[0].tags, f)
  const about = (node, test) => flattenLeaves([node]).every(n => test(n.field))
  const phone = nodes.filter(n => about(n, ofPhone))
  const event = nodes.filter(n => about(n, f => EVENT_FIELDS.has(f)))
  const placed = nodes.filter(n => !event.includes(n) && about(n, f => EVENT_FIELDS.has(f) || PLACED.has(f)))
  const both = nodes.filter(n => !phone.includes(n) && !event.includes(n) && about(n, f => ofPhone(f) || EVENT_FIELDS.has(f)))
  const own = nodes.filter(n => ![phone, event, placed, both].some(list => list.includes(n)))
  const [placedNodes, typeNodes] = [placed, own].map(list => list.map(answerable))

  const inside = kinds.map(k => applyChipsToLog({ tags: k.tags }, phone, getMobileFieldValue))
  // A field an event of this kind does not have is one no condition on it holds
  // for, but that it is empty.
  const has = (row, n) => isGroup(n) || n.op === 'empty' || Boolean(getMobileFieldValue(row, n.field))
  const asksFor = row => applyChipsToLog(row, event, getMobileFieldValue) && [...placed, ...own].every(n => has(row, n))
  const fits = (row, c) => inside[c]
    && (!both.length || applyChipsToLog({ ...row, tags: { ...row.tags, ...kinds[c].tags } }, both, getMobileFieldValue))

  const visits = new Map()
  const visitOf = (word) => {
    if (!visits.has(word)) visits.set(word, buildMobileSession(word, win.start * 1000))
    return visits.get(word)
  }
  const typePasses = ({ word, idx }) => applyChipsToLog(mobileFieldsAt(visitOf(word), idx), typeNodes, typeValue)
  const asked = classes.filter(k => asksFor(k.seen()) && applyChipsToLog(k.seen(), placedNodes, typeValue)).flatMap(k => k.cells().filter(cell => fits(k.seen(), cell.c)).map((cell) => {
    const lists = [0, 1].map(hot => lazily(() => cell.of(hot)))
    const kept = lists.map(list => lazily(() => list().map(r => !own.length || typePasses(r))))
    return { band: k.band, cell, all: total(cell.n), lists, kept }
  }))
  const isKept = ({ cell, kept }, i, g, before) => {
    if (!own.length) return true
    const flags = kept[isHot(win, cell, i, g)]()
    return flags[(before + g) % flags.length]
  }

  const found = tally(win)
  for (const a of asked) {
    if (!a.all) continue
    let before = 0
    for (let i = 0; i < B; i++) {
      const n = a.cell.n[i]
      if (!n) continue
      let mine = n
      if (own.length) {
        // Whole rounds of the cell's records first, where they are all quiet.
        const flags = a.kept[0]()
        const rounds = win.buckets[i].w > 0 ? 0 : Math.floor(n / flags.length)
        mine = rounds * flags.filter(Boolean).length
        for (let g = rounds * flags.length; g < n; g++) if (isKept(a, i, g, before)) mine++
      }
      if (mine) found.add(a.band, i, mine)
      before += n
    }
  }

  const rows = listed.filter(e => passes(e.row)).map(e => e.row)
  rows.forEach(found.addRow)
  const ends = new Map()
  const lost = fatals.filter((e) => {
    const row = () => mobileRowAt({ word: e.word, idx: e.idx, at: e.tMs - e.startMs }, e.tMs)
    if (!ends.has(e.id)) ends.set(e.id, row())
    // One speaks for all of its kind, but for what each has of its own.
    return asksFor(ends.get(e.id)) && fits(ends.get(e.id), e.c) && (!(placed.length || own.length) || passes(row()))
  })
  for (const e of lost) found.add('fail', e.i)

  // A record the query names only to leave out, or as one of several ways to
  // match, was counted as any of its kind. It is asked for itself.
  const known = new Set([...listed.map(e => e.row.id), ...fatals.map(e => e.rowId)])
  const others = new Map(flattenLeaves(nodes).filter(n => n.value != null && isOwnId(n)).flatMap(n => recordsFor(win, n.value))
    .filter(r => !known.has(r.id)).map(r => [r.id, r]))
  for (const row of others.values()) {
    const [was, is] = [wasCounted(win, asked, isKept, row), passes(row)]
    if (was !== is) found.add(mobileBandOf(row), bucketOf(row.time.getTime()), is ? 1 : -1)
    if (is) rows.push(row)
  }

  if (!found.count() && own.length && asked.some(a => a.all)) return only(win, oneLike(win, asked, passes))
  const room = Math.max(0, MAX_ROWS - rows.length)
  const newest = room ? newestOf(win, asked, isKept, lost, found.volume, room + others.size) : []
  return found.withRows([...rows, ...newest.filter(r => passes(r) && !others.has(r.id)).slice(0, room)])
}

/** Whether the count so far has this very record in it, as one of its kind. */
function wasCounted(win, asked, isKept, row) {
  const [e] = mobileEventsOf([row])
  const c = population().at.get(kindKey(e.phone))
  const i = dealt(win).bucketOf(e.tMs)
  return asked.some((a) => {
    if (a.cell.c !== c) return false
    const before = beforeIn(a.cell, i)
    for (let g = 0; g < a.cell.n[i]; g++) {
      if (timeAt(win, a.cell, i, g) !== e.tMs) continue
      const { word, idx } = recordAt(win, a.cell, i, g, before)
      if (word === e.word && idx === e.idx) return isKept(a, i, g, before)
    }
    return false
  })
}

/** The newest `room` of the events asked for that the page's own list does not have, as records. */
function newestOf(win, asked, isKept, lost, volume, room) {
  const rows = []
  const before = asked.map(a => a.all)
  for (let i = win.buckets.length - 1; i >= 0 && rows.length < room; i--) {
    const want = room - rows.length
    let floor = -Infinity
    let pool = lost.filter(e => e.i === i).map(e => ({ t: e.tMs, record: { word: e.word, idx: e.idx, at: e.tMs - e.startMs } }))
    const keepNewest = () => {
      pool = pool.sort((x, y) => y.t - x.t).slice(0, want)
      if (pool.length === want) floor = pool[want - 1].t
    }
    asked.forEach((a, x) => {
      const n = a.cell.n[i]
      before[x] -= n
      if (!volume[i].total) return
      for (let g = 0; g < n; g++) {
        const t = timeAt(win, a.cell, i, g)
        if (t > floor && isKept(a, i, g, before[x])) pool.push({ t, cell: a.cell, g, before: before[x] })
      }
      if (pool.length > 1000) keepNewest()
    })
    keepNewest()
    rows.push(...pool.map(({ t, record, cell, g, before: b }) => mobileRowAt(record ?? recordAt(win, cell, i, g, b), t)))
  }
  return rows
}

const VISITS = 2000

/**
 * One record that fits, for a query about a record's own value none of the
 * counted events has. A visit opened whole shows records that are not among
 * them, and a value read off one of those has to find something once the visit
 * is let go of: first the visits that ended in a crash or a freeze, which are
 * the ones a page links to, then any session of the population.
 */
function oneLike(win, asked, passes) {
  const lost = inLostVisit(win, passes)
  if (lost) return lost
  const [lo, hi] = spanOf(win)
  for (const { cell, lists, kept } of asked) {
    for (const hot of [0, 1]) {
      const x = kept[hot]().indexOf(true)
      if (x >= 0) return [mobileRowAt(lists[hot]()[x], lo + Math.floor(noiseAt(SEED.row, cell.seed) * (hi - lo)))].filter(passes)
    }
  }
  return []
}

/** One record that fits, of the newest visits that ended in a crash or a freeze, or null. */
function inLostVisit(win, passes) {
  const { crashes, anrs } = dealt(win)
  const [lo, hi] = spanOf(win)
  for (const e of [...crashes, ...anrs].sort((a, b) => b.tMs - a.tMs).slice(0, VISITS)) {
    const s = buildMobileSession(e.word, e.startMs)
    for (let idx = 0; idx < s.events.length; idx++) {
      const t = s.startMs + s.events[idx].at
      if (t < lo || t >= hi) continue
      const row = mobileRecordAt(s, idx)
      if (passes(row)) return [row]
    }
  }
  return null
}
