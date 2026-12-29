// One recorded session, second by second: what its plan (replayScripts.js) looks
// like when it is played.
//
// The recording is of the shop in components/shared/shop, so a screen, its state
// and the places a cursor can land are that module's: this one says what the
// shopper did, and shopLayout says where on the page that is. Every click lands
// on the part it names, scrolled to first if it was out of sight.
//
// `filmOf` gives a replay these, all in ms from the recording's start:
//
//   viewport   'desktop' | 'mobile', ShopScreen's name for the size recorded
//              (a tablet gets the wide page), and `size` that in pixels
//   touch      whether it was fingers: a cursor between taps means nothing
//   events     [{ atMs, kind, label, title, url, page, … }], in order
//     kind     'page' | 'click' | 'call' | 'error' | 'action' | 'log'
//     label    production's word: Page, Click, Failed, Error, Action, Log; ours
//              are Slow (a call that worked but took a second or more) and Call
//              (a quick one, listed only when it is the trace that was kept)
//     title    the address opened, the part pressed, the call or the error
//     url      the page it happened on; `page` counts pages from 0
//     calls    are timed when their answer came: `beganAtMs` is when they were
//              sent, `durationMs` how long they took, `status` the HTTP code
//     traceId  on the one event whose trace was kept, else null. A call without
//              one says why in `traceNote`
//   frames     [{ atMs, screen, state, url }]: what ShopScreen draws, from then on
//   scroll     [{ atMs, y, untilMs }], and cursor [{ atMs, x, y }]
//   presses    [{ atMs, target }], the clicks as the page felt them
//   idle       [{ fromMs, toMs }], stretches with nothing moving: Skip inactive
//   marks      [{ atMs, kind, tone, label, title, eventIndex }] for the timeline:
//              kind 'error' | 'failed' | 'slow' | 'action'; tone 'critical' |
//              'warning'
//   masked     [{ atMs, kind, label, name, url }], what the recording hid, at its
//              first moment on each page: kind 'field' | 'text' | 'blocked'
//   maskedCount { field, text, blocked, total }
//   cart       [{ sku, name, qty, cents }] at its fullest, `cartCents` its total
//   openAtMs   where a player opens with no moment given: up to five seconds
//              before the first failure, or the start
//
// `frameAt(replay, ms)` is the picture at a moment, the same whether it was
// reached by playing or by a jump. `secondAfter(ms)` is where to go to see what an
// event did.

import { noiseAt, sampleAt, minuteInstant } from './timeWindow'
import { browserProfiles } from './browser'
import {
  FILM_SALT, PAGES, PAY_AT, PAY_LEAD_MS, REPLAY_APP, callTitle, crossRowOf, errorTitle, throwsWithPay, thrownOn,
} from './replayScripts'
import {
  SHOP_VIEWPORTS, layoutOf, maskedOf, scrollToShow, targetsOf,
} from '@/components/shared/shop/shopLayout'
import {
  ORDER_STEPS, SHOP_ORIGIN, cartTotals, categoryLabel, orderStep, ordersOf, productForSku, searchProducts, shopPath, toneLabel,
} from '@/components/shared/shop/shopCatalogue'

/* ---- what the shopper is like ---- */

// What people look for, by how often (out of 1). The shop has each of them.
const SEARCHES = [
  [0.4, 'headphones'], [0.12, 'running shoes'], [0.1, 'backpack'], [0.1, 'jacket'], [0.08, 'coffee'], [0.07, 'lamp'],
  [0.07, 'mugs'], [0.06, 'watch'],
]
const SALT = {
  search: FILM_SALT, tone: FILM_SALT + 2, known: FILM_SALT + 3, typed: FILM_SALT + 4,
  order: FILM_SALT + 10, card: FILM_SALT + 20, land: FILM_SALT + 40, gap: FILM_SALT + 60, call: FILM_SALT + 70,
}

/** What a session types into the shop's search first. */
export function searchOf(plan) {
  let left = noiseAt(plan.seed, SALT.search)
  return (SEARCHES.find(([share]) => (left -= share) < 0) ?? SEARCHES[0])[1]
}

const SLOW_CALL_MS = 1000
// A click opens the next page this long after it, and whatever else it does shows
// sooner. An answer to a call shows as it comes.
const TURN_MS = 260

