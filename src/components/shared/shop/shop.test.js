// The recorded storefront: the picture and the boxes handed out for it are one
// layout, so a replay's cursor lands on what is drawn; nothing in the picture
// can be focused; what a recording hides is not in it; and an address in the
// frame has a page. Server-rendered: the boxes are read off the markup.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import {
  BrowserFrame, CATEGORIES, CHECKOUT_FIELDS, FIELDS, LOGIN_FIELDS, PRODUCTS, SHOP_SCREENS, SHOP_VIEWPORTS, ScaledStage, ShopScreen,
  cartTotals, describeScreen, layoutOf, maskedOf, money, orderStep, ordersOf, productForSku, sampleFields, screenFromPath, scrollToShow, searchProducts, shopPath, shopUrl, stageFit, targetsOf,
} from './index'
import { browserEndpointOptions, browserTraceRows, browserTracesForWindow } from '@/data/browser'
import { REFERENCE_WINDOW } from '@/data/timeWindow'

const cart = [{ sku: 'SKU-61299', qty: 1, tone: 'clay' }, { sku: 'SKU-20417', qty: 2, size: '9' }]
const typed = sampleFields(CHECKOUT_FIELDS)
const signIn = sampleFields(LOGIN_FIELDS)

// Every page, in every state it has.
const STATES = {
  home: [{}, { query: 'headph', focus: 'search' }, { scrollY: 300 }, { user: 'cus_7f31c2a9', cart }, { added: true, cart }],
  search: [{ query: 'headphones' }, { query: 'running shoes' }, { query: 'yoga mat' }, { query: '' }, ...CATEGORIES.map(c => ({ category: c.id })), { category: 'home', scrollY: 9999 },
    { query: 'headphones', waiting: true }, { query: 'headphones', failed: true }, { query: 'backpack', also: 'SKU-61299' }, { query: 'headphones', also: 'SKU-61299' }, { category: 'footwear', also: 'SKU-18449' }],
  product: [{}, ...PRODUCTS.map(p => ({ sku: p.sku })), { sku: 'SKU-20417', size: '9', tone: 'sky', view: 2, saved: true }, { sku: 'SKU-61299', added: true, cart }, { sku: 'SKU-48213', scrollY: 200, pressed: 'addToCart' }],
  cart: [{}, { cart }, { cart: [] }, { cart: PRODUCTS.slice(0, 6).map(p => ({ sku: p.sku, qty: 1 })) }],
  checkout: [
    {}, { cart, fields: typed, focus: 'cvc' }, { cart, fields: typed, mask: true }, { cart, fields: { email: 24, card: 19 } }, { cart, fields: typed, mask: { fields: true } },
    { cart, fields: typed, mask: true, paying: true, spinMs: 1200 }, { cart, fields: typed, mask: true, failed: true }, { cart: [...cart, ...cart.map(l => ({ ...l, qty: 3 })), cart[0]], failed: true },
  ],
  confirmed: [{}, { cart, orderId: 'ord_5be0217c' }, { cart, mask: true }],
  orders: [{}, { userId: 'usr_4b7e19' }, { userId: 'usr_4b7e19', failed: true }, { userId: 'usr_4b7e19', placed: { id: 'ord_5be0217c', lines: cart } }],
  order: [{}, { failed: true }, { orderId: 'ord_5be0217c', mask: true }, { trackingId: '1Z9F3C21AB04D7E655' }, { trackingId: '1Z9F3C21AB04D7E655', mask: true }],
  login: [{}, { fields: signIn, focus: 'password' }, { fields: signIn, mask: true }, { fields: signIn, signingIn: true }, { fields: signIn, failed: true }],
  account: [{}, { userId: 'usr_4b7e19', mask: true }, { also: 'SKU-18449' }],
}
const EVERY = SHOP_SCREENS.flatMap(screen => STATES[screen].flatMap(state => Object.keys(SHOP_VIEWPORTS).map(viewport => ({ screen, state, viewport, name: `${screen} ${JSON.stringify(state).slice(0, 80)} ${viewport}` }))))

