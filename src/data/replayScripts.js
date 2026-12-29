// What a recorded session is, worked out from its id alone.
//
// A session is named after the one trace kept from it, its anchor
// (data/browser.js, `sessionOf`), and an id says two things: which outcome that
// trace had (a row of browserOutcomes) and how many milliseconds before
// BASE_TIME it began. Everything else about the visit follows from the two:
//
//   - THE SCRIPT, the pages it went through and how paying went, is read off the
//     milliseconds. Each row has its own table of the thousand (`tableOf`): the
//     scripts its trace can belong to, each holding as many of them as it is
//     common. So data/replays.js can deal the scripts out evenly by choosing the
//     millisecond, and a trace opened cold, from the Traces tab, still has one.
//   - THE REST, how long each page was looked at, how often an error came back,
//     who it was, is drawn from the id with one fixed salt a fact.
//
// `planOf` is all of a session a list, a count or a funnel needs, and is cheap:
// a week is over a hundred thousand of them. data/replayFilm.js draws the same
// plan out in full, second by second, when one is opened, so a row and its
// recording cannot disagree.

import { noiseAt } from './timeWindow'
import { browserOutcomes } from './browser'
import { REPLAY_STEPS } from '@/utils/browserUrl'

/** The one app that is recorded (replayConfig.js). */
export const REPLAY_APP = 'cubedemo-web'

const PAY_CALL = 'POST payment.cubedemo.com:443/v1/payments'
const ORDER_CALL = 'POST order.cubedemo.com:443/v1/orders'
export const isPayRow = row => row.endpoint === PAY_CALL || row.endpoint === ORDER_CALL

/* ---- the pages ---- */

const [VISIT, PRODUCT, CART, CHECKOUT, PAID] = REPLAY_STEPS.map((_, i) => i)

// One letter a page: its route in browser.js, the step it stands for, how long
// it is usually looked at, and the least a recording can show it in (seconds).
const department = id => ({ route: `/category/${id}`, category: id, step: VISIT, dwell: 18, least: 6 })
export const PAGES = {
  H: { route: '/', step: VISIT, dwell: 12, least: 6 },
  S: { route: '/search', step: VISIT, dwell: 20, least: 7 },
  1: department('home'),
  2: department('apparel'),
  3: department('grocery'),
  4: department('footwear'),
  5: department('audio'),
  P: { route: '/product/:sku', step: PRODUCT, dwell: 30, least: 9 },
  C: { route: '/cart', step: CART, dwell: 16, least: 6 },
  K: { route: '/checkout', step: CHECKOUT, dwell: 36, least: 14 },
  // The page a paid order lands on is that order's own page, just after paying.
  D: { route: '/orders/:orderId', step: PAID, dwell: 14, least: 5 },
  O: { route: '/orders', step: VISIT, dwell: 14, least: 5 },
  R: { route: '/orders/:orderId', step: VISIT, dwell: 18, least: 6 },
  T: { route: '/shipments/:trackingId/track', step: VISIT, dwell: 20, least: 6 },
  W: { route: '/account/:userId/wishlist', step: VISIT, dwell: 18, least: 6 },
}
const DEPARTMENTS = ['1', '2', '3', '4', '5']

// Paying takes the form, and then as long as the payment does.
const PAY_DWELL = { none: PAGES.K, ok: { dwell: 56, least: 26 }, retry: { dwell: 78, least: 48 }, lost: { dwell: 78, least: 48 } }
// How far into a checkout that fails Pay now is first pressed: past the form,
// with room for the tries after it. A hair under 0.6, which put the answer the
// pictures are of on the turn of a second: a payment takes up to a fifth of a
// second more or less with the clock, and its moment is named in whole ones.
export const PAY_AT = 0.59

/* ---- the scripts ---- */