/**
 * The first whole second by which the page has answered something that happened
 * at `ms`: what an event is gone to at, in the player and from its trace, so that
 * the address can hold the moment and the page already shows what it did.
 */
export const secondAfter = ms => Math.ceil((ms + TURN_MS) / 1000) * 1000

// No movement, typing or press for this long is time away from the page.
const IDLE_MS = 10000
// Everything the agent is set to hide (replayConfig.js): typed text, the parts
// the shop marks private, and the card provider's frame.
const HIDDEN = true

const PAY = 'pay'
// Why a failed or slow call has no trace to open.
const NOT_KEPT = 'No trace kept: one is kept from each session'

/* ---- drawing one ---- */

/** The whole film of a session, from its first page to its last, before a late start is cut off it. */
function shoot(plan, facts, user) {
  const { script, seed, dwell, row } = plan
  const { path, pay } = script
  const viewport = facts.client.device === 'mobile' ? 'mobile' : 'desktop'
  const touch = facts.client.device !== 'desktop'
  const draw = salt => noiseAt(seed, salt)

  const events = []
  const frames = []
  const scroll = []
  const cursor = []
  const presses = []
  // Spans in which something moved, for the idle stretches between them.
  const busy = []

  let screen = 'home'
  let state = {}
  let url = ''
  let page = 0
  let lands = 0
  let fullest = []

  const show = (atMs, patch) => {
    state = { ...state, ...patch }
    frames.push({ atMs, screen, state, url })
    if (state.cart?.length >= fullest.length && state.cart.length) fullest = state.cart
  }
  const log = (atMs, kind, label, title, more) => events.push({ atMs, kind, label, title, url, page, traceId: null, ...more })

  /* moving about a page */

  const boxOf = name => targetsOf(screen, state, viewport)[name]
  const here = name => Boolean(boxOf(name))
  const scrollTo = (from, to, y) => {
    if (y === (state.scrollY ?? 0)) return
    scroll.push({ atMs: from, y, untilMs: to })
    busy.push([from, to])
    // Where the page is once it has stopped, for the parts pressed next.
    state = { ...state, scrollY: y }
  }
  // The cursor sets off when it has to and arrives when it is told to.
  const moveTo = (from, at, spot) => {
    const last = cursor.at(-1)
    if (last) {
      const far = Math.hypot(spot.x - last.x, spot.y - last.y)
      const start = Math.max(from, last.atMs, at - Math.min(900, 220 + far * 0.7))
      if (start > last.atMs) cursor.push({ atMs: start, x: last.x, y: last.y })
      busy.push([start, at])
    }
    cursor.push({ atMs: Math.max(at, last?.atMs ?? 0), ...spot })
  }
  // Somewhere on a part, never its very edge.
  const spotOn = box => {
    const u = 0.32 + 0.36 * draw(SALT.land + (lands % 20))
    const v = 0.35 + 0.3 * draw(SALT.land + ((lands + 7) % 20))
    lands++
    return { x: Math.round(box.x + box.w * u), y: Math.round(box.y + box.h * v) }
  }

  /** Presses a part at `at`, coming to it from `from`. */
  const press = (from, at, target, title) => {
    const y = scrollToShow(screen, state, viewport, target)
    const free = at - from
    if (y !== (state.scrollY ?? 0)) scrollTo(from, from + Math.min(700, free * 0.45), y)
    moveTo(from, at - Math.min(90, free * 0.1), spotOn(boxOf(target)))
    presses.push({ atMs: at, target })
    busy.push([at, at])
    log(at, 'click', 'Click', title)
  }

  /* calls and errors */

  const { ajax } = callProfiles()
  const callMs = (endpoint, atMs, k) => {
    const sec = Math.floor((facts.timeMs - plan.anchorAt + atMs) / 1000)
    const usual = sampleAt(ajax.get(endpoint).avg, minuteInstant(sec - (((sec % 60) + 60) % 60)))
    return Math.max(20, Math.round(usual * 0.6 * 2.5 ** draw(SALT.call + (k % 20))))
  }
  const answered = (beganAtMs, r, durationMs, anchor) => {
    const status = String(r.code)
    const label = r.regime !== 'ok' ? 'Failed' : durationMs >= SLOW_CALL_MS ? 'Slow' : 'Call'
    log(beganAtMs + durationMs, 'call', label, callTitle(r.endpoint), {
      beganAtMs, durationMs, status, traceId: anchor ? facts.traceId : null, traceNote: anchor ? null : NOT_KEPT,
    })
  }
  const threw = (atMs, r, anchor) => log(atMs, 'error', 'Error', errorTitle(r), { traceId: anchor ? facts.traceId : null })

  /* the pages */

  let cart = []
  let query = searchOf(plan)
  let searches = 0
  let shown = null
  // The one page whose address is the kept trace's: the page is of what that
  // address names, and so is what is pressed to get there.
  const { visit } = plan
  const { userId, orderId, trackingId, sku } = facts.params

  // Which of the orders listed on page `i` is pressed. One that is not delivered
  // yet can only be the newest.
  const orderIds = ordersOf(userId)
  const picked = i => (path[visit] === 'R' && i + 1 === visit && orderStep(orderId) < ORDER_STEPS.length - 1
    ? 0
    : Math.floor(draw(SALT.order + i) * orderIds.length))
  if (path[visit] === 'R') orderIds[picked(visit - 1)] = orderId
  let placed = null

  // A session whose trace is a product's page looks for that product, and finds
  // it on the page before whatever that one is about.
  const wanted = path[visit] === 'P' ? productForSku(sku) : null
  if (wanted && !searchProducts(query).includes(wanted)) query = wanted.category

  const opened = (letter, i) => {
    const base = { mask: HIDDEN, user, cart, scrollY: 0, ...(wanted && i + 1 === visit ? { also: wanted.sku } : {}) }
    // An order's page lists the order, which a cart would stand in for.
    const { cart: _, ...noCart } = base
    if (PAGES[letter].category) return ['search', { ...base, category: PAGES[letter].category }]
    switch (letter) {
      case 'S': return ['search', { ...base, query }]
      case 'P': return ['product', { ...base, sku: i === visit ? sku : shown }]
      case 'C': return ['cart', base]
      case 'K': return ['checkout', { ...base, fields: knownFields() }]
      case 'D': return ['confirmed', { ...base, orderId, userId }]
      case 'O': return ['orders', { ...base, orders: orderIds, placed, userId }]
      case 'R': return ['order', { ...noCart, orderId: orderIds[picked(i - 1)], userId }]
      case 'T': return ['order', { ...noCart, trackingId, userId }]
      case 'W': return ['account', { ...base, userId }]
      default: return ['home', base]
    }
  }
  // Lengths, not text: what was typed never left the browser. A customer the
  // shop knows finds the address filled in.
  const CONTACT = ['email', 'name', 'address', 'city', 'postcode']
  const lengthOf = (name, k) => (name === 'postcode' ? 5 : { email: 19, name: 9, address: 13, city: 6 }[name] + Math.floor(draw(SALT.typed + k) * 7))
  const known = Boolean(row.variant) || draw(SALT.known) < 0.45
  const knownFields = () => Object.fromEntries((known ? CONTACT : ['email']).map((n, k) => [n, lengthOf(n, k)]))

  /** What is done on a page, in turn: `[usual ms, run(from, to)]`, or a fixed length for time away. */
  const beatsFor = (letter, i) => {
    const beats = []
    const next = path[i + 1]
    const look = ms => beats.push([ms, () => {}])
    // A part is named as it is come to: what a page lists can change under it.
    const nameOf = target => (typeof target === 'function' ? target() : target)
    // A glance: the cursor drifts to what is being read.
    const glance = (ms, target) => beats.push([ms, (from, to) => {
      const name = nameOf(target)
      if (!touch && here(name)) moveTo(from, from + (to - from) * 0.6, spotOn(boxOf(name)))
    }])
    const scrolls = (ms, y) => beats.push([ms, (from, to) => {
      const { maxScroll } = layoutOf(screen, state, viewport)
      scrollTo(from, from + Math.min(900, (to - from) * 0.7), Math.min(maxScroll, y))
    }])
    const click = (ms, target, title, then) => beats.push([ms, (from, to) => {
      const name = nameOf(target)
      if (!name || !here(name)) return
      press(from, to, name, typeof title === 'function' ? title(name) : title)
      then?.(to, name)
    }])
    const typeInto = (ms, field, length) => beats.push([ms, (from, to) => {
      const steps = Math.ceil(length / 2)
      for (let k = 1; k <= steps; k++) {
        show(Math.round(from + ((to - from) * 0.9 * k) / steps), { focus: field, fields: { ...state.fields, [field]: Math.min(length, k * 2) } })
      }
      busy.push([from, to])
    }])

    const card = () => {
      if (state.also) return `product-${state.also}`
      const names = Object.keys(targetsOf(screen, state, viewport)).filter(n => n.startsWith('product-'))
      // Whoever searched for something goes on comparing that.
      const alike = searches ? names.filter(n => searchProducts(query).includes(productForSku(n.slice(8)))) : []
      const from = alike.length ? alike : names
      return from[Math.floor(draw(SALT.card + i) * Math.min(from.length, 4))]
    }
    // Off to the next page, by the part of this one that leads there. A phone's
    // page has fewer of them; without one, the shopper used the browser's Back.
    const toProduct = () => click(1600, card, n => productForSku(n.slice(8)).name, (_, n) => { shown = n.slice(8) })
    const search = () => {
      click(1100, 'search', 'Search the shop', at => show(at + 40, { focus: 'search', query: '' }))
      beats.push([1500, (from, to) => {
        if (searches++) query = searchProducts(query).length > 3 ? 'speaker' : 'headphones'
        for (let k = 1; k <= query.length; k++) show(Math.round(from + ((to - from) * 0.9 * k) / query.length), { query: query.slice(0, k) })
        busy.push([from, to])
      }])
      click(700, 'searchGo', 'Search')
    }
    const toDepartment = d => click(1300, `category-${PAGES[d].category}`, categoryLabel(PAGES[d].category))
    const addToCart = () => {
      const product = productForSku(shown)
      if (product.sizes) {
        const size = product.sizes[Math.floor(draw(SALT.tone) * product.sizes.length)]
        click(1500, `size-${size}`, `Size ${size}`, at => show(at + 40, { size }))
      }
      click(1700, 'addToCart', 'Add to cart', at => {
        cart = cart.some(l => l.sku === product.sku) ? cart : [...cart, { sku: product.sku, qty: 1, ...(state.tone ? { tone: state.tone } : {}) }]
        show(at + 180, { cart, added: true })
      })
    }
    const go = () => {
      if (!next) return
      if (PAGES[next].category) { toDepartment(next); return }
      switch (next) {
        case 'H': click(1200, 'logo', 'Cubedemo Shop'); break
        case 'S': search(); break
        case 'P': toProduct(); break
        case 'C':
          if (letter === 'K') { look(600); break }
          if (letter === 'P') { addToCart(); click(1600, 'viewCart', 'View cart') } else click(1200, 'cart', 'Cart')
          break
        case 'K': click(1500, 'checkout', 'Checkout'); break
        case 'O': click(1300, letter === 'R' || letter === 'T' ? 'nav-orders' : 'account', letter === 'R' || letter === 'T' ? 'Orders' : 'Account'); break
        case 'W': click(1300, 'account', 'Account'); break
        case 'R': click(1500, `order-${picked(i)}`, orderIds[picked(i)]); break
        case 'T': click(1500, letter === 'R' ? 'track' : `order-${picked(i)}`, letter === 'R' ? 'Track parcel' : orderIds[picked(i)]); break
        default: look(600)
      }
    }

    look(700)
    switch (letter) {
      case 'P': {
        const product = productForSku(shown)
        glance(1500, 'picture')
        // A last page only looked at has no click: the list says what a session
        // ended on, and that is what it ended on.
        if (next || plan.ending) {
          if (viewport === 'desktop') click(1700, 'thumb-1', 'Second picture', at => show(at + 40, { view: 1 }))
          const tone = product.tones[1]
          if (tone && draw(SALT.tone + i) < 0.7) click(1800, `tone-${tone}`, `Colour ${toneLabel(tone)}`, at => show(at + 40, { tone }))
        }
        if (next === 'P' || !next) scrolls(1300, 420)
        else if (next === 'W') click(1500, 'save', 'Save for later', at => show(at + 60, { saved: true }))
        break
      }
      case 'H': glance(1500, 'hero'); if (next !== 'S') scrolls(1400, 260); break
      case 'C': glance(1800, 'qtyPlus-0'); break
      case 'O': glance(1600, 'order-1'); break
      case 'R': glance(1600, 'track'); break
      case 'D': glance(1600, 'viewOrder'); break
      default: glance(1500, card); scrolls(1500, 240 + Math.round(200 * draw(SALT.gap + i))); look(1200)
    }
    if (i === plan.idleAt) beats.push([0, () => {}, plan.idleMs])
    if (next) { look(900); go() } else {
      look(1500)
      if (plan.ending) {
        const [, title, target] = plan.ending
        click(1600, target, title, at => {
          if (target === 'addToCart') { cart = [...cart, { sku: shown, qty: 1 }]; show(at + 180, { cart, added: true }) }
          if (target === 'save') show(at + 60, { saved: true })
          if (target === 'remove-0') { cart = cart.slice(1); show(at + 120, { cart }) }
          if (target === 'search') show(at + 40, { focus: 'search' })
        })
      }
      look(2600)
    }

    if (letter !== 'K') return beats
    // The checkout: the address, unless the shop has it, then the card, whose
    // frame is the provider's own and is not recorded: only the click into it.
    beats.length = 0
    look(1500)
    // Left as it was opened, when that is how the session ends.
    if (!known && (pay !== 'none' || plan.ending)) {
      CONTACT.slice(1).forEach((name, k) => {
        // One click, and Tab from field to field.
        if (!k) click(1100, 'name', 'Full name', at => show(at + 40, { focus: 'name' }))
        typeInto(1500, name, lengthOf(name, k + 1))
      })
    } else glance(1800, 'address')
    if (i === plan.idleAt) beats.push([0, () => {}, plan.idleMs])
    if (pay === 'none') {
      look(1700)
      if (plan.ending) click(1500, plan.ending[2], plan.ending[1], at => show(at + 40, { focus: plan.ending[2] }))
      look(2600)
      return beats
    }
    click(1500, 'cardFrame', 'Card details', at => show(at + 40, { focus: 'card' }))
    look(2600)
    glance(1100, PAY)
    return beats
  }

  /** The beats of a page, fitted into its time. A call it lost at `failedAt` shows on it from then on. */
  const run = (beats, from, to, failedAt = null) => {
    let lost = failedAt
    const fixed = beats.reduce((a, b) => a + (b[2] ?? 0), 0)
    const usual = beats.reduce((a, b) => a + b[0], 0)
    const scale = usual ? (to - from - fixed) / usual : 0
    let at = from
    for (const [ms, act, away] of beats) {
      const end = at + (away ?? ms * scale)
      // Before the shopper acts on a page that has changed by then.
      if (lost != null && lost <= end) { show(lost, { failed: true, waiting: false }); lost = null }
      act(Math.round(at), Math.round(end))
      at = end
    }
  }

  /** Pay now, however often, from `payAt` to the end of the page. */
  const paying = (payAt, end) => {
    const isAnchor = row.side === 'client' && (pay === 'ok' ? row.regime === 'ok' : true) || Boolean(row.variant)
    const failsAs = row.variant ? { endpoint: facts.call.endpoint, code: facts.call.code, regime: 'incident' } : row
    const paysAs = { endpoint: row.side === 'client' && row.regime === 'ok' && isPay(row) ? row.endpoint : PAY_POST, code: '200', regime: 'ok' }
    const goThrough = at => {
      const anchor = isAnchor && pay === 'ok' && isPay(row)
      const ms = anchor ? facts.call.ms : Math.min(callMs(paysAs.endpoint, at, 9), PAY_LEAD_MS - 300)
      show(at, { paying: true, failed: false, focus: null, payAt: at })
      busy.push([at, at + ms])
      // A quick payment is not an event: the page it leads to says it worked.
      if (anchor || ms >= SLOW_CALL_MS) answered(at, paysAs, ms, anchor)
    }
    if (pay === 'ok') { press(payAt - 900, payAt - 40, PAY, 'Pay now'); goThrough(payAt); return }

    const room = (pay === 'retry' ? end - PAY_LEAD_MS - 1800 : end - 4200) - payAt
    const gap = Math.min(9500, room / plan.tries)
    for (let k = 0; k < plan.tries; k++) {
      const at = Math.round(payAt + k * gap)
      const ms = k ? Math.min(callMs(failsAs.endpoint, at, k), 1700) : facts.call.ms
      if (!k) press(at - 900, at - 40, PAY, 'Pay now')
      else {
        // It did nothing the last time, so it is pressed until something happens.
        const times = 3 + Math.floor(3 * draw(SALT.gap + 10 + k))
        press(at - 1000, at - 40, PAY, 'Pay now')
        for (let j = 1; j < times; j++) {
          const t = at - 40 + j * 210
          presses.push({ atMs: t, target: PAY })
          log(t, 'click', 'Click', 'Pay now')
        }
        log(at - 40 + (times - 1) * 210 + 20, 'action', 'Action', 'rage click: Pay now')
      }
      show(at, { paying: true, failed: false, focus: null, payAt: at })
      busy.push([at, at + ms])
      // The rage clicks of a try are over before its answer comes.
      const back = at + Math.max(ms, k ? 1150 : 0)
      answered(back - ms, failsAs, ms, !k)
      show(back, { paying: false, failed: true, payAt: null })
      if (throwsWithPay(row)) {
        log(back + 4, 'log', 'Log', `payment failed: ${failsAs.code}`, { level: 'error' })
        threw(back + 8, thrownOn('pay')[0], false)
      }
    }
    if (pay === 'retry') {
      const at = Math.round(end - PAY_LEAD_MS)
      press(at - 1200, at - 40, PAY, 'Pay now')
      goThrough(at)
    } else if (plan.ending && path.at(-1) === 'K') {
      press(end - 3000, end - 1900, plan.ending[2], plan.ending[1])
      show(end - 1860, { focus: 'card' })
    }
  }

  /** The errors of a page that has them, from its anchor on. Gives back when it first lost a call, or null. */
  const troubles = (from, to) => {
    if (row.regime === 'ok') {
      // A quick call or a page that loaded: worth an event because it was kept.
      if (row.side === 'client' && !isPay(row)) answered(plan.anchorAt, row, facts.call.ms, true)
      return null
    }
    if (isPay(row) || row.variant) return null
    let lost = null
    const cross = crossRowOf(plan)
    const many = plan.js + plan.failed
    const first = plan.anchorAt + (row.side === 'client' ? facts.call.ms : facts.loadMs)
    // The last page may end on a click, which comes after them.
    const until = Math.max(first + 200, from + (to - from) * 0.62)
    for (let k = 0; k < many; k++) {
      const r = k && k <= plan.cross ? cross : row
      const at = Math.round(first + ((until - first) * k) / many)
      if (r.side === 'server') threw(at, r, !k)
      else {
        const ms = k ? Math.min(callMs(r.endpoint, at, k), at - from) : facts.call.ms
        answered(at - ms, r, ms, !k)
        lost ??= at
      }
    }
    return lost
  }

  let from = 0
  Array.from(path).forEach((letter, i) => {
    const end = from + dwell[i] + (i === plan.idleAt ? plan.idleMs : 0)
    if (letter === 'O' && path[i - 1] === 'D') { placed = { id: orderId, lines: cart }; cart = [] }
    if (letter === 'P') shown = i === visit ? wanted.sku : shown ?? searchProducts(query)[0].sku
    const [nextScreen, fresh] = opened(letter, i)
    screen = nextScreen
    state = {}
    url = SHOP_ORIGIN + shopPath(screen, fresh)
    page = i
    scroll.push({ atMs: from, y: 0, untilMs: from })
    // The checkout's lost calls are asked for behind the form, and change nothing
    // on it. A search that never answered has listed nothing yet.
    const lost = i === visit ? troubles(from, end) : null
    const failedAt = letter === 'K' ? null : lost
    const waiting = letter === 'S' && failedAt != null && row.side === 'client'
    show(from, waiting ? { ...fresh, waiting } : fresh)
    const loaded = i === visit && row.side === 'server' && row.regime === 'ok'
    log(from, 'page', 'Page', url.slice(SHOP_ORIGIN.length), {
      route: PAGES[letter].route,
      durationMs: i === visit ? facts.loadMs : null,
      traceId: loaded ? facts.traceId : null,
    })
    if (!cursor.length) cursor.push({ atMs: 0, ...entryPoint(viewport, draw(SALT.land)) })
    if (letter === 'K' && pay !== 'none') {
      const payAt = row.variant
        ? from + facts.callAtMs
        : pay === 'ok' ? end - PAY_LEAD_MS : from + (i === plan.idleAt ? plan.idleMs : 0) + Math.round(dwell[i] * PAY_AT)
      // A trace that begins with the page pays at once: nothing is left to fill in.
      if (!row.variant) run(beatsFor(letter, i), from, payAt - 1000)
      paying(payAt, row.variant ? Math.min(end, from + dwell[i]) : end)
    } else {
      run(beatsFor(letter, i), from, path[i + 1] ? end - TURN_MS : end, failedAt)
    }
    from = end
  })

  events.sort((a, b) => a.atMs - b.atMs)
  frames.sort((a, b) => a.atMs - b.atMs)
  scroll.sort((a, b) => a.atMs - b.atMs)
  return { events, frames, scroll, cursor, presses, busy, viewport, touch, fullest, lengthMs: from }
}

