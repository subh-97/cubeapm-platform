import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clsx } from 'clsx'
import { useMeasuredWidth } from '@/components/charts/useTimeFocus'
import { layoutFlame } from '@/utils/flame'
import './flame-graph.css'

const ROW_PX = 19
// JetBrains Mono at 11px, with the box's padding taken off its width first.
const CHAR_PX = 6.65
const PAD_PX = 9
// Until the graph has been measured: about its width at 1440.
const FIRST_WIDTH = 1040

// The longest spelling that fits, and none rather than two or three letters.
function labelFor(names, px) {
  const room = (px - PAD_PX) / CHAR_PX
  return names.find(n => n.length <= room) ?? (room >= 5 ? names.at(-1) : '')
}

const depthOf = node => 1 + node.children.reduce((d, c) => Math.max(d, depthOf(c)), 0)

const paintStyle = ({ hue, amount }) => ({ '--fg-hue': hue, '--fg-amount': `${amount}%` })

/** The words for the colours under a graph: a square and a label each, then a sentence. */
export function FlameLegend({ items, note }) {
  if (!items.length && !note) return null
  return (
    <div className="fg-legend">
      {items.length > 0 && (
        <ul className="fg-legend-items">
          {items.map(i => (
            <li key={i.label}><span className="fg-swatch" style={paintStyle(i)} aria-hidden="true" />{i.label}</li>
          ))}
        </ul>
      )}
      {note && <p className="fg-legend-note">{note}</p>}
    </div>
  )
}

// Under the pointer, or under the frame the keyboard is on.
function FlameTip({ at, children }) {
  const ref = useRef(null)
  const [pos, setPos] = useState(null)
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = ref.current
    const left = Math.max(8, Math.min(at.x, window.innerWidth - w - 8))
    const top = at.y + h + 8 > window.innerHeight ? at.over - h : at.y
    setPos({ left, top: Math.max(8, top) })
  }, [at])
  return createPortal(
    <div ref={ref} className="fg-tip" style={pos ?? { left: -9999, top: 0 }} aria-hidden="true">{children}</div>,
    document.body,
  )
}

/**
 * A flame graph: a tree of functions as nested boxes, each as wide as what it
 * holds, standing on the one that called it. HTML boxes rather than SVG, so a
 * label is text and the focus is the browser's own.
 *
 *   tree       a node of utils/flame: { name, value, children, … }
 *   label      what the graph is of, for a screen reader
 *   down       draw the root at the top and grow down, for "what it calls"
 *   zoom       the address (utils/flame frameId) of the frame that fills the
 *              width, '' for the whole; onZoom(id) asks for another
 *   onPick     (node) a click opens the function somewhere else instead, or is
 *              answered false when it has nothing to do
 *   namesOf    (node) its spellings, longest first
 *   paint      (node) { hue, amount }: a colour, and how much of it, in percent
 *   dims       (node) whether to fade it; matches (node), whether to outline it
 *   sayOf      (node) its name and figures, for a screen reader
 *   tipOf      (node) the same as the hover text's lines
 *   legend     [{ label, hue, amount }], and legendNote a sentence after it
 *
 * One Tab stop. The arrows go to what is drawn beyond a frame (its widest), back
 * toward the root, and along the row; Home is the root, Enter or Space the
 * click, and Escape one step out of a zoom. It is not taken when there is no
 * zoom, so it still closes whatever is around the graph.
 */
