// Scripted monitors: a real browser that walks through the shop as a customer
// does, step by step, every minute or every five. Ours, not the product's
// (docs/decisions/monitors-page.md).
//
// A run is a whole result, dated by when it finished, so the newest one has
// always ended. It starts from the monitor's next location in turn. Until the
// next run the monitor is what the last one found, which is how monitors.js
// builds a scripted monitor's past from this file: there is still one truth.
//
// Nothing here fails by hand. The first page not opening is the address's own
// trouble (monitorAddresses.js), which the address checks on it see too; a
// failed payment is drawn at POST /v1/payments' error rate in that very minute.

import { MIN, minuteBack } from './monitorClock'
import { LOCATION_IDS, locationsOf } from './monitorLocations'
import { answerAt, hostOf, outagesOf, ownMs, readingAt, roundTripMs } from './monitorAddresses'
import { findEndpoint } from './endpoints'
import { noiseAt } from './timeWindow'
import {
  CHECKOUT_FIELDS, FIELDS, LOGIN_FIELDS, PRODUCTS, SHOP_ORIGIN, sampleFields, screenFromPath, shopUrl,
} from '@/components/shared/shop/shopCatalogue'

export const isScript = m => m?.type === 'browser'

/** How often a script can run, in seconds. */
export const SCRIPT_EVERY = [60, 300]

/** The address a script opens first, '' when its first step opens none. */
export const firstAddress = steps => (steps?.[0]?.action === 'open' ? steps[0].target : '')

// ---------- What a step does to the shop ----------

const SHOP_HOST = hostOf(SHOP_ORIGIN)
const PAY_CALL = { service: 'payment-service', endpoint: 'POST /v1/payments' }
/** What stands for a value nobody is to read. Always as long, so its length says nothing either. */
export const HIDDEN = '••••••••'
// What the shop prints again on later pages: where the receipt goes, and the order.
const PRINTED = ['email', 'address', 'city', 'postcode']

const same = (a, b) => String(a ?? '').trim().toLowerCase() === b.toLowerCase()
const fieldNamed = (names, label) => names.find(n => same(label, FIELDS[n].label))
// The shop knows its returning customers, so a checkout opens with everything
// but the card filled in, and one card is typed as one thing.
const DETAILS = CHECKOUT_FIELDS.filter(n => !FIELDS[n].inFrame)
const CARD = CHECKOUT_FIELDS.filter(n => FIELDS[n].inFrame)

// Where a press or a typed value leads, or null when it leads nowhere we draw.
// `typed` names the fields it filled in.
function shopStep({ screen, state }, { action, target, value, secret }) {
  if (action === 'open') return screenFromPath(target)
  if (action === 'type') {
    if (same(target, 'Search')) return { screen: 'search', state: { ...state, query: secret ? HIDDEN : value ?? '' }, call: { service: 'search-service' } }
    if (screen === 'checkout' && same(target, FIELDS.card.label)) {
      return { screen, state: { ...state, fields: { ...state.fields, ...sampleFields(CARD), card: value ?? '' } }, typed: CARD }
    }
    const field = fieldNamed(screen === 'login' ? LOGIN_FIELDS : screen === 'checkout' ? CHECKOUT_FIELDS : [], target)
    return field ? { screen, state: { ...state, fields: { ...state.fields, [field]: value ?? '' } }, typed: [field] } : null
  }
  if (action !== 'click') return null
  const product = PRODUCTS.find(p => same(target, p.name))
  if (product) return { screen: 'product', state: { ...state, added: undefined, sku: product.sku } }
  if (same(target, 'Add to cart')) {
    const sku = state.sku ?? PRODUCTS[0].sku
    return { screen, state: { ...state, added: true, cart: [...(state.cart ?? []), { sku, qty: 1 }] } }
  }
  if (same(target, 'Cart') || same(target, 'View cart')) return { screen: 'cart', state: { ...state, added: undefined } }
  if (same(target, 'Checkout')) return { screen: 'checkout', state: { cart: state.cart, fields: sampleFields(DETAILS) }, call: { service: 'order-service' } }
  if (same(target, 'Pay now') && screen === 'checkout') return { screen: 'confirmed', state: { cart: state.cart }, call: PAY_CALL }
  if (same(target, 'Sign in')) return screen === 'login' ? { screen: 'account', state: { cart: state.cart, user: true } } : { screen: 'login', state: { cart: state.cart } }
  return null
}