const draw = (screen, state, viewport) => renderToStaticMarkup(<ShopScreen screen={screen} state={state} viewport={viewport} />)
const text = markup => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const drawn = markup => [...markup.matchAll(/style="left:([\d.-]+)(?:px)?;top:([\d.-]+)(?:px)?;width:([\d.]+)px;height:([\d.]+)px"(?: data-shop-target="([^"]+)")?(?: data-shop-masked="([^"]+)")?/g)]
  .map(([, x, y, w, h, target, masked]) => ({ target, masked, box: { x: Number(x), y: Number(y), w: Number(w), h: Number(h) } }))

test('every target of every page and state is drawn, once, where targetsOf says, and inside the page', () => {
  for (const { screen, state, viewport, name } of EVERY) {
    const { height, scrollY, boxes } = layoutOf(screen, state, viewport)
    const targets = targetsOf(screen, state, viewport)
    const view = SHOP_VIEWPORTS[viewport]
    const parts = drawn(draw(screen, state, viewport)).filter(p => p.target)
    assert.deepEqual(parts.map(p => p.target).sort(), Object.keys(targets).sort(), name)
    for (const { target, box } of parts) {
      const at = targets[target]
      const down = boxes[target].fixed ? 0 : scrollY
      assert.deepEqual({ ...at, y: at.y + down }, box, `${name}: ${target}`)
      assert.ok(box.x >= 0 && box.w > 0 && box.x + box.w <= view.w, `${name}: ${target} across`)
      assert.ok(box.y >= 0 && box.h > 0 && box.y + box.h <= (boxes[target].fixed ? view.h : height), `${name}: ${target} down`)
    }
  }
})

test('the pages have the targets a replay and a script press', () => {
  const has = (screen, state, names) => {
    for (const viewport of Object.keys(SHOP_VIEWPORTS)) {
      const targets = targetsOf(screen, state, viewport)
      for (const n of names) assert.ok(targets[n], `${screen} ${viewport} has no ${n}`)
    }
  }
  has('home', {}, ['logo', 'search', 'searchGo', 'account', 'cart', 'hero', 'heroButton', 'category-audio', 'category-home', 'product-SKU-61299'])
  has('search', { query: 'headphones' }, ['sort', 'product-SKU-61299', 'product-SKU-60718'])
  has('product', { sku: 'SKU-20417', added: true }, ['picture', 'tone-sky', 'size-9', 'addToCart', 'save', 'viewCart', 'toastCheckout'])
  has('cart', { cart }, ['qtyMinus-0', 'qtyPlus-1', 'remove-1', 'checkout'])
  has('checkout', {}, [...CHECKOUT_FIELDS, 'cardFrame', 'pay'])
  has('checkout', { mask: true, fields: typed }, [...CHECKOUT_FIELDS, 'cardFrame', 'pay'])
  has('confirmed', {}, ['receiptTo', 'deliverTo', 'viewOrder', 'keepShopping'])
  has('orders', {}, ['nav-wishlist', 'order-0', 'order-3'])
  has('order', {}, ['deliverTo', 'track'])
  has('login', {}, [...LOGIN_FIELDS, 'signIn', 'forgot', 'createAccount'])
  has('account', {}, ['accountEmail', 'accountPhone', 'accountAddress'])
})

