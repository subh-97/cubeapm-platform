import { createContext } from 'react'
import { infraColor, RESOURCE_COLORS } from '@/utils/chartPalette'

// What every Infrastructure view is built from, whichever file it lives in:
// the page's window, and how a card is drawn from a window's rows. It moved out
// of pages/InfraView.jsx, as it was, when Kafka and Nginx became views of their
// own (components/infra/), so their cards and the older sources' are one kind.

// The window every chart on this page draws, the setter a drag commits to, and
// the syncId that lines the charts of one view up on the same instant.
//
// Infrastructure nests deeply - source → node → pod, and each level carries its
// own charts - so threading three props the whole way down would touch every
// component on the page to tell them all the same thing. The page publishes
// them once instead, and a chart asks for them where it is drawn.
export const InfraTime = createContext({ win: null, setTimeRange: () => {}, syncId: undefined })

// One build of a window's rows, however many cards ask for it. While a
// Compare is open every card of the view asks for the earlier window's rows on
// each render, and a host fleet is 64 hosts of six series wanted by three
// cards. Keyed on the window OBJECT, which the page memoises per range and
// shiftWindow per range and shift, so each window is built once and dropped
// with it. The page reads its own rows through the same caches, so a card and
// its Compare cannot be fed by two derivations.
export function perWindow(build) {
  const built = new WeakMap()
  return win => {
    if (!built.has(win)) built.set(win, build(win))
    return built.get(win)
  }
}

// The row a window holds under a name. A host, a node or a pod is selected by
// NAME (see InfraView), so another window's copy of it is found the same way.
export const named = (rowsAt, key, name) => w => rowsAt(w).find(r => r[key] === name) ?? null

/**
 * A card drawn from one row (the host, node or pod a page is on), as its
 * props: what `of` makes of the page's row, and the card's `forWindow`, what
 * `of` makes of the row `rowIn(w)` finds in another window. One function for
 * both, so the earlier chart of a Compare cannot drift from the card above it.
 *
 * A row the other window does not hold draws nothing rather than the page's:
 * `none` is the card's empty chart (CardChart reads null as no series).
 */
export const rowCard = (row, rowIn, none = null) => of => ({
  ...of(row),
  forWindow: w => {
    const r = rowIn(w)
    return r ? of(r) : none
  },
})

/** A card drawn from the window alone (a view's own series), as rowCard is from a row. */
export const windowCard = win => of => ({ ...of(win), forWindow: of })

// One reading, labelled with what it was read from: a single-series card has no
// legend, so its tooltip row names the host, node or pod instead, as the
// Runtime tab's names the host.
export const one = (label, rows) => [{ key: 'value', label, color: RESOURCE_COLORS.used, rows }]

// A fleet's names, busiest first by the window's mean of `dataKey`. Ties keep
// the data's own order.
export const busiestFirst = (rows, nameKey, dataKey) => rows
  .map((r, i) => i)
  .sort((a, b) => rows[b][dataKey] - rows[a][dataKey])
  .map(i => rows[i][nameKey])

// A fleet card's lines over `rows`, in `order`. A host's colour is keyed on its
// place in the data, which every window lists in one order, so a host keeps
// its colour on all three cards and in both charts of a Compare. `seriesOf(row)`
// is the series the card draws.
export function fleetLines(rows, nameKey, seriesOf, order) {
  const at = new Map(rows.map((r, i) => [r[nameKey], i]))
  return order.filter(name => at.has(name)).map(name => {
    const i = at.get(name)
    return { key: name, label: name, color: infraColor(i), rows: seriesOf(rows[i]) }
  })
}

// The columns a table's ⋮ menu offers an alert and an exploration on: the
// measured ones, not the name columns a row is identified by.
export const metricLabels = columns => columns.filter(c => c.align !== 'left').map(c => c.label)

// A tick with the figures to tell ticks apart, for a reading well under one: a
// system pod's axis steps by 0.00005 cores, which four decimals print as 0.0001
// twice, and a consumer group's members over a week by 0.035, which two print
// as 0.04.
export const fmtFineTick = v => (v == null || Number.isNaN(v) ? '' : v === 0 ? '0' : String(+v.toPrecision(3)))
