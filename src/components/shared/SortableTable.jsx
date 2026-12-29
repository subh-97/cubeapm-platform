import { sortAfter, sortedBy, useSortedRows } from '@/hooks/useSortedRows'
import { useRevealRows } from '@/hooks/useRevealRows'
import './sortable-table.css'

// The table pieces the service, Home, Infrastructure and Browser pages share,
// so a table reads the same wherever it is: headers that sort (with
// useSortedRows in hooks/), a percentage drawn as its figure over a bar, and
// SortableTable, which builds a whole table from a list of columns. The table
// itself is a plain <table>; its look (header type, right-aligned figures, row
// lines and column rules) comes from the global th/td rules in index.css.

// The arrow in a sortable header: it follows the active direction ('desc' or
// 'asc'), and is faint with none, so the control is discoverable before the
// first click. On its own for a list whose headers are not <th> (Traces').
export function SortArrow({ dir = null }) {
  return (
    <svg className={`sortable-th-arrow${dir ? ' active' : ''}${dir === 'asc' ? ' asc' : ''}`}
      viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M9 13l3 3 3-3" />
    </svg>
  )
}

// A header cell that participates in column sorting.
//
// The whole cell sorts on a click, as it always has. The label is also a real
// <button>, drawn as the label it was (sortable-table.css), so the sort is a
// Tab stop that Enter and Space press: its click bubbles to the cell's, the
// one place the toggle lives. `info` (a column's ⓘ) sits after the label and
// outside that button — a button inside a button is not one control for a
// screen reader, and the ⓘ must never sort.
export function SortableTh({ sortKey, sort, onToggle, children, align = 'right', style, info }) {
  const active = sort?.key === sortKey
  const dir = active ? sort.dir : null
  return (
    <th
      className="sortable-th"
      style={{ textAlign: align, cursor: 'pointer', userSelect: 'none', ...style }}
      onClick={() => onToggle(sortKey)}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <span className={`sortable-th-inner${align === 'left' ? ' align-left' : ''}`}>
        <span><button type="button" className="sortable-th-btn">{children}</button>{info}</span>
        <SortArrow dir={dir} />
      </span>
    </th>
  )
}

// A percentage cell: the figure on top and a thin bar beneath it (.cell-bar's
// column-reverse puts the bar second). `fill` is the bar's width in percent,
// passed separately because a small rate is drawn scaled up to stay visible
// (error % is drawn ×12). The bar is always the brand colour: a table cell
// does not say how severe its value is.
export function CellBar({ fill, children }) {
  return (
    <span className="cell-bar">
      <span className="track"><span className="fill" style={{ width: `${Math.max(0, Math.min(100, fill))}%`, background: 'var(--brand)' }} /></span>
      <span>{children}</span>
    </span>
  )
}

// A column's ⓘ sits in its header, and a header sorts on click. The wrapper
// keeps a click on the ⓘ (or anywhere around it) from reaching the header, so
// opening an explanation never reorders the table. The bubble InfoTip draws is
// a child of this span too, so it would inherit the header's type - uppercase,
// unwrapped, right-aligned - and an explanation set like that is hard to read;
// the span puts body text back for everything inside it.
const TH_INFO_STYLE = {
  display: 'inline-flex', alignItems: 'center', marginLeft: 4, verticalAlign: 'middle',
  textTransform: 'none', whiteSpace: 'normal', textAlign: 'left', letterSpacing: 'normal',
}
const stopClick = e => e.stopPropagation()

// A header cell's own style: a left-aligned column says so, and a column with a
// set `width` holds it. Nothing at all for a plain right-aligned column, so its
// <th> carries no style attribute, as it never has.
function thStyle(c) {
  if (c.align !== 'left' && c.width == null) return undefined
  return {
    ...(c.align === 'left' ? { textAlign: 'left' } : null),
    ...(c.width != null ? { width: c.width } : null),
  }
}