// A page with the fields a step hid as so many bullets, which is how the shop
// draws a number, and with what it prints of them left out. It fills them in
// and prints them on pages of its own accord, long after they were typed.
function withoutHidden(state, hidden) {
  if (!hidden.size) return state
  const fields = state.fields && Object.fromEntries(Object.entries(state.fields).map(([name, v]) => [name, hidden.has(name) ? HIDDEN.length : v]))
  return { ...state, fields, ...(PRINTED.some(name => hidden.has(name)) ? { mask: { text: true } } : null) }
}

/** The address of a page of the shop's, a hidden search in it as it is written everywhere else. */
export const pageUrl = (screen, state) => shopUrl(screen, state).replace(encodeURIComponent(HIDDEN), HIDDEN)

const walks = new WeakMap()
/**
 * What the browser has in front of it after each step of a script that walks
 * the shop, `[{ screen, state, url, call }]`, `call` the service the step
 * waited for; null for a script on any other address, whose pages nobody here
 * can draw. No text a step hides is in any of it. Kept per list of steps, so a
 * page's picture is given the same object every time.
 */
export function shopWalk(steps) {
  if (walks.has(steps)) return walks.get(steps)
  let at = { screen: 'home', state: {} }
  const hidden = new Set()
  const walk = hostOf(firstAddress(steps)) !== SHOP_HOST ? null : steps.map(step => {
    const next = shopStep(at, step)
    if (step.secret) next?.typed?.forEach(name => hidden.add(name))
    if (next) at = { screen: next.screen, state: withoutHidden(next.state, hidden) }
    return { ...at, url: pageUrl(at.screen, at.state), call: next?.call ?? null }
  })
  walks.set(steps, walk)
  return walk
}

// ---------- When it runs, and what it finds ----------

// Seeds 21800 on. The phase is only where in the noise the payments are read:
// it was chosen for a run that fails about as often as the endpoint does and
// has just failed again.
const PAY_SEED = 21800
const PAY_PHASE = 47567656
const STEP_SEED = 21840
/** How long the browser waits for a page that never comes, in ms. */
const GIVE_UP_MS = 15000

/**
 * Whether a payment sent at `tSec` failed, and if so how: `{ code, afterMs }`,
 * or null. Drawn at the endpoint's own error rate in that minute, with the two
 * codes the storefront's Browser page records.
 */
export function paymentFailure(tSec) {
  const k = minuteBack(tSec) + PAY_PHASE
  if (noiseAt(PAY_SEED, k) * 100 >= readingAt(findEndpoint(PAY_CALL.service, PAY_CALL.endpoint).err, tSec)) return null
  return {
    code: noiseAt(PAY_SEED + 1, k) < 0.25 ? 503 : 500,
    // The wait for a connection the pool never hands out.
    afterMs: Math.round(1780 + noiseAt(PAY_SEED + 2, k) * 260),
  }
}

/**
 * A script as it was over one stretch of time, `{ from, to, def, seeded }`,
 * worked out once for all of its runs. The first is on the minute the script
 * was made, saved or resumed. A seed has run for longer than the history, so
 * its first is the one in force when the history starts. Both when a seed runs
 * and which location's turn it is are read off the clock and not counted back
 * from now, so a run has the same time and place whenever the page is loaded.
 */
function planOf({ from, to, def, seeded, id }) {
  const every = Math.max(MIN, def.every ?? MIN)
  const first = seeded ? from - ((from - id * MIN) % every) : from
  const locations = locationsOf(def)
  const address = firstAddress(def.steps)
  const host = hostOf(address)
  const walk = shopWalk(def.steps)
  return {
    from, to, every, first, address, host, walk, steps: def.steps,
    outages: outagesOf(host),
    pay: walk?.findIndex(s => s.call === PAY_CALL) ?? -1,
    locationAt: t => locations[Math.floor(t / every) % locations.length],
  }
}

