// What the recorded storefront sells, what it costs and what its forms ask
// for. The shop is the website CubeAPM watches (cubedemo-web in
// src/data/browser.js), so its addresses are that module's routes and its
// prices are the dollars the demo's payments are taken in.
//
// A stock code's five digits are the product: the web spells it SKU-61299, the
// phone app (mobileTracesExplorer.js) AUD-61299, at the same price.

export const SHOP_NAME = 'Cubedemo Shop'
export const SHOP_ORIGIN = 'https://shop.cubedemo.com'

/** The shop's departments, under the names its /category/ addresses use. */
export const CATEGORIES = [
  { id: 'audio', label: 'Audio' },
  { id: 'footwear', label: 'Footwear' },
  { id: 'apparel', label: 'Apparel' },
  { id: 'home', label: 'Homeware' },
  { id: 'grocery', label: 'Grocery' },
]

// A colour is a tone in shop.css, which repaints the product's drawing.
const TONES = {
  forest: 'Forest', clay: 'Clay', ink: 'Ink', stone: 'Stone', navy: 'Navy', marigold: 'Marigold', sky: 'Sky', oak: 'Oak',
}
const SHOES = ['7', '8', '9', '10', '11']
const CLOTHES = ['S', 'M', 'L', 'XL']

/**
 * Every product. `cents` is the price, `art` the drawing (ProductArt), `tones`
 * the colours it comes in, first the one shown until another is chosen.
 */