// The table every list of figures is built from: the Infrastructure page's
// tables, and the Browser page's Page Views, Ajax Calls and Web Vitals tables.
// It is a plain <table> whose headers sort, names and identifiers in mono on
// the left, figures right-aligned in the body face, a percentage as its figure
// over a brand bar (CellBar), and nothing that colours or marks a row by how
// bad its values are. A column is
//   { key, label, render?, align?: 'left', mono?, sortKey?, sortable?, clip?,
//     title?, width?, info? }
// `sortKey` names the field to order by when what is shown is formatted (bytes,
// a rate with its unit); `sortable: false` marks a column with nothing to order
// by. `clip` caps a long name at that many px and ends it in an ellipsis, with
// `title` giving the whole of it on hover, as the service page's Endpoint
// column does. `width` sets the column's width (the service page gives its
// Endpoint column 360px, because the route is what a reader scans by). `info`
// is a node - an InfoTip - drawn after the label, explaining what the column
// measures. A table of one record, or of none, passes sortable={false}.
//
// `defaultSort` and `defaultDir` are the order before anyone clicks a header;
// with no `defaultSort` the rows keep the order they came in, which is how a
// caller hands over an order no single column expresses (worst rating first,
// then the largest figure). `className` is added to the scroller, for a page's
// own table rules. The scroller is .table-scroll, which lets a table wider than
// its panel scroll sideways instead of losing its last columns. `selectedKey`
// is the rowKey of a row the page has picked (a pod's container), drawn as
// picked; left out, no row is. A long table draws twenty rows, then twenty
// more as its end scrolls near (useRevealRows); a picked row is drawn wherever
// it sorts. `onSort` is told the order a header click leaves the table in,
// { key, dir } or null once a third click gives it up, so a page's Download CSV
// can hand over the rows as they stand on screen; the table still owns the sort.
//
// `tree` turns the table into a tree of rows, opened and closed in place:
//   { childrenOf: row => row[] | undefined, expanded: Set<rowKey>, onToggle: key => void, sortChildren? }
// `rows` are then the roots. A header click orders the roots alone; a row's
// children keep the order childrenOf gives and always sit under it, at any
// depth. `sortChildren` has the click order every row's children as well, for
// a tree whose roots only group the rows the columns are about; a root with
// nothing in the column clicked then sorts last, in the order it was given.
// Which rows are open is the page's (`expanded`, changed through `onToggle`),
// so it can open one from elsewhere or keep it across a reload. The first
// column draws a guide per level (the trace waterfall's), then a chevron for a
// row with children or a blank its width for one without, then its content.
// The table is a treegrid: each row says its level, and a row with children
// whether it is open. Without `tree` nothing here changes: the same table, row
// for row and attribute for attribute.
export function SortableTable({ columns, rows, rowKey, defaultSort = null, defaultDir = 'desc', onRowClick, empty, sortable = true, className, selectedKey, tree, onSort }) {
  const { rows: sorted, sort, toggle } = useSortedRows(rows, defaultSort, defaultDir)
  const press = onSort ? key => { toggle(key); onSort(sortAfter(sort, key)) } : toggle
  // What is on screen, in order: the sorted rows, or in a tree the roots each
  // followed by whatever of theirs is open.
  const childrenOf = tree?.sortChildren && sort ? r => sortedBy(tree.childrenOf(r) ?? [], sort) : tree?.childrenOf
  const visible = tree ? flattenTree(sorted, childrenOf, tree.expanded, rowKey) : sorted
  const rowOf = tree ? n => n.row : r => r
  // A new list starts again at twenty when the roots change (a search); a
  // row opened or closed keeps what is drawn, so opening one far down does
  // not cut the list short under the reader.
  const { rows: drawn, sentinel } = useRevealRows(
    visible,
    selectedKey == null ? -1 : visible.findIndex(v => rowKey(rowOf(v)) === selectedKey),
    sorted.length,
  )
  const infoOf = c => (c.info != null
    ? <span className="sortable-th-info" style={TH_INFO_STYLE} onClick={stopClick}>{c.info}</span>
    : null)
  const contentOf = (c, r) => (c.render ? c.render(r) : r[c.key])
  const cellOf = (c, r, content = contentOf(c, r)) => (c.clip
    ? <span className="cell-clip" style={{ maxWidth: c.clip }} title={c.title?.(r)}>{content}</span>
    : content)
  const tdStyle = c => (c.align === 'left' ? { textAlign: 'left' } : undefined)
  const trClass = r => (selectedKey != null && rowKey(r) === selectedKey ? 'selected' : undefined)

  const flatRow = r => (
    <tr key={rowKey(r)} className={trClass(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}>
      {columns.map(c => (
        <td key={c.key} className={c.mono ? 'mono' : undefined} style={tdStyle(c)}>
          {cellOf(c, r)}
        </td>
      ))}
    </tr>
  )

  const treeRow = ({ row: r, depth, hasChildren, isExpanded }) => {
    const key = rowKey(r)
    return (
      <tr key={key} className={trClass(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}
        aria-level={depth + 1} aria-expanded={hasChildren ? isExpanded : undefined}>
        {columns.map((c, i) => {
          if (i > 0) return <td key={c.key} className={c.mono ? 'mono' : undefined} style={tdStyle(c)}>{cellOf(c, r)}</td>
          const content = contentOf(c, r)
          const label = typeof content === 'string' ? content : (typeof r[c.key] === 'string' ? r[c.key] : null)
          return (
            <td key={c.key} className={c.mono ? 'mono st-tree-td' : 'st-tree-td'} style={tdStyle(c)}>
              <TreeCell depth={depth} hasChildren={hasChildren} isExpanded={isExpanded} label={label} onToggle={() => tree.onToggle(key)}>
                {cellOf(c, r, content)}
              </TreeCell>
            </td>
          )
        })}
      </tr>
    )
  }

  return (
    <div className={`table-scroll${className ? ` ${className}` : ''}`}>
      <table role={tree ? 'treegrid' : undefined}>
        <thead>
          <tr>
            {columns.map(c => (sortable && c.sortable !== false
              ? <SortableTh key={c.key} sortKey={c.sortKey ?? c.key} sort={sort} onToggle={press} align={c.align ?? 'right'} style={c.width != null ? { width: c.width } : undefined} info={infoOf(c)}>{c.label}</SortableTh>
              : <th key={c.key} style={thStyle(c)}>{c.label}{infoOf(c)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {drawn.map(tree ? treeRow : flatRow)}
          {sorted.length === 0 && (
            <tr className="svc-empty-row"><td colSpan={columns.length}>{empty}</td></tr>
          )}
        </tbody>
      </table>
      {sentinel}
    </div>
  )
}

// A tree's rows as they stand on screen: each root, then - when it is open -
// its children in the order childrenOf gives them, each followed in turn by
// its own open children, so a row's whole open subtree sits under it. A row
// is open only when its key is in `expanded` and it has children; a closed row
// hides everything below it, however much of that is itself marked open.
// `expanded` may be left out (nothing open). A row that turns up again under
// itself is listed but not walked into, so a cycle in the data ends.
//
// Returns [{ row, depth, hasChildren, isExpanded }], depth 0 for a root.
// eslint-disable-next-line react-refresh/only-export-components -- shared with the tests and any page that counts the tree's rows
export function flattenTree(roots, childrenOf, expanded, rowKey) {
  const out = []
  const path = new Set()
  const walk = (row, depth) => {
    const key = rowKey(row)
    const kids = childrenOf(row)
    const hasChildren = Array.isArray(kids) && kids.length > 0
    const isExpanded = hasChildren && !!expanded?.has(key)
    out.push({ row, depth, hasChildren, isExpanded })
    if (!isExpanded || path.has(key)) return
    path.add(key)
    for (const kid of kids) walk(kid, depth + 1)
    path.delete(key)
  }
  for (const root of roots) walk(root, 0)
  return out
}

// A tree row's first cell: a guide per level above it (sortable-table.css
// draws them the height of the row, as the trace waterfall's run down its
// rows), then the chevron that opens and closes the row, or a blank its width
// on a row with nothing under it so every name at one depth starts in line.
// The chevron's click is its own: it never reaches the row, so opening a row
// does not also pick it. From the keyboard, Enter and Space press it, Right
// opens the row and Left closes it; both arrows stop there, so they do not
// also scroll the table sideways.
function TreeCell({ depth, hasChildren, isExpanded, label, onToggle, children }) {
  const verb = isExpanded ? 'Collapse' : 'Expand'
  const onKeyDown = e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    if ((e.key === 'ArrowRight') !== isExpanded) onToggle()
  }
  return (
    <span className="st-tree-cell">
      <span className="st-indent" aria-hidden="true">
        {Array.from({ length: depth }, (_, i) => <span key={i} className="st-guide" />)}
      </span>
      {hasChildren ? (
        <button
          type="button"
          className={`st-chev${isExpanded ? ' is-open' : ''}`}
          aria-expanded={isExpanded}
          aria-label={label ? `${verb} ${label}` : verb}
          onClick={e => { e.stopPropagation(); onToggle() }}
          onKeyDown={onKeyDown}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      ) : <span className="st-chev-space" aria-hidden="true" />}
      {children}
    </span>
  )
}
