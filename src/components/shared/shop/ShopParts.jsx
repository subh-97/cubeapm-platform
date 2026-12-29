import { Check, Minus, Plus, Star } from 'lucide-react'
import ProductArt from './ProductArt'
import { useShopPage } from './shopPage'
import { fieldValue } from './shopLayout'
import { FIELDS, cartTotals, money, productForSku, toneLabel } from './shopCatalogue'

// The pieces the shop's pages are built from. Every one is a div or a span:
// this is a picture of a page, and nothing in it can be focused or pressed.

/**
 * One part of the page, at the box shopLayout.js gives its name; nothing when
 * this page has no such box. A box that is a target carries its name in the
 * markup, and one the recording hid says how.
 */
export function At({ name, className = '', children }) {
  const { boxes, state } = useShopPage()
  const box = boxes[name]
  if (!box) return null
  const mark = `${state.focus === name ? ' is-focused' : ''}${state.pressed === name ? ' is-pressed' : ''}${box.ghost ? ' is-ghost' : ''}`
  return (
    <div
      className={`shop-at ${className}${mark}`}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
      data-shop-target={box.target ? name : undefined}
      data-shop-masked={box.masked}
    >
      {children}
    </div>
  )
}

export const Caret = () => <span className="shop-caret" />

/** A drawn product on its department's ground. */
export function Tile({ product, tone, className = '' }) {
  return (
    <div className={`shop-tile shop-cat-${product.category} shop-tone-${tone ?? product.tones[0]} ${className}`}>
      <ProductArt art={product.art} />
    </div>
  )
}

/** One star and the score; `full` is five stars, the reviews and the stock `code`. */
export function Rating({ product, full, code }) {
  return (
    <span className="shop-rating">
      {full
        ? Array.from({ length: 5 }, (_, i) => <Star key={i} className={i < Math.round(product.rating) ? 'is-lit' : ''} />)
        : <Star className="is-lit" />}
      <b>{product.rating.toFixed(1)}</b>
      <span>{full ? `${product.reviews} reviews` : `(${product.reviews})`}</span>
      {code && <span className="shop-code">{code}</span>}
    </span>
  )
}

export function Card({ product }) {
  return (
    <At name={`product-${product.sku}`} className="shop-card">
      <Tile product={product} />
      <div className="shop-card-name">{product.name}</div>
      <div className="shop-card-foot"><b>{money(product.cents)}</b><Rating product={product} /></div>
    </At>
  )
}

/** Every product card this page has a box for. */
export function Cards() {
  const { boxes } = useShopPage()
  return Object.values(boxes).filter(b => b.product).map(b => <Card key={b.product.sku} product={b.product} />)
}

// A bullet is this wide at the field's type size; more than fit are not drawn.
const BULLET = 11
export function Field({ name, blocked }) {
  const { boxes, state } = useShopPage()
  const value = fieldValue(state, name)
  if (blocked) return <At name={name} />
  const room = Math.floor((boxes[name].w - 48) / BULLET)
  return (
    <At name={name} className={`shop-field${value.masked ? ' is-masked' : ''}`}>
      <span className="shop-field-label">{FIELDS[name].label}</span>
      {value.bullets > 0 && <span className="shop-bullets">{'•'.repeat(Math.min(value.bullets, room))}</span>}
      {value.text && <span className="shop-field-text">{value.text}</span>}
      {state.focus === name && <Caret />}
    </At>
  )
}

/** Text the site marks private: as written, or bullets in a recording that hides it. */
export function Private({ name, lines }) {
  const { boxes } = useShopPage()
  const masked = Boolean(boxes[name]?.masked)
  const room = Math.floor(((boxes[name]?.w ?? 0) - 24) / BULLET)
  return (
    <At name={name} className={`shop-private${masked ? ' is-masked' : ''}`}>
      {lines.map((text, i) => <div key={i}>{masked ? <span className="shop-bullets">{'•'.repeat(Math.min(text.length, room))}</span> : text}</div>)}
    </At>
  )
}

/** A line of a cart or an order, small: picture, name, how many, what it comes to. */
export function MiniLine({ name, line }) {
  const product = productForSku(line.sku)
  return (
    <At name={name} className="shop-mini">
      <Tile product={product} tone={line.tone} />
      <div className="shop-mini-text">
        <b>{product.name}</b>
        <span>{optionsOf(line, product)}{line.qty > 1 ? ` · ${line.qty} of them` : ''}</span>
      </div>
      <b className="shop-mini-price">{money(product.cents * line.qty)}</b>
    </At>
  )
}

/** The line of a cart, with its stepper. */
export function CartLine({ index, line }) {
  const product = productForSku(line.sku)
  return (
    <>
      <At name={`line-${index}`} className="shop-line">
        <Tile product={product} tone={line.tone} />
        <div className="shop-line-text"><b>{product.name}</b><span>{optionsOf(line, product)}</span></div>
        <b className="shop-line-price">{money(product.cents * line.qty)}</b>
      </At>
      <At name={`qtyMinus-${index}`} className="shop-step"><Minus /></At>
      <At name={`qty-${index}`} className="shop-qty">{line.qty}</At>
      <At name={`qtyPlus-${index}`} className="shop-step"><Plus /></At>
      <At name={`remove-${index}`} className="shop-link">Remove</At>
    </>
  )
}

const optionsOf = (line, product) => [toneLabel(line.tone ?? product.tones[0]), line.size && `Size ${line.size}`].filter(Boolean).join(', ')

/** Subtotal, delivery and total; or the total alone. */
export function Totals({ lines, brief }) {
  const { subtotal, delivery, total } = cartTotals(lines)
  return (
    <div className="shop-totals">
      {!brief && <div><span>Subtotal</span><span>{money(subtotal)}</span></div>}
      {!brief && <div><span>Delivery</span><span>{delivery ? money(delivery) : 'Free'}</span></div>}
      <div className="shop-total"><span>Total</span><b>{money(total)}</b></div>
    </div>
  )
}

export function Tick({ className = '' }) {
  return <span className={`shop-tick ${className}`}><Check strokeWidth={3} /></span>
}

/** The wait after a press: an arc, turned by how long the wait has lasted so a paused replay holds still. */
export function Spinner({ ms = 0 }) {
  return (
    <svg className="shop-spinner" viewBox="0 0 24 24" focusable="false" style={{ transform: `rotate(${Math.round((ms % 900) / 900 * 360)}deg)` }}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </svg>
  )
}