export const PRODUCTS = [
  { sku: 'SKU-61299', name: 'Halden wireless headphones', category: 'audio', cents: 12900, art: 'headphones', tones: ['forest', 'clay', 'ink'], rating: 4.7, reviews: 318, blurb: 'Soft over-ear cushions, 38 hours on one charge, and a case that folds flat.' },
  { sku: 'SKU-61840', name: 'Halden on-ear headphones', category: 'audio', cents: 7900, art: 'onEar', tones: ['clay', 'navy', 'stone'], rating: 4.5, reviews: 204, blurb: 'The smaller Halden. Light enough to forget, with 26 hours on one charge.' },
  { sku: 'SKU-62035', name: 'Studio wired headphones', category: 'audio', cents: 9900, art: 'studio', tones: ['ink', 'stone'], rating: 4.6, reviews: 141, blurb: 'Closed cups and a three metre cable, for a desk that never moves.' },
  { sku: 'SKU-60718', name: 'Drift wireless earbuds', category: 'audio', cents: 5900, art: 'earbuds', tones: ['navy', 'stone', 'clay'], rating: 4.3, reviews: 467, blurb: 'Small headphones for a pocket. Six hours in the ear, twenty in the case.' },
  { sku: 'SKU-63351', name: 'Porto portable speaker', category: 'audio', cents: 8900, art: 'speaker', tones: ['marigold', 'forest', 'ink'], rating: 4.4, reviews: 176, blurb: 'Fills a kitchen, survives the rain and runs for a whole day outside.' },
  { sku: 'SKU-64102', name: 'Oak headphone stand', category: 'audio', cents: 3400, art: 'stand', tones: ['oak'], rating: 4.8, reviews: 92, blurb: 'One piece of oiled oak with a weighted foot, for any pair of headphones.' },

  { sku: 'SKU-20417', name: 'Fell running shoes', category: 'footwear', cents: 8450, art: 'runner', tones: ['clay', 'sky', 'forest'], sizes: SHOES, rating: 4.6, reviews: 529, blurb: 'Grip for wet paths and enough cushion for the road home.' },
  { sku: 'SKU-21066', name: 'Court low trainers', category: 'footwear', cents: 7200, art: 'trainer', tones: ['stone', 'navy'], sizes: SHOES, rating: 4.4, reviews: 233, blurb: 'A plain canvas trainer with a stitched sole. Goes with everything.' },
  { sku: 'SKU-22590', name: 'Ridge walking boots', category: 'footwear', cents: 13800, art: 'boot', tones: ['oak', 'ink'], sizes: SHOES, rating: 4.7, reviews: 187, blurb: 'Waxed leather, a deep tread, and no breaking in to speak of.' },
  { sku: 'SKU-23417', name: 'Harbour slip-ons', category: 'footwear', cents: 5400, art: 'slipOn', tones: ['navy', 'clay'], sizes: SHOES, rating: 4.2, reviews: 98, blurb: 'Elastic sides and a rope edge, for days with no laces in them.' },

  { sku: 'SKU-30942', name: 'Merino crew jumper', category: 'apparel', cents: 5900, art: 'jumper', tones: ['forest', 'clay', 'navy'], sizes: CLOTHES, rating: 4.5, reviews: 312, blurb: 'Fine merino that washes at thirty degrees and keeps its shape.' },
  { sku: 'SKU-31558', name: 'Weather shell jacket', category: 'apparel', cents: 14800, art: 'jacket', tones: ['marigold', 'navy', 'forest'], sizes: CLOTHES, rating: 4.8, reviews: 154, blurb: 'Taped seams and a hood that turns with you. Packs into its own pocket.' },
  { sku: 'SKU-32207', name: 'Heavy cotton tee', category: 'apparel', cents: 2800, art: 'tee', tones: ['sky', 'stone', 'ink'], sizes: CLOTHES, rating: 4.3, reviews: 641, blurb: 'Thick organic cotton, cut straight, and better after ten washes.' },
  { sku: 'SKU-33610', name: 'Commuter travel backpack', category: 'apparel', cents: 9600, art: 'backpack', tones: ['navy', 'oak', 'forest'], rating: 4.6, reviews: 275, blurb: 'Twenty two litres, a laptop sleeve, and a pocket you can reach on a train.' },
  { sku: 'SKU-77125', name: 'Tempo smart watch', category: 'apparel', cents: 21900, art: 'watch', tones: ['ink', 'clay', 'forest'], rating: 4.4, reviews: 388, blurb: 'Steps, sleep and calls on the wrist, and five days between charges.' },

  { sku: 'SKU-55810', name: 'Cast iron pan, 26 cm', category: 'home', cents: 3999, art: 'pan', tones: ['ink', 'forest'], rating: 4.9, reviews: 702, blurb: 'Ready seasoned. Hob, oven or fire, and it will outlive the kitchen.' },
  { sku: 'SKU-51243', name: 'Arc desk lamp', category: 'home', cents: 6400, art: 'lamp', tones: ['clay', 'forest', 'ink'], rating: 4.5, reviews: 119, blurb: 'A warm, dimmable light on an arm that stays where you leave it.' },
  { sku: 'SKU-52371', name: 'Stoneware mugs, set of two', category: 'home', cents: 2400, art: 'mugs', tones: ['sky', 'clay', 'forest'], rating: 4.7, reviews: 266, blurb: 'Hand glazed, no two quite alike, and safe in the dishwasher.' },
  { sku: 'SKU-53980', name: 'Pour-over kettle', category: 'home', cents: 5800, art: 'kettle', tones: ['ink', 'stone', 'forest'], rating: 4.6, reviews: 158, blurb: 'A slow, steady pour and a handle that stays cool.' },
  { sku: 'SKU-54426', name: 'Fern in a clay pot', category: 'home', cents: 3200, art: 'plant', tones: ['clay', 'stone'], rating: 4.4, reviews: 87, blurb: 'Likes shade and a drink on Sundays. The pot comes with a saucer.' },

  { sku: 'SKU-40118', name: 'House blend coffee, 500 g', category: 'grocery', cents: 1650, art: 'coffee', tones: ['oak'], rating: 4.6, reviews: 811, blurb: 'Chocolate and hazelnut. Roasted on Mondays, sent on Tuesdays.' },
  { sku: 'SKU-41372', name: 'Cold pressed olive oil', category: 'grocery', cents: 1900, art: 'oil', tones: ['forest'], rating: 4.8, reviews: 346, blurb: 'One grove, one harvest, in a dark bottle that keeps the light out.' },
  { sku: 'SKU-42659', name: 'Wildflower honey', category: 'grocery', cents: 1150, art: 'honey', tones: ['marigold'], rating: 4.7, reviews: 290, blurb: 'Set honey from hill bees, with nothing added and nothing taken out.' },
  { sku: 'SKU-43904', name: 'Loose leaf black tea', category: 'grocery', cents: 1300, art: 'tea', tones: ['navy'], rating: 4.5, reviews: 172, blurb: 'A hundred strong cups in a tin worth keeping.' },
]

