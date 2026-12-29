import { Bell, ChevronDown, CircleAlert, Heart, House, Lock, Package, RotateCcw, Truck } from 'lucide-react'
import ProductArt from './ProductArt'
import { At, Card, Cards, CartLine, Field, MiniLine, Private, Rating, Spinner, Tick, Tile, Totals } from './ShopParts'
import { useShopPage } from './shopPage'
import { SUMMARY_LINES, cartOf, headingOf, linesOfOrder, maskOf, resultsOf } from './shopLayout'
import {
  CATEGORIES, FIELDS, NEW_IN, ORDER_STEPS, POPULAR, SAMPLE_ORDER,
  cartTotals, categoryLabel, money, orderLines, orderStep, productForSku, productsIn, toneLabel,
} from './shopCatalogue'

// The shop's pages. Each lists what is on it; where each part goes is
// shopLayout.js's, under the same names.

const items = n => `${n} item${n === 1 ? '' : 's'}`
const HERO = productForSku('SKU-61299')
const LOGIN_ART = ['SKU-51243', 'SKU-33610', 'SKU-20417', 'SKU-52371'].map(productForSku)

/** The departments: capsules, or a phone's drawn buttons. */
export function Departments() {
  const { mobile, state } = useShopPage()
  const on = state.category ?? null
  return (
    <>
      {CATEGORIES.map(c => {
        const face = productsIn(c.id)[0]
        return mobile
          ? <At key={c.id} name={`category-${c.id}`} className="shop-dept"><Tile product={face} /><span>{c.label}</span></At>
          : <At key={c.id} name={`category-${c.id}`} className={`shop-chip${on === c.id ? ' is-on' : ''}`}>{c.label}</At>
      })}
      <At name="note" className="shop-note"><Truck />Free delivery over $50</At>
    </>
  )
}

function Home() {
  return (
    <>
      <Departments />
      <At name="hero" className="shop-hero">
        <div className="shop-hero-text">
          <h6>{HERO.name}</h6>
          <p>38 hours on one charge. {money(HERO.cents)}.</p>
        </div>
        <div className="shop-hero-art shop-tone-forest"><ProductArt art={HERO.art} /></div>
        <div className="shop-hero-art is-second shop-tone-clay"><ProductArt art="onEar" /></div>
      </At>
      <At name="heroButton" className="shop-button">Shop audio</At>
      <At name="popularTitle" className="shop-h2">Popular this week</At>
      {POPULAR.map(p => <Card key={p.sku} product={p} />)}
      <At name="newTitle" className="shop-h2">New in</At>
      {NEW_IN.map(p => <Card key={p.sku} product={p} />)}
    </>
  )
}

const FILTERS = [
  ['Price', ['Under $50', '$50 to $100', 'Over $100']],
  ['Rating', ['4.5 and up', '4.0 and up']],
  ['Delivery', ['In stock now']],
]

function Search() {
  const { state } = useShopPage()
  const found = resultsOf(state)
  return (
    <>
      <Departments />
      <At name="title" className="shop-h1">{headingOf(state)}</At>
      <At name="count" className="shop-sub">{state.waiting ? 'Searching' : found.length ? `${found.length} product${found.length === 1 ? '' : 's'}` : 'No products'}</At>
      <At name="sort" className="shop-select">Most relevant<ChevronDown /></At>
      <At name="filters" className="shop-filters">
        {FILTERS.map(([title, choices]) => (
          <div key={title}>
            <b>{title}</b>
            {choices.map(c => <span key={c}><i />{c}</span>)}
          </div>
        ))}
      </At>
      {state.failed
        ? <At name="none" className="shop-alert"><CircleAlert /><div><b>Search is not working right now. <span>Try again.</span></b></div></At>
        : <At name="none" className="shop-none"><b>Nothing matches that</b><span>Try fewer words, or look through a department.</span></At>}
      <More />
      <Cards />
    </>
  )
}

function More() {
  const { boxes } = useShopPage()
  return <At name="moreTitle" className="shop-h2">{boxes.moreTitle?.text}</At>
}

