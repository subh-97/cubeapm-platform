// Where everything on a page of the recorded storefront is. ShopScreen places
// its parts from these boxes and targetsOf hands the same boxes out, so a
// replay's cursor and the Privacy tab's pointers land on the button that is
// drawn, without measuring anything. Plain numbers, in the recorded browser's
// own pixels: no DOM, so a data module can import this file.

import {
  CATEGORIES, FIELDS, LOGIN_FIELDS, NEW_IN, POPULAR, SAMPLE_CART, SAMPLE_ORDER, SHOP_NAME,
  cartTotals, categoryLabel, money, orderLines, ordersOf, productForSku, productsIn, searchProducts, suggestionsFor,
} from './shopCatalogue'

/** The two browsers a session is recorded in. Any other name reads as desktop. */
export const SHOP_VIEWPORTS = { desktop: { w: 1280, h: 800 }, mobile: { w: 390, h: 844 } }
export const viewportOf = viewport => SHOP_VIEWPORTS[viewport] ?? SHOP_VIEWPORTS.desktop

/** Every page ShopScreen draws. */
export const SHOP_SCREENS = ['home', 'search', 'product', 'cart', 'checkout', 'confirmed', 'orders', 'order', 'login', 'account']

/* ---- reading a state ---- */

const NOTHING_HIDDEN = {}
const ALL_HIDDEN = { fields: true, text: true, blocked: true }
/** What a recording left out: `mask: true` is all three kinds, an object picks. */
export const maskOf = state => (state.mask === true ? ALL_HIDDEN : state.mask || NOTHING_HIDDEN)

/**
 * What a field shows: `text` as typed, or `bullets` for so many characters
 * that are not to be read. `masked` says the recording hid them, rather than
 * the page itself, which never shows a password. A number in `state.fields` is
 * a length whose text was never kept.
 */
export function fieldValue(state, name) {
  const value = state.fields?.[name] ?? ''
  const hidden = typeof value === 'number'
  const length = hidden ? value : value.length
  if (!length) return { text: '', bullets: 0, masked: false }
  const masked = hidden || Boolean(maskOf(state).fields)
  return masked || FIELDS[name].secret ? { text: '', bullets: length, masked } : { text: value, bullets: 0, masked: false }
}

const CART_SCREENS = ['cart', 'checkout']
/** The cart a page is drawn with: its own, or a sample where a page is about one. */
export const cartOf = (screen, state) => state.cart ?? (CART_SCREENS.includes(screen) ? SAMPLE_CART : [])

/** What the confirmation and an order's page list: the cart just paid for, or the order's own lines. */
export const linesOfOrder = (screen, state) => state.cart
  ?? (screen === 'confirmed' ? SAMPLE_CART : orderLines(state.orderId ?? state.trackingId ?? SAMPLE_ORDER))

/** The products a results page lists: none before the search has answered, or when it could not. */
export const resultsOf = state => (state.waiting || state.failed ? [] : state.category ? productsIn(state.category) : searchProducts(state.query))

/** The orders a customer's list shows, newest first, the one just paid for above the rest. */
export const ordersListed = ({ orders, placed, userId }) => [...(placed ? [placed.id] : []), ...(orders ?? ordersOf(userId))].slice(0, 4)

/** The checkout's summary has room for this many lines and counts the rest. */
export const SUMMARY_LINES = 3

/* ---- drawing up a page ---- */

function draft(viewport) {
  const boxes = {}
  // Both give back the box's lower edge, so a column can be laid out in order.
  const put = (name, x, y, w, h, more) => { boxes[name] = { x, y, w, h, ...more }; return y + h }
  const target = (name, x, y, w, h, more) => put(name, x, y, w, h, { target: true, ...more })
  const mobile = viewport === 'mobile'
  return { boxes, put, target, mobile, left: mobile ? 16 : 60, wide: mobile ? 358 : 1160 }
}

const FIXED = { fixed: true }
const FOOT = { desktop: 132, mobile: 128 }