const bySku = new Map(PRODUCTS.map(p => [p.sku, p]))
const digitsOf = sku => String(sku ?? '').replace(/\D/g, '')

/**
 * The product behind a stock code. One the shop does not list (browser.js
 * draws five digits at random) stands for one it does, always the same, so
 * every /product/ address has a page.
 */
export function productForSku(sku) {
  const digits = digitsOf(sku)
  return bySku.get(`SKU-${digits}`) ?? PRODUCTS[Number(digits.slice(-9) || 0) % PRODUCTS.length]
}

export const toneLabel = tone => TONES[tone] ?? tone
export const categoryLabel = id => CATEGORIES.find(c => c.id === id)?.label ?? id
export const productsIn = category => PRODUCTS.filter(p => p.category === category)

/** What a search finds: products with every word of it in their name, department or description. */
export function searchProducts(query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return PRODUCTS.filter(p => {
    const text = `${p.name} ${p.category} ${p.blurb}`.toLowerCase()
    return words.every(w => text.includes(w))
  })
}

/** Home's two rows. */
export const POPULAR = ['SKU-61299', 'SKU-20417', 'SKU-33610', 'SKU-51243'].map(productForSku)
export const NEW_IN = ['SKU-52371', 'SKU-31558', 'SKU-40118', 'SKU-63351'].map(productForSku)

/** Products a page suggests beside the ones it is about, their own department's first; the popular ones on a page about none. */
export function suggestionsFor(skus, count) {
  if (!skus.length) return POPULAR.slice(0, count)
  const shown = skus.map(productForSku)
  const near = p => (shown.some(s => s.category === p.category) ? 0 : 1)
  return PRODUCTS.filter(p => !shown.includes(p)).sort((a, b) => near(a) - near(b)).slice(0, count)
}

/* ---- money and carts ---- */

export const money = cents => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const FREE_DELIVERY_FROM = 5000
const DELIVERY = 495

/** What a cart of `{ sku, qty }` lines comes to, in cents. */
export function cartTotals(lines) {
  const items = lines.reduce((n, l) => n + l.qty, 0)
  const subtotal = lines.reduce((n, l) => n + l.qty * productForSku(l.sku).cents, 0)
  const delivery = !items || subtotal >= FREE_DELIVERY_FROM ? 0 : DELIVERY
  return { items, subtotal, delivery, total: subtotal + delivery }
}

/** The cart a cart or checkout page shows when it is not told of one. */
export const SAMPLE_CART = [{ sku: 'SKU-61299', qty: 1 }, { sku: 'SKU-64102', qty: 1 }]

function hash(text) {
  let h = 7
  for (const c of String(text)) h = Math.imul(h, 31) + c.charCodeAt(0)
  // Two texts a letter apart would otherwise read as neighbours.
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  return (h ^ (h >>> 13)) >>> 0
}

/** What was in an order, from its id alone: one or two lines. */
export function orderLines(orderId) {
  const h = hash(orderId)
  const first = PRODUCTS[h % PRODUCTS.length]
  const second = PRODUCTS[(h + 5 + (h >>> 8) % 11) % PRODUCTS.length]
  return [{ sku: first.sku, qty: 1 }, ...((h >>> 4) % 3 && second !== first ? [{ sku: second.sku, qty: 1 + ((h >>> 12) % 2) }] : [])]
}

export const ORDER_STEPS = ['Placed', 'Packed', 'On its way', 'Delivered']