function Product() {
  const { state, mobile } = useShopPage()
  const product = productForSku(state.sku)
  const tone = state.tone ?? product.tones[0]
  const size = state.size ?? null
  return (
    <>
      <Departments />
      <At name="crumbs" className="shop-crumbs">{categoryLabel(product.category)}<span>/</span>{product.name}</At>
      {/* The same product four ways round: whole, close, turned, and on another ground. */}
      {['', 'is-close', 'is-turned', 'is-plain'].map((view, i) => (
        <At key={view} name={`thumb-${i}`} className={`shop-thumb${(state.view ?? 0) === i ? ' is-on' : ''}`}><Tile product={product} tone={tone} className={view} /></At>
      ))}
      <At name="picture" className="shop-picture"><Tile product={product} tone={tone} className={['', 'is-close', 'is-turned', 'is-plain'][state.view ?? 0]} /></At>
      <At name="title" className="shop-h1 is-product">{product.name}</At>
      <At name="rating" className="shop-rating-row"><Rating product={product} full code={state.sku ?? product.sku} /></At>
      <At name="price" className="shop-price">{money(product.cents)}</At>
      <At name="blurb" className="shop-blurb">{product.blurb}</At>
      <At name="toneLabel" className="shop-label">Colour: <b>{toneLabel(tone)}</b></At>
      {product.tones.map(t => <At key={t} name={`tone-${t}`} className={`shop-swatch shop-tone-${t}${t === tone ? ' is-on' : ''}`}><i /></At>)}
      <At name="sizeLabel" className="shop-label">Size{size ? <>: <b>{size}</b></> : ''}</At>
      {(product.sizes ?? []).map(s => <At key={s} name={`size-${s}`} className={`shop-size${s === size ? ' is-on' : ''}`}>{s}</At>)}
      {!mobile && <At name="addToCart" className="shop-button is-large">{state.added ? <><Tick />Added to cart</> : 'Add to cart'}</At>}
      <At name="save" className={mobile ? 'shop-round' : 'shop-button is-quiet'}><Heart className={state.saved ? 'is-lit' : ''} />{!mobile && (state.saved ? 'Saved' : 'Save for later')}</At>
      <At name="notes" className="shop-notes">
        <span><Truck />Arrives in 2 to 4 days, free over $50</span>
        <span><RotateCcw />Send it back within 30 days</span>
      </At>
      <More />
      <Cards />
    </>
  )
}

function Cart() {
  const { state, mobile } = useShopPage()
  const lines = cartOf('cart', state)
  return (
    <>
      <Departments />
      <At name="title" className="shop-h1">Your cart{lines.length > 0 && <span>{items(cartTotals(lines).items)}</span>}</At>
      <At name="empty" className="shop-none is-tall"><b>Your cart is empty</b><span>What you add is kept here for 30 days.</span></At>
      {lines.map((line, i) => <CartLine key={i} index={i} line={line} />)}
      <At name="summary" className="shop-panel">
        <div className="shop-panel-title">Summary</div>
        <Totals lines={lines} />
      </At>
      {!mobile && <At name="checkout" className="shop-button is-large">Checkout</At>}
      <At name="keepShopping" className={lines.length ? 'shop-link is-centred' : 'shop-button'}>Keep shopping</At>
      <More />
      <Cards />
    </>
  )
}

function Checkout() {
  const { state, mobile } = useShopPage()
  const lines = cartOf('checkout', state)
  const { blocked } = maskOf(state)
  const { total, items: n } = cartTotals(lines)
  const rest = lines.length - SUMMARY_LINES
  return (
    <>
      <At name="title" className="shop-h1">Checkout</At>
      <At name="contactTitle" className="shop-h3">Contact and delivery</At>
      {['email', 'name', 'address', 'city', 'postcode'].map(f => <Field key={f} name={f} />)}
      <At name="payTitle" className="shop-h3">Payment</At>
      <At name="cardFrame" className={`shop-frame${blocked ? ' is-blocked' : ''}${state.failed ? ' is-wrong' : ''}`}>
        {blocked && <span className="shop-blocked-note"><Lock />Card details, not recorded</span>}
      </At>
      {['card', 'expiry', 'cvc'].map(f => <Field key={f} name={f} blocked={blocked} />)}
      <At name="payNote" className="shop-quiet"><Lock />Card details go straight to the payment provider.</At>
      <At name="summary" className="shop-panel">
        {mobile
          ? <div className="shop-brief"><span className="shop-brief-tiles">{lines.slice(0, 2).map((l, i) => <Tile key={i} product={productForSku(l.sku)} tone={l.tone} />)}</span><span>{items(n)}</span><b>{money(total)}</b></div>
          : <div className="shop-panel-title">Your order</div>}
      </At>
      {!mobile && lines.slice(0, SUMMARY_LINES).map((line, i) => <MiniLine key={i} name={`line-${i}`} line={line} />)}
      <At name="moreLines" className="shop-quiet">and {rest} more</At>
      <At name="totals"><Totals lines={lines} /></At>
      <At name="pay" className={`shop-button is-large${state.paying ? ' is-busy' : ''}`}>{state.paying ? <><Spinner ms={state.spinMs} />Processing payment</> : 'Pay now'}</At>
      <At name="paymentError" className="shop-alert"><CircleAlert /><div><b>Payment did not go through. <span>Try again.</span></b></div></At>
    </>
  )
}