test('it is a picture: one named image, with nothing in it to focus', () => {
  for (const { screen, state, viewport, name } of EVERY) {
    const markup = draw(screen, state, viewport)
    assert.doesNotMatch(markup, /<(a|button|input|select|textarea|iframe|audio|video|summary)\b|tabindex|contenteditable|href=/i, name)
    assert.match(markup, /^<div class="shop [^>]*role="img" aria-label="Cubedemo Shop: [^"]+"/, name)
  }
  assert.equal(describeScreen('checkout', { cart, failed: true }), 'Cubedemo Shop: the checkout, $298.00. Payment did not go through')
  assert.equal(describeScreen('search', { query: 'headphones' }), 'Cubedemo Shop: Results for “headphones”, 5 products')
})

test('the same page is the same picture, whenever it is drawn', () => {
  const { random } = Math
  const { now } = Date
  Math.random = () => { throw new Error('random') }
  Date.now = () => { throw new Error('now') }
  try {
    for (const { screen, state, viewport, name } of EVERY) assert.equal(draw(screen, state, viewport), draw(screen, structuredClone(state), viewport), name)
  } finally { Math.random = random; Date.now = now }
})

test('scrolling moves the page and not the bar, and stops at the foot', () => {
  const at = targetsOf('home', {}, 'desktop')
  const down = targetsOf('home', { scrollY: 200 }, 'desktop')
  assert.equal(down.hero.y, at.hero.y - 200)
  assert.deepEqual(down.search, at.search)
  const { maxScroll, height } = layoutOf('home', {}, 'desktop')
  assert.ok(maxScroll > 0 && maxScroll === height - 800)
  assert.equal(layoutOf('home', { scrollY: 99999 }, 'desktop').scrollY, maxScroll)
  assert.equal(layoutOf('home', { scrollY: -20 }, 'desktop').scrollY, 0)
  assert.match(draw('home', { scrollY: 200 }, 'desktop'), /translateY\(-200px\)/)
})

test('a page lists a product it is not about when it is asked to, once', () => {
  const cards = (screen, state, viewport) => Object.keys(targetsOf(screen, state, viewport)).filter(n => n.startsWith('product-'))
  for (const viewport of Object.keys(SHOP_VIEWPORTS)) {
    for (const [screen, state] of [['search', { category: 'footwear' }], ['search', { query: 'backpack' }], ['search', { query: 'headphones' }], ['account', {}]]) {
      const without = cards(screen, state, viewport)
      const named = cards(screen, { ...state, also: 'SKU-61299' }, viewport)
      assert.ok(named.includes('product-SKU-61299'), `${screen} ${viewport}`)
      if (without.includes('product-SKU-61299')) assert.deepEqual(named, without)
    }
  }
})

test('scrollToShow brings any target clear of the bars', () => {
  for (const { screen, state, viewport, name } of EVERY) {
    const { boxes } = layoutOf(screen, state, viewport)
    const bottom = boxes.bar?.y ?? SHOP_VIEWPORTS[viewport].h
    for (const target of Object.keys(targetsOf(screen, state, viewport))) {
      if (boxes[target].fixed) continue
      const box = targetsOf(screen, { ...state, scrollY: scrollToShow(screen, state, viewport, target) }, viewport)[target]
      const mid = box.y + box.h / 2
      assert.ok(mid > boxes.head.h && mid < bottom, `${name}: ${target} at ${mid}`)
    }
  }
  // One already in view is left where it is.
  assert.equal(scrollToShow('home', { scrollY: 40 }, 'desktop', 'heroButton'), 40)
})

test('Pay now does not move when the payment is refused, so a second press lands on it', () => {
  for (const viewport of Object.keys(SHOP_VIEWPORTS)) {
    const pay = state => targetsOf('checkout', { cart, fields: typed, mask: true, ...state }, viewport).pay
    assert.deepEqual(pay({ paying: true }), pay({}))
    assert.deepEqual(pay({ failed: true }), pay({}))
    const { boxes } = layoutOf('checkout', { cart, failed: true }, viewport)
    assert.ok(boxes.paymentError.y + boxes.paymentError.h <= SHOP_VIEWPORTS[viewport].h, 'and what went wrong is in the window with it')
  }
})

test('each state says what it is', () => {
  const said = (screen, state) => text(draw(screen, state, 'desktop'))
  assert.match(said('checkout', { cart }), /Pay now/)
  assert.doesNotMatch(said('checkout', { cart }), /did not go through/)
  assert.match(said('checkout', { cart, paying: true }), /Processing payment/)
  assert.match(said('checkout', { cart, failed: true }), /Payment did not go through\. Try again\./)
  assert.match(said('confirmed', { cart, orderId: 'ord_5be0217c' }), /Order confirmed.*ord_5be0217c/)
  assert.match(said('product', { sku: 'SKU-61299', added: true, cart }), /Added to your cart/)
  assert.match(said('cart', { cart: [] }), /Your cart is empty/)
  assert.match(said('search', { query: 'yoga mat' }), /Nothing matches that/)
  assert.match(said('login', { failed: true }), /That email and password do not match\./)
  assert.match(said('search', { query: 'headphones', failed: true }), /Search is not working right now\. Try again\./)
  assert.doesNotMatch(said('search', { query: 'headphones', failed: true }), /5 products|Nothing matches/)
  assert.match(said('search', { query: 'headphones', waiting: true }), /Searching/)
  assert.doesNotMatch(said('search', { query: 'headphones', waiting: true }), /\$\d+\.\d\d/)
  for (const screen of ['orders', 'order']) assert.match(said(screen, { failed: true }), /Could not refresh this page\. Try again\./)
  // An order just paid for is on top, as it was paid and not as its id would have it.
  assert.match(said('orders', { placed: { id: 'ord_5be0217c', lines: cart } }), /Newest first ord_5be0217c 3 items, \$298\.00 Placed ord_/)
  // People are customer ids; the address keeps the shop's own.
  assert.doesNotMatch(said('account', { userId: 'usr_4b7e19', user: 'cus_7f31c2a9' }), /usr_/)
  // Shown as typed when nothing hides it, but for a password, which no page shows.
  assert.match(said('checkout', { fields: typed }), /4242 4242 4242 4242/)
  assert.ok(!draw('login', { fields: signIn }, 'desktop').includes(FIELDS.password.sample))
})

test('what a recording hides is not in it, and is marked where it was', () => {
  for (const viewport of Object.keys(SHOP_VIEWPORTS)) {
    const state = { cart, fields: typed, mask: true }
    const markup = draw('checkout', state, viewport)
    for (const f of CHECKOUT_FIELDS) assert.ok(!markup.includes(typed[f]), `${f} is in the markup`)
    const hidden = maskedOf('checkout', state, viewport)
    assert.deepEqual(hidden.map(m => [m.name, m.kind]), [['email', 'field'], ['name', 'field'], ['address', 'field'], ['city', 'field'], ['postcode', 'field'], ['cardFrame', 'blocked']])
    assert.deepEqual(hidden.map(m => m.box), hidden.map(m => targetsOf('checkout', state, viewport)[m.name]))
    // Text the site marks private, on the pages that have some.
    for (const [screen, count] of [['confirmed', 2], ['order', 1], ['account', 3]]) {
      const text = maskedOf(screen, { mask: true }, viewport)
      assert.deepEqual(text.map(m => m.kind), Array(count).fill('text'), screen)
      assert.ok(!draw(screen, { mask: true }, viewport).includes(FIELDS.email.sample), screen)
      assert.ok(!draw(screen, { mask: true }, viewport).includes(FIELDS.address.sample), screen)
    }
  }
  for (const { screen, state, viewport, name } of EVERY) {
    const marked = drawn(draw(screen, state, viewport)).filter(p => p.masked).map(p => [p.target, p.masked])
    const said = maskedOf(screen, state, viewport)
    assert.deepEqual(marked.sort(), said.map(m => [m.name, m.kind]).sort(), name)
    assert.ok(said.every(m => m.label), name)
  }
  // Nothing typed, nothing hidden; a length alone is bullets without a mask.
  assert.deepEqual(maskedOf('checkout', { mask: { fields: true } }), [])
  assert.deepEqual(maskedOf('checkout', { fields: { card: 5 } }).map(m => m.name), ['card'])
  assert.match(draw('checkout', { fields: { card: 5 } }, 'desktop'), /shop-bullets">•{5}</)
})

test('every page the browser data names has a screen, at that address', () => {
  const routes = browserEndpointOptions('cubedemo-web')
  assert.ok(routes.length >= 14)
  for (const route of routes) {
    const path = route.replace(':sku', 'SKU-48213').replace(':orderId', 'ord_5be0217c').replace(':userId', 'usr_4b7e19').replace(':trackingId', '1Z9F3C21AB04D7E655')
    const { screen, state } = screenFromPath(path)
    // A search's address says what for; the route alone does not.
    assert.equal(shopPath(screen, state).replace('?q=', ''), path)
    assert.ok(path === '/' || screen !== 'home', path)
  }
  for (const { traceId } of browserTracesForWindow(REFERENCE_WINDOW, 'cubedemo-web', { limit: 60 })) {
    const url = browserTraceRows(traceId)[0].tags['page.url']
    const { screen, state } = screenFromPath(url)
    assert.equal(shopUrl(screen, state).replace(/\?q=$/, ''), url.replace(/\?q=$/, ''))
  }
  const search = shopPath('search', { query: 'running shoes' })
  assert.deepEqual(screenFromPath(search), { screen: 'search', state: { query: 'running shoes' } })
})

test('the catalogue adds up', () => {
  assert.equal(new Set(PRODUCTS.map(p => p.sku)).size, PRODUCTS.length)
  assert.ok(PRODUCTS.every(p => Number.isInteger(p.cents) && p.tones.length && CATEGORIES.some(c => c.id === p.category)))
  assert.equal(productForSku('AUD-61299'), productForSku('SKU-61299'))
  assert.equal(productForSku('SKU-48213'), productForSku('SKU-48213'))
  assert.deepEqual(cartTotals(cart), { items: 3, subtotal: 29800, delivery: 0, total: 29800 })
  assert.deepEqual(cartTotals([{ sku: 'SKU-40118', qty: 1 }]), { items: 1, subtotal: 1650, delivery: 495, total: 2145 })
  assert.deepEqual(cartTotals([]), { items: 0, subtotal: 0, delivery: 0, total: 0 })
  assert.equal(money(123450), '$1,234.50')
  assert.ok(searchProducts('headphones').length >= 4)
  // Only a customer's newest order can still be on its way.
  for (const user of ['usr_4b7e19', 'usr_000001', undefined]) assert.ok(ordersOf(user).slice(1).every(id => orderStep(id) === 3))
  // Each product has a drawing of its own rather than the fallback.
  const picture = p => draw('product', { sku: p.sku }, 'desktop').match(/<svg class="shop-art"[^>]*>(.*?)<\/svg>/)[1]
  assert.equal(new Set(PRODUCTS.map(picture)).size, PRODUCTS.length)
})

test('a page is fitted whole into its room, and the frame names its address', () => {
  assert.deepEqual(stageFit(640, 500, 'desktop'), { scale: 0.5, x: 0, y: 50, w: 640, h: 400 })
  assert.deepEqual(stageFit(400, 422, 'mobile'), { scale: 0.5, x: 103, y: 0, w: 195, h: 422 })
  const stage = renderToStaticMarkup(<ScaledStage width={640} height={500}><i /></ScaledStage>)
  assert.match(stage, /scale\(0\.5\)/)
  const frame = props => renderToStaticMarkup(<BrowserFrame url="https://shop.cubedemo.com/cart" {...props}>page</BrowserFrame>)
  assert.match(frame(), />shop\.cubedemo\.com\/cart</)
  assert.doesNotMatch(frame(), /<button/)
  assert.match(frame({ onCopy: () => {} }), /<button type="button"[^>]*aria-label="Copy the address https:\/\/shop\.cubedemo\.com\/cart"/)
})