/** The bar every page has. `slim` is the one a shop shows while you pay or sign in. */
function head(d, { slim = false } = {}) {
  if (d.mobile) {
    d.put('head', 0, 0, 390, slim ? 56 : 112, FIXED)
    d.target('logo', 16, 6, 186, 44, FIXED)
    if (slim) { d.put('secure', 254, 6, 120, 44, FIXED); return }
    d.target('account', 262, 6, 48, 44, FIXED)
    d.target('cart', 318, 6, 60, 44, FIXED)
    d.target('search', 16, 56, 358, 44, FIXED)
    d.target('searchGo', 326, 56, 48, 44, FIXED)
    return
  }
  d.put('head', 0, 0, 1280, 76, FIXED)
  d.target('logo', 60, 14, 252, 48, FIXED)
  if (slim) { d.put('secure', 1000, 14, 220, 48, FIXED); return }
  d.target('search', 340, 14, 520, 48, FIXED)
  d.target('searchGo', 804, 14, 56, 48, FIXED)
  d.target('account', 930, 14, 132, 48, FIXED)
  d.target('cart', 1082, 14, 138, 48, FIXED)
}

const CHIP_W = { audio: 86, footwear: 116, apparel: 106, home: 122, grocery: 106 }
/** The departments: a row of capsules on a wide page, five drawn buttons on a phone's home page. */
function departments(d, y) {
  let x = d.left
  for (const { id } of CATEGORIES) {
    const w = d.mobile ? 66 : CHIP_W[id]
    d.target(`category-${id}`, x, y, w, d.mobile ? 90 : 38)
    x += w + (d.mobile ? 7 : 10)
  }
  if (!d.mobile) d.put('note', 820, y, 400, 38)
}

/** Product cards in rows. Gives back the last row's lower edge. */
function cards(d, products, y, { x = d.left, wide = d.wide, cols = d.mobile ? 2 : 4, h = d.mobile ? 238 : 288 } = {}) {
  const gap = d.mobile ? 16 : 20
  const w = (wide - gap * (cols - 1)) / cols
  let end = y
  products.forEach((p, i) => { end = d.target(`product-${p.sku}`, x + (i % cols) * (w + gap), y + Math.floor(i / cols) * (h + gap), w, h, { product: p }) })
  return end
}

/** The foot of the page, never above the browser's own lower edge. */
function foot(d, y) {
  const h = d.mobile ? FOOT.mobile : FOOT.desktop
  const bar = d.boxes.bar ? d.boxes.bar.h : 0
  const top = Math.max(y + (d.mobile ? 32 : 48), viewportOf(d.mobile ? 'mobile' : 'desktop').h - h - bar)
  return d.put('foot', 0, top, d.mobile ? 390 : 1280, h) + bar
}

function suggestions(d, skus, y, title, { also, ...opts } = {}) {
  d.put('moreTitle', opts.x ?? d.left, y, 600, d.mobile ? 28 : 36, { text: title })
  if (d.mobile) d.boxes.moreTitle.w = d.wide
  const count = opts.cols ?? (d.mobile ? 2 : 4)
  return cards(d, withAlso(suggestionsFor(skus, count), also), y + (d.mobile ? 38 : 48), opts)
}
// The same number of products, with the one a page is to show whatever it is about.
function withAlso(products, sku) {
  const also = sku && productForSku(sku)
  return !also || products.includes(also) ? products : [also, ...products.slice(0, -1)]
}

const MINE = [['orders', 92], ['wishlist', 104], ['details', 96]]
/** The signed-in pages' own frame: a menu beside the page, or capsules over it. Gives back where the page starts. */
function mine(d) {
  if (d.mobile) {
    let x = 16
    for (const [id, w] of MINE) { d.target(`nav-${id}`, x, 126, w, 38); x += w + 8 }
    d.put('title', 16, 176, 358, 36)
    d.put('subtitle', 16, 210, 358, 24)
    return 246
  }
  departments(d, 90)
  MINE.forEach(([id], i) => d.target(`nav-${id}`, 60, 154 + i * 50, 224, 44))
  d.target('signOut', 60, 154 + MINE.length * 50, 224, 44)
  d.put('title', 320, 150, 900, 46)
  d.put('subtitle', 320, 196, 900, 28)
  return 240
}

/** What account keeps on its wishlist. */
const WISHLIST = ['SKU-51243', 'SKU-31558', 'SKU-53980'].map(productForSku)