const DELIVER_TO = [`${FIELDS.address.sample}, ${FIELDS.city.sample}`, FIELDS.postcode.sample]

function Confirmed() {
  const { state } = useShopPage()
  const lines = linesOfOrder('confirmed', state)
  return (
    <>
      <Departments />
      <At name="tick"><Tick className="is-large" /></At>
      <At name="title" className="shop-h1 is-centred">Order confirmed</At>
      <At name="subtitle" className="shop-sub is-centred">Order {state.orderId ?? SAMPLE_ORDER}</At>
      <At name="receiptNote" className="shop-sub is-right">We sent a receipt to</At>
      <Private name="receiptTo" lines={[FIELDS.email.sample]} />
      <At name="panel" className="shop-panel" />
      {lines.slice(0, SUMMARY_LINES).map((line, i) => <MiniLine key={i} name={`line-${i}`} line={line} />)}
      <At name="totals"><Totals lines={lines} brief /></At>
      <At name="deliverTitle" className="shop-h3">Delivering to</At>
      <Private name="deliverTo" lines={DELIVER_TO} />
      <At name="arrives" className="shop-notes"><span><Truck />Arrives in 2 to 4 days</span></At>
      <At name="viewOrder" className="shop-button">View your order</At>
      <At name="keepShopping" className="shop-button is-quiet">Keep shopping</At>
    </>
  )
}

const MINE = [['orders', 'Orders', Package], ['wishlist', 'Wishlist', Heart], ['details', 'Details', House]]
/** The signed-in pages' menu and heading. A page that could not be refreshed shows what it had, and says so. */
function Mine({ on, title, subtitle }) {
  const { failed } = useShopPage().state
  return (
    <>
      <Departments />
      {MINE.map(([id, label, Icon]) => <At key={id} name={`nav-${id}`} className={`shop-nav${id === on ? ' is-on' : ''}`}><Icon />{label}</At>)}
      <At name="signOut" className="shop-nav is-quiet">Sign out</At>
      <At name="title" className="shop-h1">{title}</At>
      <At name="subtitle" className={`shop-sub${failed ? ' is-wrong' : ''}`}>{failed ? 'Could not refresh this page. Try again.' : subtitle}</At>
    </>
  )
}

function Orders() {
  const { state: { placed }, boxes } = useShopPage()
  const list = Object.entries(boxes).filter(([, b]) => b.order)
  return (
    <>
      <Mine on="orders" title="Your orders" subtitle="Newest first" />
      {list.map(([name, { order }]) => {
        const isNew = order === placed?.id
        const lines = isNew ? placed.lines : orderLines(order)
        const { items: n, total } = cartTotals(lines)
        return (
          <At key={name} name={name} className="shop-order">
            <span className="shop-order-tiles">{lines.slice(0, 2).map(l => <Tile key={l.sku} product={productForSku(l.sku)} tone={l.tone} />)}</span>
            <div className="shop-order-text"><b>{order}</b><span>{items(n)}, {money(total)}</span></div>
            <Stage step={isNew ? 0 : orderStep(order)} />
          </At>
        )
      })}
    </>
  )
}

const Stage = ({ step }) => <span className={`shop-stage-pill${step === ORDER_STEPS.length - 1 ? ' is-done' : ''}`}>{ORDER_STEPS[step]}</span>