const PAY_POST = 'POST payment.cubedemo.com:443/v1/payments'
const isPay = row => /^POST (payment|order)\./.test(row.endpoint)

let PROFILES = null
function callProfiles() {
  PROFILES ??= { ajax: new Map(browserProfiles(REPLAY_APP).ajax.map(c => [c.endpoint, c])) }
  return PROFILES
}

// Where the cursor is when a recording begins: somewhere in the middle, as if
// the shopper had just come from another page.
function entryPoint(viewport, u) {
  const { w, h } = SHOP_VIEWPORTS[viewport]
  return { x: Math.round(w * (0.35 + 0.3 * u)), y: Math.round(h * (0.55 + 0.2 * u)) }
}

/* ---- the finished replay ---- */

/** The last entry at or before `ms`, or -1. `at` reads an entry's time. */
function indexAt(list, ms) {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].atMs <= ms) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

// A recording from the first error on begins at that moment, on the page as it
// was, so what came before is folded into its first frame.
function cutFrom(film, t0) {
  if (!t0) return film
  const later = (list, more = x => x) => {
    const i = indexAt(list, t0)
    const rest = list.slice(i + 1).map(x => more({ ...x, atMs: x.atMs - t0 }))
    return i >= 0 ? [more({ ...list[i], atMs: 0 }), ...rest] : rest
  }
  const { page, url } = film.events[indexAt(film.events, t0)]
  const events = film.events.filter(e => e.atMs >= t0).map(e => ({
    ...e, atMs: e.atMs - t0, page: e.page - page, ...(e.beganAtMs == null ? {} : { beganAtMs: Math.max(0, e.beganAtMs - t0) }),
  }))
  // What was on screen when it began, unless that is a page just opened.
  if (events[0]?.kind !== 'page' || events[0].atMs > 0) {
    const opened = film.events.filter(e => e.kind === 'page' && e.atMs <= t0).at(-1)
    events.unshift({ ...opened, atMs: 0, page: 0, url, durationMs: null, traceId: null })
  }
  return {
    ...film,
    events,
    frames: later(film.frames, f => (f.state.payAt == null ? f : { ...f, state: { ...f.state, payAt: f.state.payAt - t0 } })),
    scroll: later(film.scroll, s => ({ ...s, untilMs: Math.max(0, s.untilMs - t0) })),
    cursor: later(film.cursor),
    presses: film.presses.filter(p => p.atMs >= t0).map(p => ({ ...p, atMs: p.atMs - t0 })),
    busy: film.busy.map(([a, b]) => [a - t0, b - t0]).filter(([, b]) => b >= 0),
    lengthMs: film.lengthMs - t0,
  }
}