/* ---- the pages ---- */

const PAGES = {
  home(d) {
    head(d)
    if (d.mobile) {
      d.target('hero', 16, 128, 358, 204)
      d.target('heroButton', 32, 272, 144, 44)
      departments(d, 348)
      d.put('popularTitle', 16, 456, 358, 28)
      let y = cards(d, POPULAR, 494)
      d.put('newTitle', 16, y + 28, 358, 28)
      y = cards(d, NEW_IN, y + 66)
      return foot(d, y)
    }
    departments(d, 90)
    d.target('hero', 60, 146, 1160, 268)
    d.target('heroButton', 108, 334, 214, 56)
    d.put('popularTitle', 60, 436, 600, 36)
    let y = cards(d, POPULAR, 484)
    d.put('newTitle', 60, y + 40, 600, 36)
    y = cards(d, NEW_IN, y + 88)
    return foot(d, y)
  },

  search(d, state) {
    const found = resultsOf(state)
    const skus = found.map(p => p.sku)
    const also = state.also && !found.includes(productForSku(state.also)) ? state.also : null
    const waiting = Boolean(state.waiting)
    const others = !waiting && (found.length < 3 || also)
    const title = state.failed ? 'Popular this week' : 'You might also like'
    head(d)
    if (d.mobile) {
      d.put('title', 16, 126, 358, 32)
      if (!state.failed) d.put('count', 16, 166, 200, 24)
      d.target('sort', 244, 162, 130, 36)
      let y = 212
      if (found.length) y = cards(d, found, y)
      else if (!waiting) y = d.put('none', 16, y, 358, 84)
      if (others) y = suggestions(d, skus, y + 28, title, { also })
      return foot(d, y)
    }
    departments(d, 90)
    d.put('title', 60, 150, 860, 44)
    if (!state.failed) d.put('count', 60, 196, 600, 26)
    d.target('sort', 1020, 164, 200, 44)
    d.put('filters', 60, 244, 220, 372)
    const grid = { x: 310, wide: 910, cols: 3, h: 306 }
    let y = 244
    if (found.length) y = cards(d, found, y, grid)
    else if (!waiting) y = d.put('none', 310, y, 910, 96)
    if (others) y = suggestions(d, skus, y + 32, title, { also, ...grid })
    return foot(d, y)
  },

  product(d, state) {
    const product = productForSku(state.sku)
    const x = d.mobile ? 16 : 752
    const w = d.mobile ? 358 : 468
    head(d)
    let y
    if (d.mobile) {
      y = d.target('picture', 16, 124, 358, 312) + 16
      d.target('save', 318, 136, 44, 44)
    } else {
      departments(d, 90)
      d.put('crumbs', 60, 142, 600, 22)
      for (let i = 0; i < 4; i += 1) d.target(`thumb-${i}`, 60, 176 + i * 98, 84, 84)
      d.target('picture', 164, 176, 548, 548)
      y = 172
    }
    // A phone's title is small enough for any name; a wide page's takes two lines for a long one.
    y = d.put('title', x, y, w, d.mobile ? 32 : 48 * (product.name.length > 19 ? 2 : 1))
    y = d.put('rating', x, y + (d.mobile ? 6 : 10), w, 26)
    y = d.put('price', x, y + (d.mobile ? 4 : 8), w, d.mobile ? 36 : 46)
    if (!d.mobile) y = d.put('blurb', x, y + 10, w, 56)
    y = d.put('toneLabel', x, y + (d.mobile ? 10 : 16), w, 24)
    product.tones.forEach((tone, i) => d.target(`tone-${tone}`, x + i * (d.mobile ? 54 : 60), y + 6, d.mobile ? 44 : 48, d.mobile ? 44 : 48))
    y += d.mobile ? 50 : 54
    if (product.sizes) {
      y = d.put('sizeLabel', x, y + 14, w, 24)
      product.sizes.forEach((size, i) => d.target(`size-${size}`, x + i * (d.mobile ? 62 : 76), y + 6, d.mobile ? 54 : 66, 46))
      y += 52
    }
    if (d.mobile) {
      y = d.put('blurb', x, y + 14, w, 52)
      d.put('bar', 0, 756, 390, 90, FIXED)
      d.target('addToCart', 16, 772, 358, 56, FIXED)
    } else {
      y = d.target('addToCart', x, y + 22, w, 62)
      y = d.target('save', x, y + 12, w, 54)
    }
    y = d.put('notes', x, y + (d.mobile ? 12 : 18), w, d.mobile ? 60 : 64)
    y = suggestions(d, [product.sku], Math.max(y, d.mobile ? 0 : 724) + (d.mobile ? 28 : 44), 'Goes well with')
    return foot(d, y)
  },

  cart(d, state) {
    const lines = cartOf('cart', state)
    head(d)
    if (!d.mobile) departments(d, 90)
    d.put('title', d.left, d.mobile ? 126 : 150, d.mobile ? 358 : 700, d.mobile ? 36 : 48)
    const top = d.mobile ? 174 : 214
    if (!lines.length) {
      const y = d.put('empty', d.left, top, d.wide, d.mobile ? 176 : 200)
      d.target('keepShopping', d.left + (d.mobile ? 24 : 36), y - (d.mobile ? 72 : 86), 200, d.mobile ? 48 : 54)
      return foot(d, suggestions(d, [], y + 40, 'Popular this week'))
    }
    const [step, h, w] = d.mobile ? [128, 116, 358] : [148, 136, 740]
    lines.forEach((line, i) => {
      const y = top + i * step
      const x = d.left + (d.mobile ? 116 : 156)
      const row = y + (d.mobile ? 72 : 86)
      d.put(`line-${i}`, d.left, y, w, h)
      d.target(`qtyMinus-${i}`, x, row, 38, 36)
      d.put(`qty-${i}`, x + 38, row, 40, 36)
      d.target(`qtyPlus-${i}`, x + 78, row, 38, 36)
      d.target(`remove-${i}`, x + 134, row, 80, 36)
    })
    let y = top + lines.length * step
    if (d.mobile) {
      y = d.put('summary', 16, y + 4, 358, 152)
      d.put('bar', 0, 756, 390, 90, FIXED)
      d.target('checkout', 16, 772, 358, 56, FIXED)
    } else {
      d.put('summary', 850, 214, 370, 330)
      d.target('checkout', 878, 408, 314, 60)
      y = Math.max(y, d.target('keepShopping', 878, 480, 314, 44) + 20)
    }
    return foot(d, suggestions(d, lines.map(l => l.sku), y + (d.mobile ? 28 : 32), 'You might also like'))
  },

  checkout(d, state) {
    const lines = cartOf('checkout', state)
    const { blocked } = maskOf(state)
    const field = (name, x, y, w) => d.target(name, x, y, w, d.mobile ? 46 : 52, fieldValue(state, name).masked ? { masked: 'field' } : undefined)
    // Under the hatching the provider's fields are still where they are, and
    // still what the shopper pressed, but nothing of them is drawn.
    const inFrame = (name, x, y, w, h) => d.target(name, x, y, w, h, blocked ? { ghost: true } : fieldValue(state, name).masked ? { masked: 'field' } : undefined)
    const frame = blocked ? { masked: 'blocked' } : undefined
    head(d, { slim: true })
    if (d.mobile) {
      d.put('summary', 16, 70, 358, 58)
      d.put('contactTitle', 16, 140, 358, 24)
      field('email', 16, 190, 358)
      field('name', 16, 262, 358)
      field('address', 16, 334, 358)
      field('city', 16, 406, 220)
      field('postcode', 248, 406, 126)
      d.put('payTitle', 16, 464, 358, 24)
      d.target('cardFrame', 16, 494, 358, 158, frame)
      inFrame('card', 30, 526, 330, 42)
      inFrame('expiry', 30, 596, 158, 42)
      inFrame('cvc', 202, 596, 158, 42)
      const y = d.target('pay', 16, 666, 358, 56)
      if (state.failed) d.put('paymentError', 16, y + 12, 358, 72)
      return foot(d, Math.max(y + 12, 822))
    }
    d.put('title', 60, 98, 640, 46)
    d.put('contactTitle', 60, 152, 640, 28)
    field('email', 60, 222, 640)
    field('name', 60, 308, 640)
    field('address', 60, 394, 640)
    field('city', 60, 480, 410)
    field('postcode', 490, 480, 210)
    d.put('payTitle', 60, 556, 640, 28)
    d.target('cardFrame', 60, 594, 640, 118, frame)
    inFrame('card', 82, 640, 318, 50)
    inFrame('expiry', 416, 640, 138, 50)
    inFrame('cvc', 570, 640, 108, 50)
    d.put('payNote', 60, 724, 640, 26)

    const shown = Math.min(lines.length, SUMMARY_LINES)
    let y = 158
    for (let i = 0; i < shown; i += 1) { d.put(`line-${i}`, 788, y, 404, 72); y += 84 }
    if (lines.length > shown) y = d.put('moreLines', 788, y - 6, 404, 24) + 6
    y = d.put('totals', 788, y, 404, 132)
    y = d.target('pay', 788, y + 14, 404, 62)
    if (state.failed) y = d.put('paymentError', 788, y + 14, 404, 84)
    d.put('summary', 760, 98, 460, y + 28 - 98)
    return foot(d, Math.max(y + 28, 750))
  },

  confirmed(d, state) {
    const lines = linesOfOrder('confirmed', state).slice(0, SUMMARY_LINES)
    const text = maskOf(state).text ? { masked: 'text' } : undefined
    head(d)
    if (d.mobile) {
      d.put('tick', 163, 132, 64, 64)
      d.put('title', 16, 206, 358, 42)
      d.put('subtitle', 16, 248, 358, 26)
      d.put('receiptNote', 16, 284, 358, 24)
      d.target('receiptTo', 45, 310, 300, 28, text)
      let y = 358
      lines.forEach((l, i) => { d.put(`line-${i}`, 32, y + 14 + i * 78, 326, 66) })
      y = d.put('totals', 32, y + 14 + lines.length * 78, 326, 40)
      d.put('deliverTitle', 32, y + 14, 326, 24)
      y = d.target('deliverTo', 32, y + 42, 326, 56, text)
      y = d.put('panel', 16, 358, 358, y + 16 - 358)
      y = d.target('viewOrder', 16, y + 16, 358, 54)
      y = d.target('keepShopping', 16, y + 10, 358, 54)
      return foot(d, y)
    }
    departments(d, 90)
    d.put('tick', 602, 148, 76, 76)
    d.put('title', 240, 232, 800, 60)
    d.put('subtitle', 240, 292, 800, 30)
    d.put('receiptNote', 330, 328, 300, 30)
    d.target('receiptTo', 638, 328, 330, 30, text)
    const top = 380
    lines.forEach((l, i) => { d.put(`line-${i}`, 228, top + 22 + i * 84, 470, 72) })
    let y = d.put('totals', 228, top + 22 + lines.length * 84, 470, 44)
    d.put('deliverTitle', 760, top + 22, 292, 26)
    d.target('deliverTo', 760, top + 56, 292, 62, text)
    d.put('arrives', 760, top + 136, 292, 26)
    y = d.put('panel', 200, top, 880, Math.max(y, top + 190) + 22 - top)
    d.target('viewOrder', 410, y + 24, 220, 56)
    y = d.target('keepShopping', 650, y + 24, 220, 56)
    return foot(d, y)
  },

  orders(d, state) {
    head(d)
    const top = mine(d)
    const [step, h] = d.mobile ? [132, 120] : [138, 124]
    const list = ordersListed(state)
    list.forEach((id, i) => d.target(`order-${i}`, d.mobile ? 16 : 320, top + i * step, d.mobile ? 358 : 900, h, { order: id }))
    return foot(d, top + list.length * step - (step - h))
  },

  order(d, state) {
    const text = maskOf(state).text ? { masked: 'text' } : undefined
    const lines = linesOfOrder('order', state).slice(0, SUMMARY_LINES)
    head(d)
    const top = mine(d)
    const x = d.mobile ? 16 : 320
    let y = d.put('progress', x, top, d.mobile ? 358 : 900, d.mobile ? 92 : 104) + (d.mobile ? 14 : 20)
    const side = d.mobile ? { x: 16, w: 358 } : { x: 920, w: 300 }
    const main = d.mobile ? 358 : 580
    const start = y
    if (state.trackingId) y = d.put('map', x, y, main, d.mobile ? 250 : 380)
    else {
      lines.forEach((l, i) => d.put(`line-${i}`, x + (d.mobile ? 16 : 24), start + 18 + i * 84, main - (d.mobile ? 32 : 48), 72))
      y = d.put('totals', x + (d.mobile ? 16 : 24), start + 18 + lines.length * 84, main - (d.mobile ? 32 : 48), 44)
      y = d.put('panel', x, start, main, y + 18 - start)
    }
    const mainEnd = y
    const s = d.mobile ? y + 14 : start
    d.put('deliverTitle', side.x + 22, s + 18, side.w - 44, 26)
    y = d.target('deliverTo', side.x + 22, s + 52, side.w - 44, 62, text)
    y = d.put('arrives', side.x + 22, y + 14, side.w - 44, 26)
    if (!state.trackingId) y = d.target('track', side.x + 22, y + 14, side.w - 44, 50)
    y = d.put('side', side.x, s, side.w, y + 22 - s)
    return foot(d, Math.max(y, mainEnd))
  },

  login(d, state) {
    const field = (name, x, y, w, h) => d.target(name, x, y, w, h, fieldValue(state, name).masked ? { masked: 'field' } : undefined)
    const [email, password] = LOGIN_FIELDS
    head(d, { slim: true })
    if (d.mobile) {
      d.put('art', 0, 56, 390, 188)
      d.put('title', 16, 264, 358, 42)
      d.put('subtitle', 16, 306, 358, 26)
      field(email, 16, 370, 358, 50)
      field(password, 16, 454, 358, 50)
      d.target('forgot', 214, 512, 160, 26)
      let y = d.target('signIn', 16, 552, 358, 56)
      if (state.failed) y = d.put('loginError', 16, y + 12, 358, 66)
      y = d.target('createAccount', 16, y + 12, 358, 54)
      return foot(d, y)
    }
    d.put('art', 0, 76, 600, 724)
    d.put('title', 730, 170, 430, 56)
    d.put('subtitle', 730, 228, 430, 28)
    field(email, 730, 306, 430, 56)
    field(password, 730, 402, 430, 56)
    d.target('forgot', 980, 468, 180, 28)
    let y = d.target('signIn', 730, 514, 430, 62)
    if (state.failed) y = d.put('loginError', 730, y + 14, 430, 60)
    d.target('createAccount', 730, y + 14, 430, 56)
    return 800
  },

  account(d, state) {
    const text = maskOf(state).text ? { masked: 'text' } : undefined
    head(d)
    const top = mine(d)
    if (d.mobile) {
      d.put('details', 16, top, 358, 176)
      d.target('accountEmail', 118, top + 52, 240, 26, text)
      d.target('accountPhone', 118, top + 90, 240, 26, text)
      d.target('accountAddress', 118, top + 128, 240, 26, text)
      d.put('wishTitle', 16, top + 204, 358, 28)
      return foot(d, cards(d, withAlso(WISHLIST, state.also), top + 242))
    }
    d.put('details', 320, top, 900, 148)
    d.target('accountEmail', 344, top + 98, 268, 28, text)
    d.target('accountPhone', 640, top + 98, 200, 28, text)
    d.target('accountAddress', 868, top + 98, 330, 28, text)
    d.put('wishTitle', 320, top + 172, 600, 36)
    return foot(d, cards(d, withAlso(WISHLIST, state.also), top + 220, { x: 320, wide: 900, cols: 3, h: 306 }))
  },
}