/** How far an order has come, as an index into ORDER_STEPS. */
export const orderStep = orderId => [3, 2, 3, 1, 3][hash(orderId) % 5]

/** The orders a customer's list shows, newest first: only the newest can still be on its way. */
export const ordersOf = user => [0, 1, 2, 3].map(i => {
  for (let n = i; ; n += 4) {
    const id = `ord_${hash(`${user ?? 'guest'}|${n}`).toString(16).padStart(8, '0')}`
    if (i === 0 || orderStep(id) === ORDER_STEPS.length - 1) return id
  }
})

/* ---- forms ---- */

/**
 * The checkout's and the sign-in form's fields. `sample` is what a scripted
 * check types: test values, the card being the payment provider's published
 * test number. `inFrame` fields belong to the payment provider's frame.
 */
export const FIELDS = {
  email: { label: 'Email', sample: 'checkout-test@cubedemo.com' },
  name: { label: 'Full name', sample: 'Test Buyer' },
  address: { label: 'Address', sample: '1 Test Street' },
  city: { label: 'City', sample: 'Testville' },
  postcode: { label: 'Postcode', sample: '00000' },
  card: { label: 'Card number', sample: '4242 4242 4242 4242', inFrame: true },
  expiry: { label: 'Expires', sample: '12 / 30', inFrame: true },
  cvc: { label: 'CVC', sample: '123', inFrame: true },
  password: { label: 'Password', sample: 'not-a-password', secret: true },
}
export const CHECKOUT_FIELDS = ['email', 'name', 'address', 'city', 'postcode', 'card', 'expiry', 'cvc']
export const LOGIN_FIELDS = ['email', 'password']

/** Every field of a form with its sample in it, or only the ones named. */
export const sampleFields = names => Object.fromEntries(names.map(n => [n, FIELDS[n].sample]))

/* ---- addresses ---- */

export const SAMPLE_ORDER = 'ord_9f3c21ab'

const enc = encodeURIComponent

/** The address a page is at, on browser.js's routes (/login is the shop's own). */
export function shopPath(screen, state = {}) {
  switch (screen) {
    case 'search': return state.category ? `/category/${state.category}` : `/search?q=${enc(state.query ?? '')}`
    case 'product': return `/product/${state.sku ?? PRODUCTS[0].sku}`
    case 'cart': return '/cart'
    case 'checkout': return '/checkout'
    case 'confirmed': return `/orders/${state.orderId ?? SAMPLE_ORDER}`
    case 'orders': return '/orders'
    case 'order': return state.trackingId ? `/shipments/${state.trackingId}/track` : `/orders/${state.orderId ?? SAMPLE_ORDER}`
    case 'login': return '/login'
    case 'account': return `/account/${state.userId ?? 'usr_4b7e19'}/wishlist`
    default: return '/'
  }
}
export const shopUrl = (screen, state) => `${SHOP_ORIGIN}${shopPath(screen, state)}`

/**
 * The page at an address, as `{ screen, state }`: shopPath read backwards. An
 * order's address opens the order; `confirmed` is that page just after paying,
 * which only the caller knows.
 */
export function screenFromPath(address) {
  const [path, search = ''] = String(address).replace(SHOP_ORIGIN, '').split('?')
  const [, first = '', id = ''] = path.split('/')
  switch (first) {
    case 'search': return { screen: 'search', state: { query: new URLSearchParams(search).get('q') ?? '' } }
    case 'category': return { screen: 'search', state: { category: id } }
    case 'product': return { screen: 'product', state: { sku: id } }
    case 'cart': return { screen: 'cart', state: {} }
    case 'checkout': return { screen: 'checkout', state: {} }
    case 'orders': return id ? { screen: 'order', state: { orderId: id } } : { screen: 'orders', state: {} }
    case 'shipments': return { screen: 'order', state: { trackingId: id } }
    case 'account': return { screen: 'account', state: { userId: id } }
    case 'login': return { screen: 'login', state: {} }
    default: return { screen: 'home', state: {} }
  }
}
