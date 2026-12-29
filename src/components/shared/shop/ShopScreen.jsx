import { memo } from 'react'
import { Lock, Search, ShoppingBag, UserRound } from 'lucide-react'
import ShopPageBody from './ShopPages'
import { At, Caret, Tick, Tile } from './ShopParts'
import { ShopPage, useShopPage } from './shopPage'
import { cartOf, describeScreen, layoutOf, viewportOf } from './shopLayout'
import { SHOP_NAME, cartTotals, money, productForSku } from './shopCatalogue'
import './shop.css'

/** The bar over every page, with whatever is fixed to the window under it. */
function Bars() {
  const { screen, state, boxes, mobile } = useShopPage()
  // Just paid: the cart is what was bought, and it is empty again.
  const { items, total } = cartTotals(screen === 'confirmed' ? [] : cartOf(screen, state))
  return (
    <div className="shop-fixed">
      <At name="head" className="shop-head" />
      <At name="logo" className="shop-logo"><LogoMark />{SHOP_NAME}</At>
      <At name="secure" className="shop-secure"><Lock />{mobile ? 'Secure' : screen === 'login' ? 'Secure sign-in' : 'Secure checkout'}</At>
      <At name="search" className="shop-search">
        {state.query ? <span>{state.query}</span> : state.focus !== 'search' && <span className="is-hint">Search the shop</span>}
        {state.focus === 'search' && <Caret />}
      </At>
      <At name="searchGo" className="shop-search-go"><Search /></At>
      <At name="account" className="shop-head-item"><UserRound />{!mobile && (state.user || state.userId ? 'Account' : 'Sign in')}</At>
      <At name="cart" className="shop-head-item"><ShoppingBag />{!mobile && 'Cart'}{items > 0 && <b>{items}</b>}</At>
      <At name="bar" className="shop-bar" />
      {boxes.bar && <At name="addToCart" className="shop-button is-large">{state.added ? <><Tick />Added to cart</> : 'Add to cart'}</At>}
      {boxes.bar && <At name="checkout" className="shop-button is-large">Checkout, {money(total)}</At>}
      {state.added && <Added />}
    </div>
  )
}

/** What the shop says when something goes into the cart: the product, and the two ways on. */
function Added() {
  const { state } = useShopPage()
  const product = productForSku(state.sku ?? state.cart?.[state.cart.length - 1]?.sku)
  const line = state.cart?.find(l => productForSku(l.sku) === product)
  return (
    <>
      <At name="toast" className="shop-toast">
        <Tile product={product} tone={state.tone ?? line?.tone} />
        <div><b><Tick />Added to your cart</b><span>{product.name}</span><span>{money(product.cents)}</span></div>
      </At>
      <At name="viewCart" className="shop-button is-quiet">View cart</At>
      <At name="toastCheckout" className="shop-button">Checkout</At>
    </>
  )
}

/** The shop's own mark: a bag's handle over a cube's corner. */
function LogoMark() {
  return (
    <svg viewBox="0 0 32 32" focusable="false">
      <path className="is-handle" d="M11 12V9a5 5 0 0 1 10 0v3" />
      <path className="is-left" d="M4 11l12 5v13L6 25a3 3 0 0 1-2-3z" />
      <path className="is-right" d="M28 11l-12 5v13l10-4a3 3 0 0 0 2-3z" />
    </svg>
  )
}

/**
 * One page of the recorded storefront, drawn at the recorded browser's own
 * size: 1280 by 800, or 390 by 844. ScaledStage fits it to where it is shown.
 * It is a picture: one image to a screen reader, with nothing in it to focus.
 * The shop has its own colours, the same in both of CubeAPM's themes.
 *
 *   screen    one of SHOP_SCREENS
 *   viewport  'desktop' | 'mobile'
 *   state     what is on the page, all of it optional:
 *     scrollY    how far down the page, held to its height
 *     focus      the target the caret is in; `pressed` the one held down
 *     query      the search, typed or searched for; `category` a department's page
 *     sku, tone, size, view, saved   the product page's choices
 *     added      the product just went into the cart
 *     cart       [{ sku, qty, tone?, size? }]
 *     fields     { email: 'typed text' } or { email: 24 }, a length alone
 *     mask       true, or { fields, text, blocked }: what the recording hid
 *     paying, signingIn, spinMs   waiting, and for how long so far
 *     failed     the payment or the sign-in was refused, the search did not
 *                work, or an orders page could not be refreshed
 *     waiting    the search has not answered yet
 *     also       a product to list on a page that is about others: { also: sku }
 *     user, userId, orderId, trackingId   whose page, and which order's
 *     orders     the ids on the list of orders, when they are not the user's own
 *     placed     { id, lines }, the order just paid for, on top of that list
 */
function ShopScreen({ screen, state = {}, viewport = 'desktop', className = '' }) {
  const { page, boxes, height, scrollY } = layoutOf(screen, state, viewport)
  const { w, h } = viewportOf(viewport)
  const mobile = viewport === 'mobile'
  return (
    <ShopPage.Provider value={{ screen: page, state, boxes, mobile }}>
      <div className={`shop shop--${mobile ? 'mobile' : 'desktop'} ${className}`} style={{ width: w, height: h }} role="img" aria-label={describeScreen(page, state)} data-shop-screen={page}>
        <div className="shop-page" style={{ height, transform: scrollY ? `translateY(${-scrollY}px)` : undefined }} aria-hidden="true">
          <ShopPageBody screen={page} />
          <At name="foot" className="shop-foot"><b>{SHOP_NAME}</b><span>Delivery</span><span>Returns</span><span>Help</span></At>
        </div>
        <div aria-hidden="true"><Bars /></div>
      </div>
    </ShopPage.Provider>
  )
}

// A replay moves its cursor sixty times a second over a page that changes every few seconds.
export default memo(ShopScreen)