/** A page's boxes, in page pixels, its height, and how far down it is scrolled. */
export function layoutOf(screen, state = {}, viewport = 'desktop') {
  const d = draft(viewport)
  const page = PAGES[screen] ? screen : 'home'
  const view = viewportOf(viewport)
  const height = Math.max(view.h, Math.round(PAGES[page](d, state)))
  // Over everything on whichever page it is asked for.
  if (state.added && d.boxes.cart) {
    if (d.mobile) {
      d.put('toast', 12, 122, 366, 176, FIXED)
      d.target('viewCart', 28, 236, 159, 46, FIXED)
      d.target('toastCheckout', 203, 236, 159, 46, FIXED)
    } else {
      d.put('toast', 800, 88, 420, 196, FIXED)
      d.target('viewCart', 822, 214, 182, 50, FIXED)
      d.target('toastCheckout', 1016, 214, 182, 50, FIXED)
    }
  }
  const maxScroll = height - view.h
  return { page, boxes: d.boxes, height, maxScroll, scrollY: Math.min(Math.max(0, Math.round(state.scrollY ?? 0)), maxScroll) }
}

/* ---- what other modules ask ---- */

const onScreen = (box, scrollY) => ({ x: box.x, y: box.fixed ? box.y : box.y - scrollY, w: box.w, h: box.h })