// Paths through the shop, by the furthest step they reach, with how common each
// is out of a thousand sessions; `c` is any of the five departments. They are
// fitted to browser.js's page views: walked this often, they view each route in
// the proportions Page Views shows (replays.test.js holds them to it).
// `buy` ends with Pay now pressed, whatever comes of it.
const PATHS = {
  visit: { H: 10, HS: 24, SHS: 46, HcS: 52, cHc: 40, HORT: 30, OROT: 98, T: 16, HWcW: 40 },
  product: { P: 10, HSP: 30, HSPP: 20, HSPSP: 44, HcPcP: 48, HSPcP: 40, HcSPP: 36, HSPW: 34, cPP: 14 },
  cart: { HSPC: 34, PC: 10, HSPCPC: 26, HcPC: 32, HWPC: 22 },
  left: { HSPCK: 6, PCK: 3, HcPCK: 4 },
  buy: { HSPCK: 58, PCK: 16, HcPCK: 44, HSPPCK: 50, HcPSPCK: 28, HWPCK: 22 },
}
// How a press of Pay now ends, and what the shopper does next: a paid order may
// be looked up afterwards, and one refused is sometimes given up from the cart.
const ENDS = {
  ok: { D: 0.6, DO: 0.4 },
  retry: { D: 0.7, DO: 0.3 },
  lost: { '': 0.75, C: 0.25 },
}

/** Every script: `{ id, path, pay, weight, furthest }`. An id is its place here, and in no recorded session's id. */
export const SCRIPTS = []
const walk = (path, weight) => (path.includes('c')
  ? DEPARTMENTS.map(d => [path.replaceAll('c', d), weight / DEPARTMENTS.length])
  : [[path, weight]])
const stepOf = path => Math.max(...Array.from(path, p => PAGES[p].step))
function add(path, pay, weight) {
  SCRIPTS.push({ id: SCRIPTS.length, path, pay, weight, furthest: stepOf(path) })
  return SCRIPTS.length - 1
}

/**
 * The scripts as they are dealt: a group a step people leave at, in funnel
 * order, each with its share of all sessions; `buy` holds one list for each way
 * a payment ends. A list's `ids` go with `upTo`, its running share.
 */
export const GROUPS = (() => {
  const all = Object.values(PATHS).reduce((a, g) => a + Object.values(g).reduce((x, w) => x + w, 0), 0)
  const listed = entries => {
    const total = entries.reduce((a, [, w]) => a + w, 0)
    let sum = 0
    return { ids: entries.map(([id]) => id), upTo: entries.map(([, w]) => (sum += w) / total) }
  }
  return Object.entries(PATHS).map(([step, paths]) => {
    const walked = Object.entries(paths).flatMap(([p, w]) => walk(p, w))
    const share = walked.reduce((a, [, w]) => a + w, 0) / all
    if (step !== 'buy') return { step, share, list: listed(walked.map(([p, w]) => [add(p, step === 'left' ? 'none' : null, w), w])) }
    const lists = Object.fromEntries(Object.entries(ENDS).map(([pay, ends]) => [pay, listed(walked.flatMap(([p, w]) => (
      Object.entries(ends).map(([end, part]) => [add(p + end, pay, w * part), w * part])
    )))]))
    return { step, share, lists }
  })
})()

/** Pages in a session on average, with every payment going through: what turns page views into sessions. */
export const PAGES_PER_SESSION = GROUPS.reduce((a, { share, list, lists }) => {
  const { ids, upTo } = list ?? lists.ok
  return a + share * ids.reduce((s, id, i) => s + SCRIPTS[id].path.length * (upTo[i] - (upTo[i - 1] ?? 0)), 0)
}, 0)

/* ---- which session an id is ---- */

let OUTCOMES = null
/** browser.js's rows for the recorded app, by their index. */
export function outcomes() {
  if (!OUTCOMES) OUTCOMES = new Map(browserOutcomes(REPLAY_APP).map(r => [r.idx, r]))
  return OUTCOMES
}