export default function FlameGraph({
  tree, label, down = false, zoom = '', onZoom, onPick, namesOf, paint, dims, matches, sayOf, tipOf, legend = [], legendNote,
}) {
  const hintId = useId()
  const [box, measured] = useMeasuredWidth()
  const width = measured || FIRST_WIDTH
  const { boxes, zoomed } = useMemo(() => layoutFlame(tree, { zoom, width }), [tree, zoom, width])
  // As tall as the whole tree whatever is zoomed, so the page under it stays put.
  const rows = useMemo(() => depthOf(tree), [tree])

  // The Tab stop: the last frame that had the focus, and in another tree the
  // one that fills the width again.
  const [stop, setStop] = useState({ tree, id: null })
  const wanted = stop.tree === tree ? stop.id : null
  const active = boxes.some(b => b.id === wanted) ? wanted : (zoomed?.id ?? '')

  const [tip, setTip] = useState(null)
  const shown = tip && tip.tree === tree ? boxes.find(b => b.id === tip.id) : null
  useEffect(() => {
    if (!tip) return undefined
    const close = () => setTip(null)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) }
  }, [tip])

  const elementOf = useCallback(id => box.current?.querySelector(`[data-frame="${id}"]`), [box])

  // The root is the last row of a graph that grows up, so that is what a graph
  // taller than its box opens on.
  useLayoutEffect(() => {
    const scroller = box.current?.parentElement
    if (scroller && !down) scroller.scrollTop = scroller.scrollHeight
  }, [box, down, tree])

  // Zooming out can leave the frame that was pressed too narrow to draw, and the
  // focus with nowhere to be.
  const pressed = useRef(false)
  useLayoutEffect(() => {
    if (pressed.current && document.activeElement === document.body) elementOf(active)?.focus()
    pressed.current = false
  }, [active, boxes, elementOf])

  // Only a press that draws the graph again: after one that did nothing, a
  // window resized much later would take the focus here.
  const act = useCallback((b) => {
    if (!onPick && b.id === zoom) return
    pressed.current = true
    if (!onPick) onZoom?.(b.id)
    else if (onPick(b.node) === false) pressed.current = false
  }, [onPick, onZoom, zoom])

  const goTo = (b) => {
    if (!b) return
    setStop({ tree, id: b.id })
    elementOf(b.id)?.focus()
  }

  const onKeyDown = (e) => {
    const now = boxes.find(b => b.id === active)
    if (!now || e.metaKey || e.ctrlKey || e.altKey) return
    const row = boxes.filter(b => b.depth === now.depth).sort((a, b) => a.x - b.x)
    const beside = step => row[row.indexOf(now) + step]
    const beyond = () => boxes.filter(b => b.parentId === now.id && b.depth === now.depth + 1).sort((a, b) => b.w - a.w)[0]
    const under = () => (now.depth > 0 ? boxes.find(b => b.id === now.parentId && b.depth === now.depth - 1) : null)
    const keys = {
      ArrowUp: () => goTo(down ? under() : beyond()),
      ArrowDown: () => goTo(down ? beyond() : under()),
      ArrowLeft: () => goTo(beside(-1)),
      ArrowRight: () => goTo(beside(1)),
      Home: () => goTo(boxes[0]),
      Enter: () => act(now),
      ' ': () => act(now),
    }
    if (e.key === 'Escape') {
      if (tip) setTip(null)
      if (!zoomed) return
      pressed.current = true
      onZoom?.(boxes.find(b => b.id === zoomed.id).parentId ?? '')
    } else if (keys[e.key]) keys[e.key]()
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const frameAt = e => e.target.closest?.('[data-frame]')
  const onFocus = (e) => {
    const el = frameAt(e)
    if (!el) return
    setStop({ tree, id: el.dataset.frame })
    // Only for the keyboard: a click has the pointer's own.
    if (!el.matches(':focus-visible')) return
    const r = el.getBoundingClientRect()
    setTip({ tree, id: el.dataset.frame, x: r.left, y: r.bottom + 6, over: r.top - 6 })
  }

  const drawn = useMemo(() => boxes.map((b) => {
    const px = b.w * width
    return (
      <div
        key={b.id || 'root'}
        data-frame={b.id}
        role="treeitem"
        aria-level={b.depth + 1}
        aria-label={sayOf(b.node)}
        aria-selected={b.id === (zoomed?.id ?? '')}
        tabIndex={b.id === active ? 0 : -1}
        className={clsx('fg-box', dims?.(b.node) ? 'is-dim' : b.ancestor && 'is-under', matches?.(b.node) && 'is-match')}
        style={{
          left: `${b.x * 100}%`,
          width: `calc(${b.w * 100}% - 1px)`,
          top: (down ? b.depth : rows - 1 - b.depth) * ROW_PX,
          ...paintStyle(paint(b.node)),
        }}
        onClick={() => act(b)}
      >
        {labelFor(namesOf(b.node), px)}
      </div>
    )
  }), [boxes, width, active, zoomed, rows, down, sayOf, dims, matches, paint, namesOf, act])

  return (
    <div className="fg">
      <p id={hintId} className="sr-only">
        Flame graph. Use the arrow keys to move between functions, Enter to {onPick ? 'open one' : 'zoom'}.
      </p>
      <div className="fg-scroll">
        <div
          ref={box}
          className="fg-boxes"
          role="tree"
          aria-label={label}
          aria-describedby={hintId}
          style={{ height: rows * ROW_PX }}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          onBlur={() => setTip(null)}
          onMouseMove={(e) => {
            const el = frameAt(e)
            setTip(el ? { tree, id: el.dataset.frame, x: e.clientX + 12, y: e.clientY + 16, over: e.clientY - 10 } : null)
          }}
          onMouseLeave={() => setTip(null)}
        >
          {drawn}
        </div>
      </div>
      <FlameLegend items={legend} note={legendNote} />
      {shown && <FlameTip at={tip}>{tipOf(shown.node)}</FlameTip>}
    </div>
  )
}