function Order() {
  const { state } = useShopPage()
  const lines = linesOfOrder('order', state)
  const tracking = state.trackingId
  const step = tracking ? 2 : orderStep(state.orderId ?? SAMPLE_ORDER)
  return (
    <>
      <Mine
        on="orders"
        title={tracking ? 'Track your parcel' : `Order ${state.orderId ?? SAMPLE_ORDER}`}
        subtitle={tracking ? `Tracking number ${tracking}` : items(cartTotals(lines).items)}
      />
      <At name="progress" className="shop-progress">
        {ORDER_STEPS.map((label, i) => (
          <div key={label} className={i <= step ? 'is-past' : ''}><i />{label}</div>
        ))}
      </At>
      <At name="map" className="shop-map"><ParcelMap /></At>
      <At name="panel" className="shop-panel" />
      {!tracking && lines.slice(0, SUMMARY_LINES).map((line, i) => <MiniLine key={i} name={`line-${i}`} line={line} />)}
      <At name="totals"><Totals lines={lines} brief /></At>
      <At name="side" className="shop-panel" />
      <At name="deliverTitle" className="shop-h3">Delivering to</At>
      <Private name="deliverTo" lines={DELIVER_TO} />
      <At name="arrives" className="shop-notes"><span>{step === 3 ? <><Package />Left at the door</> : <><Bell />We write when it is close</>}</span></At>
      <At name="track" className="shop-button is-quiet">Track parcel</At>
    </>
  )
}

/** Streets, a river, and the parcel's way through them. No place in particular. */
function ParcelMap() {
  return (
    <svg viewBox="0 0 580 380" preserveAspectRatio="xMidYMid slice" focusable="false">
      <path className="is-water" d="M-10 300C90 250 150 330 260 290s150-120 340-90v60c-160-30-210 50-320 90s-190-20-290 30z" />
      <path className="is-park" d="M60 40h120v90H60zM400 60h110v80H400zM330 310h120v80H330z" />
      <path className="is-street" d="M-10 160h600M220-10v400M350-10v400M-10 80l600 130M100-10l40 400M520-10l-60 400" />
      <path className="is-way" d="M112 104l108 27v29h130v-86l130 28" />
      <circle className="is-from" cx="112" cy="104" r="11" />
      <circle className="is-to" cx="480" cy="102" r="17" />
      <circle className="is-now" cx="350" cy="136" r="14" />
    </svg>
  )
}

function Login() {
  const { state } = useShopPage()
  return (
    <>
      <At name="art" className="shop-login-art">{LOGIN_ART.map(p => <Tile key={p.sku} product={p} />)}</At>
      <At name="title" className="shop-h1">Sign in</At>
      <At name="subtitle" className="shop-sub">Your orders, wishlist and saved cart.</At>
      <Field name="email" />
      <Field name="password" />
      <At name="forgot" className="shop-link is-right">Forgot password</At>
      <At name="signIn" className={`shop-button is-large${state.signingIn ? ' is-busy' : ''}`}>{state.signingIn ? <><Spinner ms={state.spinMs} />Signing in</> : 'Sign in'}</At>
      <At name="loginError" className="shop-alert"><CircleAlert /><div><b>That email and password do not match.</b></div></At>
      <At name="createAccount" className="shop-button is-quiet">Create an account</At>
    </>
  )
}

function Account() {
  return (
    <>
      <Mine on="wishlist" title="Your account" subtitle="Your details and what you saved" />
      <At name="details" className="shop-panel shop-details">
        <div className="shop-panel-title">Details</div>
        {['Email', 'Phone', 'Address'].map(l => <span key={l}>{l}</span>)}
      </At>
      <Private name="accountEmail" lines={[FIELDS.email.sample]} />
      <Private name="accountPhone" lines={['000 000 0000']} />
      <Private name="accountAddress" lines={[DELIVER_TO.join(' ')]} />
      <At name="wishTitle" className="shop-h2">Wishlist</At>
      <Cards />
    </>
  )
}

const PAGES = { home: Home, search: Search, product: Product, cart: Cart, checkout: Checkout, confirmed: Confirmed, orders: Orders, order: Order, login: Login, account: Account }

/** The page `screen` names. */
export default function ShopPageBody({ screen }) {
  const Body = PAGES[screen]
  return <Body />
}