/**
 * The parts of a page that can be pressed or pointed at, by name, as `{ x, y,
 * w, h }` in the recorded browser's window: the page's own `scrollY` is taken
 * off already, so a box below the fold has a `y` past the window's height.
 */
export function targetsOf(screen, state = {}, viewport = 'desktop') {
  const { boxes, scrollY } = layoutOf(screen, state, viewport)
  return Object.fromEntries(Object.entries(boxes).filter(([, b]) => b.target).map(([name, b]) => [name, onScreen(b, scrollY)]))
}

const HIDDEN_LABELS = {
  cardFrame: 'Card details', receiptTo: 'Receipt address', deliverTo: 'Delivery address',
  accountEmail: 'Email', accountPhone: 'Phone', accountAddress: 'Address',
}

/**
 * What the recording left out of a page, in reading order: `{ name, kind,
 * label, box }`. `kind` is 'field' (typed text, as bullets), 'text' (text the
 * site marks private) or 'blocked' (a part never recorded, hatched).
 */
export function maskedOf(screen, state = {}, viewport = 'desktop') {
  const { boxes, scrollY } = layoutOf(screen, state, viewport)
  return Object.entries(boxes).filter(([, b]) => b.masked)
    .map(([name, b]) => ({ name, kind: b.masked, label: FIELDS[name]?.label ?? HIDDEN_LABELS[name], box: onScreen(b, scrollY) }))
}