function idleOf({ busy, events, lengthMs }) {
  const spans = [...busy, ...events.map(e => [e.atMs, e.atMs])].sort((a, b) => a[0] - b[0])
  const idle = []
  let until = 0
  for (const [a, b] of [...spans, [lengthMs, lengthMs]]) {
    // Half a second kept at either end, so a skip never lands on the next move.
    if (a - until > IDLE_MS) idle.push({ fromMs: Math.round(until + 500), toMs: Math.round(a - 500) })
    until = Math.max(until, b)
  }
  return idle
}

const MARKS = {
  Error: { kind: 'error', tone: 'critical' },
  Failed: { kind: 'failed', tone: 'critical' },
  Slow: { kind: 'slow', tone: 'warning' },
  Action: { kind: 'action', tone: 'warning' },
}

// A page's hidden parts at the first moment each is there: a field once
// something has been typed into it, the rest as the page opens.
function maskedIn({ frames, events, viewport }) {
  const pages = events.filter(e => e.kind === 'page')
  const seen = new Set()
  const out = []
  let last = null
  for (const f of frames) {
    if (last && f.screen === last.screen && f.url === last.url && f.state.fields === last.state.fields && f.state.cart === last.state.cart) continue
    last = f
    const page = Math.max(0, indexAt(pages, f.atMs))
    for (const m of maskedOf(f.screen, { ...f.state, scrollY: 0 }, viewport)) {
      const key = `${page}|${m.name}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ atMs: f.atMs, kind: m.kind, label: m.label, name: m.name, url: f.url })
    }
  }
  return out
}

const LEAD_IN_MS = 5000

/** Everything a player needs that the plan does not already say. See the top of the file. */
export function filmOf(plan, facts, user) {
  const film = cutFrom(shoot(plan, facts, user), plan.late ? plan.anchorAt : 0)
  const { events, frames, scroll, cursor, presses, viewport, touch, fullest } = film
  const masked = maskedIn(film)
  const of = kind => masked.filter(m => m.kind === kind).length
  const marks = events.flatMap((e, eventIndex) => (MARKS[e.label] ? [{ ...MARKS[e.label], atMs: e.atMs, label: e.label, title: e.title, eventIndex }] : []))
  const idle = idleOf(film)
  const failure = marks.find(m => m.tone === 'critical')
  const lead = failure ? Math.max(0, failure.atMs - LEAD_IN_MS) : 0
  return {
    viewport,
    size: SHOP_VIEWPORTS[viewport],
    touch,
    events,
    frames,
    scroll,
    cursor,
    presses,
    idle,
    marks,
    masked,
    maskedCount: { field: of('field'), text: of('text'), blocked: of('blocked'), total: masked.length },
    cart: fullest.map(l => ({ sku: l.sku, name: productForSku(l.sku).name, qty: l.qty, cents: productForSku(l.sku).cents * l.qty })),
    cartCents: cartTotals(fullest).total,
    // Never in a stretch that Skip inactive would leave at once.
    openAtMs: idle.find(x => x.fromMs <= lead && lead < x.toMs)?.toMs ?? lead,
  }
}

/* ---- a moment ---- */

// Slow at both ends, as a hand and a page are.
const ease = t => t * t * (3 - 2 * t)
const between = (a, b, t) => a + (b - a) * ease(t)

function scrollAt(scroll, ms) {
  const i = indexAt(scroll, ms)
  if (i < 0) return 0
  const { atMs, y, untilMs } = scroll[i]
  if (ms >= untilMs || !i) return y
  return Math.round(between(scroll[i - 1].y, y, (ms - atMs) / (untilMs - atMs)))
}

function cursorAt(cursor, ms) {
  const i = Math.max(0, indexAt(cursor, ms))
  const a = cursor[i]
  const b = cursor[i + 1]
  if (!b || b.atMs <= a.atMs || ms <= a.atMs) return { x: a.x, y: a.y }
  const t = (ms - a.atMs) / (b.atMs - a.atMs)
  return { x: Math.round(between(a.x, b.x, t)), y: Math.round(between(a.y, b.y, t)) }
}

const PRESSED_MS = 160
// A replay's last picture: the shop's page is drawn again only when its state is
// another object, and a playing cursor asks sixty times a second.
const LAST = new WeakMap()

/**
 * What the recording shows at `ms`: `screen` and `state` for ShopScreen (scroll,
 * a held button and a payment's spinner included), the address, the cursor, how
 * long ago the last click was (null before the first) and the last event so far.
 */
export function frameAt(replay, ms) {
  const at = Math.min(Math.max(0, ms), replay.lengthMs)
  const frame = replay.frames[Math.max(0, indexAt(replay.frames, at))]
  const scrollY = scrollAt(replay.scroll, at)
  const press = replay.presses[indexAt(replay.presses, at)]
  const click = press ? at - press.atMs : null
  const pressed = press && click < PRESSED_MS ? press.target : null
  const { payAt, ...rest } = frame.state
  const spinMs = frame.state.paying ? Math.max(0, Math.round(at - payAt)) : null
  let last = LAST.get(replay)
  if (!last || last.frame !== frame || last.scrollY !== scrollY || last.pressed !== pressed || last.spinMs !== spinMs) {
    const state = { ...rest, scrollY, ...(pressed ? { pressed } : {}), ...(spinMs == null ? {} : { spinMs }) }
    last = { frame, scrollY, pressed, spinMs, state }
    LAST.set(replay, last)
  }
  return {
    screen: frame.screen,
    state: last.state,
    scrollY,
    url: frame.url,
    cursor: cursorAt(replay.cursor, at),
    click,
    eventIndex: indexAt(replay.events, at),
  }
}