/** Where in a script a trace of `row` can be from: its page's first visit, or -1. */
export function visitOf(row, script) {
  if (isPayRow(row) || row.variant) {
    const how = row.regime === 'ok' ? script.pay === 'ok' : script.pay === 'lost' || script.pay === 'retry'
    return how ? script.path.indexOf('K') : -1
  }
  // One session, one failure to look at: a payment that failed is the anchor.
  if (script.pay === 'lost' || script.pay === 'retry') return -1
  for (let i = 0; i < script.path.length; i++) if (PAGES[script.path[i]].route === row.page) return i
  return -1
}

// A payment refused by the pool is mostly given up on, any other mostly retried.
const oddsOf = (row, script) => {
  if (script.pay !== 'lost' && script.pay !== 'retry') return 1
  return (script.pay === 'lost') === (row.regime === 'incident') ? 0.7 : 0.3
}

const SPAN = 1000
const TABLES = new Map()

/**
 * A row's thousand milliseconds: `at[ms]` is an entry, `{ script, late, lo, hi }`,
 * and `entries` finds one by script and `late`. A late recording began at the
 * session's first error, which only a failing trace can be, and holds one
 * millisecond, so a trace opened cold is nearly always a whole session.
 */
export function tableOf(idx) {
  const made = TABLES.get(idx)
  if (made) return made
  const row = outcomes().get(idx)
  const fits = SCRIPTS.filter(s => visitOf(row, s) >= 0)
  const lates = row.regime === 'ok' || row.variant ? [] : fits
  const weights = fits.map(s => s.weight * oddsOf(row, s))
  const total = weights.reduce((a, w) => a + w, 0)
  // Each its millisecond, and the rest by weight: whole numbers off a running sum.
  const spare = SPAN - lates.length - fits.length
  const entries = new Map()
  const at = []
  const place = (script, late, size) => {
    const entry = { script, late, lo: at.length, hi: at.length + size }
    entries.set(script.id * 2 + (late ? 1 : 0), entry)
    for (let i = 0; i < size; i++) at.push(entry)
  }
  let sum = 0
  fits.forEach((s, i) => {
    const before = Math.round((sum / total) * spare)
    sum += weights[i]
    place(s, false, 1 + Math.round((sum / total) * spare) - before)
  })
  lates.forEach(s => place(s, true, 1))
  const table = { at, entries, row }
  TABLES.set(idx, table)
  return table
}

/* ---- the plan ---- */

const SALT = {
  tempo: 1, idle: 2, idleAt: 3, idleLong: 4, tries: 5, triesMore: 6, many: 7, cross: 8, ending: 9,
  signedIn: 10, user: 11, callAt: 12, dwell: 20,
}
/** The salts data/replayFilm.js draws its own facts with start here. */
export const FILM_SALT = 100

/** How long before the paid order's page opens the payment is asked for. */
export const PAY_LEAD_MS = 2600

// How many errors a session with one has. They come in bunches: about one
// session in five holds them all, at the rates Errors and Ajax Calls show.
const MANY = [1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5, 6, 8, 10]

// What the last page is left on: nothing but the page, or one more click, by
// how often (out of 1). `target` is the shop's own name for the part pressed.
const LAST_CLICKS = {
  H: [[0.3, 'Search the shop', 'search']],
  S: [[0.35, 'Most relevant', 'sort']],
  P: [[0.3, 'Save for later', 'save'], [0.25, 'Add to cart', 'addToCart']],
  C: [[0.45, 'Remove', 'remove-0']],
  K: [[0.5, 'Card details', 'cardFrame'], [0.25, 'Address', 'address']],
}
const LOST_CLICKS = [[0.3, 'Card details', 'cardFrame']]
const NO_CLICKS = []

function endingOf(last, script, u) {
  const choices = last === 'K' && script.pay === 'lost' ? LOST_CLICKS : LAST_CLICKS[last] ?? NO_CLICKS
  let left = u
  for (const c of choices) {
    left -= c[0]
    if (left < 0) return c
  }
  return null
}