// The step the run that ended at `tSec` stopped at and why, or null. Only two
// things stop one: the address, and the payment.
function failureOf(plan, tSec) {
  const location = plan.locationAt(tSec)
  const code = plan.outages.some(o => tSec >= o.from && tSec < o.to && o.location === location) ? null : answerAt(plan.address, tSec)
  if (code !== 200) return { index: 0, state: code == null ? 'down' : 'unhealthy', code, afterMs: code == null ? GIVE_UP_MS : null }
  const failed = plan.pay < 0 ? null : paymentFailure(tSec)
  return failed && { index: plan.pay, state: 'unhealthy', ...failed, ...PAY_CALL }
}
const stateOf = failure => failure?.state ?? 'up'

/** What each run of a stretch left the monitor as until the next one, `[{ state, start, end }]`, oldest first. */
export function scriptStates(stretch) {
  const plan = planOf(stretch)
  const out = []
  for (let t = plan.first; t < plan.to; t += plan.every) {
    out.push({ state: stateOf(failureOf(plan, t)), start: Math.max(t, plan.from), end: Math.min(plan.to, t + plan.every) })
  }
  return out
}

// How long each kind of step takes besides what it asks the shop for, and how
// many times it goes there and back.
const STEP_MS = { open: 620, click: 170, type: 60, waitFor: 40, expectUrl: 9, expectText: 14 }
const STEP_TRIPS = { open: 5, click: 2 }
const KEY_MS = 34
const CALLED = { 'search-service': 'GET /v1/search', 'order-service': 'POST /v1/order' }

// What one of the shop's services takes to answer, its incident included.
function callMs({ service, endpoint = CALLED[service] }, tSec) {
  const entry = findEndpoint(service, endpoint)
  return entry ? readingAt(entry.avg, tSec) : 0
}

function stepMs(plan, i, location, tSec, failure) {
  const { action, target, value } = plan.steps[i]
  const trip = roundTripMs(plan.host, location)
  if (failure?.index === i && failure.afterMs != null) return Math.round(failure.code == null ? failure.afterMs : failure.afterMs + trip * 2 + 90)
  const call = plan.walk?.[i].call
  const trips = (STEP_TRIPS[action] ?? 0) + (call && action === 'type' ? 1 : 0)
  const typing = action === 'type' ? String(value ?? '').length * KEY_MS : 0
  const served = action === 'open' ? ownMs(hostOf(target) || plan.host, tSec) : call ? callMs(call, tSec) : 0
  const jitter = 0.92 + noiseAt(STEP_SEED + LOCATION_IDS.indexOf(location) * 10 + (i % 10), Math.floor(tSec / MIN)) * 0.2
  return Math.max(1, Math.round((STEP_MS[action] + typing + trips * trip) * jitter + served))
}

function runAt(plan, tSec) {
  const location = plan.locationAt(tSec)
  const failure = failureOf(plan, tSec)
  const steps = plan.steps.map((step, i) => {
    const status = !failure || i < failure.index ? 'passed' : i === failure.index ? 'failed' : 'skipped'
    return { ...step, status, ms: status === 'skipped' ? null : stepMs(plan, i, location, tSec, failure), detail: status === 'failed' ? failure : null }
  })
  return {
    id: String(tSec), atSec: tSec, location, ok: !failure, state: stateOf(failure),
    durationMs: steps.reduce((sum, s) => sum + (s.ms ?? 0), 0),
    failedStep: failure ? failure.index + 1 : null,
    definition: plan.steps,
    steps,
  }
}

// When the runs of a stretch that ended in `[from, to)` did, oldest first.
function timesIn(plan, from, to) {
  const begin = Math.max(from, plan.from)
  const out = []
  for (let t = plan.first + Math.max(0, Math.ceil((begin - plan.first) / plan.every)) * plan.every; t < Math.min(to, plan.to); t += plan.every) out.push(t)
  return out
}

/** The runs of a stretch that ended in `[from, to)`, oldest first, in full. */
export function scriptRunsIn(stretch, from, to) {
  const plan = planOf(stretch)
  return timesIn(plan, from, to).map(t => runAt(plan, t))
}

/** What the failed ones among them left the monitor as, `['unhealthy', …]`: enough to count them by, for a week of runs. */
export function scriptFailuresIn(stretch, from, to) {
  const plan = planOf(stretch)
  return timesIn(plan, from, to).map(t => stateOf(failureOf(plan, t))).filter(state => state !== 'up')
}
