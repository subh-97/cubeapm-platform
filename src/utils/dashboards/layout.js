// Arranging panels on the grid without a mouse, and keeping the stored layout
// the same as the drawn one (docs/decisions/dashboards.md, "Arranging").
//
// react-grid-layout compacts what it DRAWS (vertical compaction: every panel
// floats up until it meets another), but it only reports a layout back after a
// drag or a resize. Anything the builder changes itself — a panel added,
// dropped, cloned, removed or nudged from the keyboard — goes through the
// grid's own `compact` here, so the layout saved is exactly the one on screen
// and "the first free space" means the same thing to both.

import { compact, moveElement } from 'react-grid-layout/build/utils'
import { GRID } from './model.js'

const overlapsX = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w

const strip = l => ({ i: l.i, x: l.x, y: l.y, w: l.w, h: l.h, ...(l.minW ? { minW: l.minW } : null), ...(l.minH ? { minH: l.minH } : null) })

/** The layout as the grid draws it: compacted upward, in the order given. */
export function compactLayout(layouts, cols = GRID.cols) {
  return compact(layouts.map(l => ({ ...l })), 'vertical', cols).map(strip)
}

const sameLayout = (a, b) => a.length === b.length && a.every((l, k) => l.i === b[k].i && l.x === b[k].x && l.y === b[k].y && l.w === b[k].w && l.h === b[k].h)

/**
 * The arrow-key moves a focused panel takes (study §4 has no keyboard path at
 * all): 'left' / 'right' a column, 'up' / 'down' past the nearest panel above
 * or below it (vertical compaction would undo a one-row move into empty space,
 * so a vertical move is a swap), and 'wider' / 'narrower' / 'taller' /
 * 'shorter' a column or a row, never below the type's minimum or past the
 * grid's edge.
 *
 * `layouts` is [{ i, x, y, w, h, minW?, minH? }]. Returns the whole compacted
 * layout after the move, or null when the panel cannot go that way.
 */
export function nudgeLayout(layouts, id, action, cols = GRID.cols) {
  const start = compactLayout(layouts, cols)
  const items = start.map(l => ({ ...l }))
  const me = items.find(l => l.i === id)
  if (!me) return null
  switch (action) {
    case 'left': me.x = Math.max(0, me.x - 1); break
    case 'right': me.x = Math.min(cols - me.w, me.x + 1); break
    case 'narrower': me.w = Math.max(me.minW ?? 1, me.w - 1); break
    case 'wider':
      if (me.x + me.w < cols) me.w += 1
      else if (me.x > 0) { me.x -= 1; me.w += 1 }
      break
    case 'shorter': me.h = Math.max(me.minH ?? 1, me.h - 1); break
    case 'taller': me.h += 1; break
    case 'up': {
      const above = items
        .filter(o => o !== me && overlapsX(o, me) && o.y + o.h <= me.y)
        .sort((a, b) => (b.y + b.h) - (a.y + a.h) || a.x - b.x)[0]
      if (!above) return null
      const top = above.y
      above.y = top + me.h
      me.y = top
      break
    }
    case 'down': {
      const below = items
        .filter(o => o !== me && overlapsX(o, me) && o.y >= me.y + me.h)
        .sort((a, b) => a.y - b.y || a.x - b.x)[0]
      if (!below) return null
      const top = me.y
      me.y = top + below.h
      below.y = top
      break
    }
    default:
      return null
  }
  const out = compactLayout(items, cols)
  return sameLayout(out, start) ? null : out
}

/**
 * A panel added where it was dropped (or where the first free space is), by
 * the steps the grid itself runs while a panel is dragged there: it goes in
 * below everything, is moved to the spot — pushing down whatever it lands on,
 * so it ends up where its placeholder was shown rather than under the panel it
 * was dropped onto — and the whole layout is compacted.
 */
export function withPanelAt(layouts, item, cols = GRID.cols) {
  const w = Math.min(Math.max(1, item.w), cols)
  const x = Math.min(Math.max(0, item.x), cols - w)
  const items = compactLayout(layouts, cols).map(l => ({ ...l }))
  const bottom = items.reduce((m, l) => Math.max(m, l.y + l.h), 0)
  const added = { ...item, x, w, y: bottom }
  items.push(added)
  const moved = moveElement(items, added, x, Math.max(0, item.y), true, false, 'vertical', cols, false)
  return compactLayout(moved, cols)
}

/** Where a panel sits, in words a screen reader can say after a move. */
export function describeLayout(l, cols = GRID.cols) {
  return `${l.w} of ${cols} columns wide and ${l.h} rows tall, at column ${l.x + 1}, row ${l.y + 1}`
}