const CUSTOMERS = 40000
// Pages only a customer sees, or that nobody reaches without signing in.
const OWN_PAGES = /[KDORW]/

/**
 * The session of the trace row `idx` had, `ago` ms before BASE_TIME.
 *
 *   script, late   its pages and how paying went; whether it was recorded only
 *                  from its first error on
 *   visit          which of its pages the anchor is from
 *   dwell[i]       ms on each page; `idleMs` more on page `idleAt`, away from it
 *   anchorAt       ms from the session's start to its anchor's
 *   lengthMs       the recording's length, and `startAgo` when it starts, both
 *                  after `late` has cut it
 *   tries          failed attempts to pay; js, failed: script errors and failed
 *                  calls recorded; `cross` how many of them are of the other kind
 *   ending         the last click, [_, title, target], or null
 */
export function planOf(idx, ago) {
  const { at, row } = tableOf(idx)
  const { script, late } = at[ago % SPAN]
  const { path, pay } = script
  const n = path.length
  const seed = (ago + Math.imul(idx, 0x9e3779b1)) | 0
  const visit = visitOf(row, script)

  const tempo = 0.75 + 0.75 * noiseAt(seed, SALT.tempo)
  const dwell = new Array(n)
  const idleMs = n > 1 && noiseAt(seed, SALT.idle) < 0.25 ? Math.round(1000 * 25 * 6 ** noiseAt(seed, SALT.idleLong)) : 0
  const idleAt = idleMs ? Math.floor(noiseAt(seed, SALT.idleAt) * n) : -1
  let total = 0
  let visitAt = 0
  for (let i = 0; i < n; i++) {
    const page = path[i] === 'K' ? PAY_DWELL[pay] : PAGES[path[i]]
    dwell[i] = Math.round(1000 * Math.max(page.least, page.dwell * tempo * (0.6 + 0.8 * noiseAt(seed, SALT.dwell + i))))
    if (i === visit) visitAt = total
    total += dwell[i] + (i === idleAt ? idleMs : 0)
  }

  // A page load's trace begins with its page. Pay now is pressed `PAY_AT`
  // into a checkout that fails, and just before the end of one that goes through. Any
  // other call is one its page makes as it opens.
  const away = visit === idleAt ? idleMs : 0
  let anchorAt = visitAt
  if (row.side === 'client') {
    if (!isPayRow(row)) anchorAt += 200 + Math.floor(700 * noiseAt(seed, SALT.callAt))
    else anchorAt += away + (pay === 'ok' ? dwell[visit] - PAY_LEAD_MS : Math.round(dwell[visit] * PAY_AT))
  }

  let tries = 0
  let js = 0
  let failed = 0
  let cross = 0
  if (pay === 'lost' || pay === 'retry') {
    const more = noiseAt(seed, SALT.tries)
    tries = pay === 'lost' ? 1 + (more < 0.6 ? 1 : 0) + (noiseAt(seed, SALT.triesMore) < 0.2 ? 1 : 0) : more < 0.15 ? 2 : 1
    failed = tries
    // While the pool is out each refused payment leaves the page reading a
    // field off a response that is not there (browser.js's mirror).
    js = throwsWithPay(row) ? tries : 0
  } else if (row.regime !== 'ok') {
    const many = MANY[Math.floor(noiseAt(seed, SALT.many) * MANY.length)]
    // The first and the last are the anchor's own kind.
    if (many > 2 && (row.side === 'client' || callsOn(row.page).length)) cross = Math.floor(noiseAt(seed, SALT.cross) * Math.min(many - 1, 4))
    if (row.side === 'client') { failed = many - cross; js = cross } else { js = many - cross; failed = cross }
  }

  const cut = late ? anchorAt : 0
  return {
    idx, ago, row, script, late, seed, visit, dwell, idleAt, idleMs, visitAt, anchorAt, tries, js, failed, cross,
    ending: endingOf(path[n - 1], script, noiseAt(seed, SALT.ending)),
    startAgo: ago + anchorAt - cut,
    lengthMs: total - cut,
    signedIn: OWN_PAGES.test(path) || noiseAt(seed, SALT.signedIn) < 0.25,
  }
}