/** The `scrollY` at which a target can be pressed: the present one if it already can, else with the target mid-window. */
export function scrollToShow(screen, state, viewport, name) {
  const { boxes, scrollY, maxScroll } = layoutOf(screen, state, viewport)
  const box = boxes[name]
  if (!box || box.fixed) return scrollY
  const top = boxes.head.h + 8
  const bottom = (boxes.bar?.y ?? viewportOf(viewport).h) - 8
  if (box.y - scrollY >= top && box.y + box.h - scrollY <= bottom) return scrollY
  return Math.min(Math.max(0, Math.round(box.y + box.h / 2 - (top + bottom) / 2)), maxScroll)
}

const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
export const headingOf = state => (state.category ? categoryLabel(state.category) : `Results for “${state.query ?? ''}”`)

/** A page in a sentence, for a reader who cannot see the picture of it. */
export function describeScreen(screen, state = {}) {
  const lines = cartOf(screen, state)
  const { items, total } = cartTotals(lines)
  const stale = state.failed ? '. It could not be refreshed' : ''
  const said = {
    home: 'the home page',
    search: state.failed ? `${headingOf(state)}. Search is not working` : state.waiting ? `${headingOf(state)}, still searching` : `${headingOf(state)}, ${count(resultsOf(state).length, 'product')}`,
    product: `the page of ${productForSku(state.sku).name}${state.added ? ', just added to the cart' : ''}`,
    cart: items ? `the cart with ${count(items, 'item')}, ${money(total)}` : 'an empty cart',
    checkout: `the checkout, ${money(total)}${state.failed ? '. Payment did not go through' : state.paying ? ', payment in progress' : ''}`,
    confirmed: 'the order confirmed page',
    orders: `the list of orders${stale}`,
    order: `${state.trackingId ? 'the tracking page of a parcel' : 'the page of one order'}${stale}`,
    login: `the sign-in page${state.failed ? '. Email or password not accepted' : ''}`,
    account: 'the account page with its wishlist',
  }
  return `${SHOP_NAME}: ${said[screen] ?? said.home}`
}