/** Whether a refused payment also throws in the page: only while the pool is out. */
export const throwsWithPay = row => Boolean(row.variant) || (row.endpoint === PAY_CALL && row.regime === 'incident' && Number(row.code) >= 500)

/** The customer a plan's session was signed in as, or null. */
export function userOf(plan) {
  if (!plan.signedIn) return null
  const n = Math.floor(noiseAt(plan.seed, SALT.user) * CUSTOMERS)
  return `cus_${Math.floor(noiseAt(24011, n) * 0x100000000).toString(16).padStart(8, '0')}`
}

/* ---- the errors of a session ---- */

const CALLS_ON = new Map()
/** The failing outcomes, outside the outage, of the calls a route makes; paying is not one of them. */
export function callsOn(route) {
  if (!CALLS_ON.has(route)) {
    CALLS_ON.set(route, [...outcomes().values()].filter(r => r.side === 'client' && r.regime === 'quiet' && r.page === route && !isPayRow(r)))
  }
  return CALLS_ON.get(route)
}

let THROWN = null
/** The script errors of a route, or of a refused payment. */
export function thrownOn(route) {
  if (!THROWN) {
    THROWN = new Map()
    for (const r of outcomes().values()) {
      if (r.side !== 'server' || r.regime === 'ok') continue
      const key = r.variant ? 'pay' : r.endpoint
      THROWN.set(key, [...(THROWN.get(key) ?? []), r])
    }
  }
  return THROWN.get(route)
}

/** The outcome behind a session's errors of the other kind, or null when it has none. */
export function crossRowOf(plan) {
  if (!plan.cross) return null
  const from = plan.row.side === 'client' ? thrownOn(plan.row.page) : callsOn(plan.row.page)
  return from[Math.floor(noiseAt(plan.seed, SALT.cross + 200) * from.length)]
}

/** The distinct outcomes a session's errors are of, its anchor's first. */
export function errorRowsOf(plan) {
  if (plan.row.regime === 'ok') return []
  if (plan.tries) return throwsWithPay(plan.row) ? [plan.row, ...(plan.row.variant ? [] : thrownOn('pay'))] : [plan.row]
  const cross = crossRowOf(plan)
  return cross ? [plan.row, cross] : [plan.row]
}

/**
 * A call as a shopper's browser made it: 'POST payment.cubedemo.com/v1/payments'.
 * A search is without its words: browser.js has four of them for every search
 * there is, and none is what this shopper typed.
 */
export const callTitle = endpoint => endpoint.replace(':443', '').replace(/(\/v1\/search)\/\w+$/, '$1')
/** What an error is listed as: 'TypeError: …', or the call that failed. */
export const errorTitle = row => (row.side === 'client' ? callTitle(row.endpoint) : `${row.exception}: ${row.message}`)

/** The last thing a session recorded, as an event is labelled: `{ label, title }`. A page is named by its route. */
export function lastEventOf(plan) {
  const { script, row } = plan
  const { path } = script
  if (plan.ending) return { label: 'Click', title: plan.ending[1] }
  const last = path.length - 1
  if (path[last] === 'K' && plan.tries) {
    return throwsWithPay(row) ? { label: 'Error', title: errorTitle(thrownOn('pay')[0]) } : { label: 'Failed', title: errorTitle(row) }
  }
  if (plan.visit === last && row.regime !== 'ok') return { label: row.side === 'client' ? 'Failed' : 'Error', title: errorTitle(row) }
  if (plan.visit === last && row.side === 'client') return { label: 'Call', title: callTitle(row.endpoint) }
  return { label: 'Page', title: PAGES[path[last]].route }
}
