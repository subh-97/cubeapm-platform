// SortableTable's tree mode (`tree`), and the promise that comes with it: a
// table that does not pass `tree` draws exactly what it drew before tree mode
// existed.
//
// The original component is kept below as a fixture, copied verbatim from
// SortableTable.jsx as it stood before the tree was added, and every flat
// render is compared to its output character for character. One table's body
// is also pinned as the literal string the original drew, so the fixture
// itself cannot drift.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { useSortedRows } from '@/hooks/useSortedRows'
import { useRevealRows, REVEAL_STEP } from '@/hooks/useRevealRows'
import { SortableTable, SortableTh, CellBar, flattenTree } from './SortableTable.jsx'

const noop = () => {}
const html = el => renderToStaticMarkup(el)

/* ── Fixture: SortableTable before tree mode, verbatim ── */

const TH_INFO_STYLE = {
  display: 'inline-flex', alignItems: 'center', marginLeft: 4, verticalAlign: 'middle',
  textTransform: 'none', whiteSpace: 'normal', textAlign: 'left', letterSpacing: 'normal',
}
const stopClick = e => e.stopPropagation()

function thStyle(c) {
  if (c.align !== 'left' && c.width == null) return undefined
  return {
    ...(c.align === 'left' ? { textAlign: 'left' } : null),
    ...(c.width != null ? { width: c.width } : null),
  }
}

function OriginalSortableTable({ columns, rows, rowKey, defaultSort = null, defaultDir = 'desc', onRowClick, empty, sortable = true, className, selectedKey }) {
  const { rows: sorted, sort, toggle } = useSortedRows(rows, defaultSort, defaultDir)
  const { rows: drawn, sentinel } = useRevealRows(sorted, selectedKey == null ? -1 : sorted.findIndex(r => rowKey(r) === selectedKey))
  const infoOf = c => (c.info != null
    ? <span className="sortable-th-info" style={TH_INFO_STYLE} onClick={stopClick}>{c.info}</span>
    : null)
  return (
    <div className={`table-scroll${className ? ` ${className}` : ''}`}>
      <table>
        <thead>
          <tr>
            {columns.map(c => (sortable && c.sortable !== false
              ? <SortableTh key={c.key} sortKey={c.sortKey ?? c.key} sort={sort} onToggle={toggle} align={c.align ?? 'right'} style={c.width != null ? { width: c.width } : undefined} info={infoOf(c)}>{c.label}</SortableTh>
              : <th key={c.key} style={thStyle(c)}>{c.label}{infoOf(c)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {drawn.map(r => (
            <tr key={rowKey(r)} className={selectedKey != null && rowKey(r) === selectedKey ? 'selected' : undefined} onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {columns.map(c => (
                <td key={c.key} className={c.mono ? 'mono' : undefined} style={c.align === 'left' ? { textAlign: 'left' } : undefined}>
                  {c.clip
                    ? <span className="cell-clip" style={{ maxWidth: c.clip }} title={c.title?.(r)}>{c.render ? c.render(r) : r[c.key]}</span>
                    : (c.render ? c.render(r) : r[c.key])}
                </td>
              ))}
            </tr>
          ))}
          {sorted.length === 0 && (
            <tr className="svc-empty-row"><td colSpan={columns.length}>{empty}</td></tr>
          )}
        </tbody>
      </table>
      {sentinel}
    </div>
  )
}

/* ── Flat tables: unchanged ── */

// Every kind of column: mono name, clipped and titled, widened, rendered,
// a CellBar, and one with nothing to order by.
const FLAT_COLUMNS = [
  { key: 'name', label: 'Name', align: 'left', mono: true },
  { key: 'route', label: 'Route', align: 'left', clip: 120, title: r => r.route, width: 200 },
  { key: 'rpm', label: 'RPM', render: r => r.rpm.toFixed(1) },
  { key: 'err', label: 'Error %', render: r => <CellBar fill={r.err * 12}>{r.err.toFixed(2)}</CellBar> },
  { key: 'more', label: '', sortable: false, render: () => '…' },
]
const FLAT_ROWS = [
  { name: 'checkout', route: '/api/checkout/v2/confirm', rpm: 12.5, err: 1.25 },
  { name: 'cart', route: '/api/cart', rpm: 48, err: 0 },
  { name: 'login', route: null, rpm: 3.1, err: 4.5 },
]
const LONG_ROWS = Array.from({ length: 30 }, (_, i) => ({ name: `q${i}`, route: `/r${i}`, rpm: i, err: i / 10 }))
const byName = r => r.name
const FLAT_CASES = [
  { columns: FLAT_COLUMNS, rows: FLAT_ROWS, rowKey: byName, defaultSort: 'rpm', onRowClick: noop, selectedKey: 'login', className: 'qi-table' },
  { columns: FLAT_COLUMNS, rows: FLAT_ROWS, rowKey: byName, defaultSort: 'name', defaultDir: 'asc' },
  { columns: FLAT_COLUMNS, rows: FLAT_ROWS, rowKey: byName, sortable: false },
  { columns: FLAT_COLUMNS, rows: [], rowKey: byName, defaultSort: 'rpm', empty: 'No queries' },
  // Past twenty rows, with the picked row sorting 25th of 30: the kept row and
  // reveal sentinel.
  { columns: FLAT_COLUMNS, rows: LONG_ROWS, rowKey: byName, defaultSort: 'rpm', selectedKey: 'q5' },
]

// What the original drew for the first case's body, captured before the edit.
const ORIGINAL_BODY_0 =
  '<tbody>' +
  '<tr><td class="mono" style="text-align:left">cart</td><td style="text-align:left"><span class="cell-clip" style="max-width:120px" title="/api/cart">/api/cart</span></td><td>48.0</td><td><span class="cell-bar"><span class="track"><span class="fill" style="width:0%;background:var(--brand)"></span></span><span>0.00</span></span></td><td>…</td></tr>' +
  '<tr><td class="mono" style="text-align:left">checkout</td><td style="text-align:left"><span class="cell-clip" style="max-width:120px" title="/api/checkout/v2/confirm">/api/checkout/v2/confirm</span></td><td>12.5</td><td><span class="cell-bar"><span class="track"><span class="fill" style="width:15%;background:var(--brand)"></span></span><span>1.25</span></span></td><td>…</td></tr>' +
  '<tr class="selected"><td class="mono" style="text-align:left">login</td><td style="text-align:left"><span class="cell-clip" style="max-width:120px"></span></td><td>3.1</td><td><span class="cell-bar"><span class="track"><span class="fill" style="width:54%;background:var(--brand)"></span></span><span>4.50</span></span></td><td>…</td></tr>' +
  '</tbody></table></div>'

test('a table without `tree` draws byte for byte what it drew before tree mode', () => {
  for (const [i, props] of FLAT_CASES.entries()) {
    assert.equal(html(<SortableTable {...props} />), html(<OriginalSortableTable {...props} />), `case ${i}`)
  }
  const first = html(<SortableTable {...FLAT_CASES[0]} />)
  assert.equal(first.slice(first.indexOf('<tbody>')), ORIGINAL_BODY_0)
  assert.match(first, /^<div class="table-scroll qi-table"><table><thead>/)
  // No tree markup leaks into a flat table.
  for (const props of FLAT_CASES) {
    assert.doesNotMatch(html(<SortableTable {...props} />), /treegrid|aria-level|aria-expanded|st-tree|st-guide|st-chev/)
  }
  // The long table still stops at twenty and keeps its picked row.
  const long = html(<SortableTable {...FLAT_CASES[4]} />)
  assert.equal((long.match(/<tr[ >]/g) ?? []).length - 1, REVEAL_STEP + 5)
  assert.match(long, /<div class="reveal-sentinel" aria-hidden="true"><\/div><\/div>$/)
})

/* ── Tree mode ── */

// alpha has two children, the second with one of its own; beta has none;
// gamma has one; delta's children list is empty, which is no children.
const TREE = [
  { id: 'a', name: 'alpha', rpm: 10, children: [
    { id: 'a1', name: 'alpha-1', rpm: 99 },
    { id: 'a2', name: 'alpha-2', rpm: 1, children: [{ id: 'a2x', name: 'alpha-2-x', rpm: 5 }] },
  ] },
  { id: 'b', name: 'beta', rpm: 30 },
  { id: 'c', name: 'gamma', rpm: 20, children: [{ id: 'c1', name: 'gamma-1', rpm: 7 }] },
  { id: 'd', name: 'delta', rpm: 15, children: [] },
]
const childrenOf = r => r.children
const byId = r => r.id
const shape = list => list.map(n => [n.row.id, n.depth, n.hasChildren, n.isExpanded])

test('flattenTree lists the roots, and under each open row its children in their own order', () => {
  assert.deepEqual(shape(flattenTree(TREE, childrenOf, new Set(), byId)), [
    ['a', 0, true, false], ['b', 0, false, false], ['c', 0, true, false], ['d', 0, false, false],
  ])
  assert.deepEqual(shape(flattenTree(TREE, childrenOf, new Set(['a']), byId)), [
    ['a', 0, true, true], ['a1', 1, false, false], ['a2', 1, true, false],
    ['b', 0, false, false], ['c', 0, true, false], ['d', 0, false, false],
  ])
  assert.deepEqual(shape(flattenTree(TREE, childrenOf, new Set(['a', 'a2', 'c']), byId)), [
    ['a', 0, true, true], ['a1', 1, false, false], ['a2', 1, true, true], ['a2x', 2, false, false],
    ['b', 0, false, false], ['c', 0, true, true], ['c1', 1, false, false], ['d', 0, false, false],
  ])
  // A closed row hides its whole subtree, however much of it is marked open.
  assert.deepEqual(shape(flattenTree(TREE, childrenOf, new Set(['a2']), byId)).map(s => s[0]), ['a', 'b', 'c', 'd'])
  // Only a row with children can be open: beta and delta, marked open, are not.
  assert.deepEqual(shape(flattenTree(TREE, childrenOf, new Set(['b', 'd']), byId)).map(s => s[3]), [false, false, false, false])
  // No set at all is nothing open.
  assert.deepEqual(shape(flattenTree(TREE, childrenOf, undefined, byId)).map(s => s[0]), ['a', 'b', 'c', 'd'])
  // The rows are the caller's own objects.
  assert.equal(flattenTree(TREE, childrenOf, new Set(['a']), byId)[1].row, TREE[0].children[0])
  assert.deepEqual(flattenTree([], childrenOf, new Set(), byId), [])
})

test('flattenTree stops at a row that turns up under itself', () => {
  const loop = { id: 'x', children: [] }
  loop.children.push(loop)
  assert.deepEqual(shape(flattenTree([loop], childrenOf, new Set(['x']), byId)), [['x', 0, true, true], ['x', 1, true, true]])
})

const TREE_COLUMNS = [
  { key: 'name', label: 'Name', align: 'left', mono: true },
  { key: 'rpm', label: 'RPM' },
]
const treeProps = (expanded, extra) => ({
  columns: TREE_COLUMNS, rows: TREE, rowKey: byId,
  tree: { childrenOf, expanded: new Set(expanded), onToggle: noop },
  ...extra,
})
// Each body row's <tr> attributes and its first cell's name, in order.
const bodyRows = out => [...out.slice(out.indexOf('<tbody>')).matchAll(/<tr([^>]*)><td[^>]*>(.*?)<\/td>/g)]
  .map(m => ({ attrs: m[1], name: /([^>]*)<\/span>$/.exec(m[2])?.[1], cell: m[2] }))
const names = out => bodyRows(out).map(r => r.name)

test('a header sort orders the roots; children stay under their parent, in their own order', () => {
  const open = ['a', 'a2', 'c']
  // Descending by RPM: beta 30, gamma 20, delta 15, alpha 10.
  assert.deepEqual(names(html(<SortableTable {...treeProps(open, { defaultSort: 'rpm' })} />)),
    ['beta', 'gamma', 'gamma-1', 'delta', 'alpha', 'alpha-1', 'alpha-2', 'alpha-2-x'])
  // Ascending: the roots turn round, but alpha-1 (99) still leads alpha-2 (1).
  assert.deepEqual(names(html(<SortableTable {...treeProps(open, { defaultSort: 'rpm', defaultDir: 'asc' })} />)),
    ['alpha', 'alpha-1', 'alpha-2', 'alpha-2-x', 'delta', 'gamma', 'gamma-1', 'beta'])
  // No sort: the roots as handed in.
  assert.deepEqual(names(html(<SortableTable {...treeProps(open)} />)),
    ['alpha', 'alpha-1', 'alpha-2', 'alpha-2-x', 'beta', 'gamma', 'gamma-1', 'delta'])
  // Nothing open: the roots alone.
  assert.deepEqual(names(html(<SortableTable {...treeProps([], { defaultSort: 'rpm' })} />)), ['beta', 'gamma', 'delta', 'alpha'])
})

test('sortChildren has a header order the children under each parent too, at every depth', () => {
  const deep = [
    { id: 'g', name: 'Shop', rpm: null, children: [
      { id: 'g1', name: 'search', rpm: 4 },
      { id: 'g2', name: 'pay', rpm: null },
      { id: 'g3', name: 'order', rpm: 12, children: [{ id: 'g3a', name: 'slow', rpm: 1 }, { id: 'g3b', name: 'fast', rpm: 8 }] },
    ] },
    { id: 'h', name: 'Admin', rpm: null, children: [{ id: 'h1', name: 'login', rpm: 2 }, { id: 'h2', name: 'audit', rpm: 3 }] },
  ]
  const tree = { childrenOf, expanded: new Set(['g', 'g3', 'h']), onToggle: noop, sortChildren: true }
  const table = (extra, over) => names(html(<SortableTable columns={TREE_COLUMNS} rows={deep} rowKey={byId} tree={{ ...tree, ...over }} {...extra} />))

  // Groups with nothing in the column stay as they were given; their rows turn
  // round with the arrow, and a row with no figure is last both ways.
  assert.deepEqual(table({ defaultSort: 'rpm' }), ['Shop', 'order', 'fast', 'slow', 'search', 'pay', 'Admin', 'audit', 'login'])
  assert.deepEqual(table({ defaultSort: 'rpm', defaultDir: 'asc' }), ['Shop', 'search', 'order', 'slow', 'fast', 'pay', 'Admin', 'login', 'audit'])
  assert.deepEqual(table({ defaultSort: 'name', defaultDir: 'asc' }), ['Admin', 'audit', 'login', 'Shop', 'order', 'fast', 'slow', 'pay', 'search'])
  // With no header pressed, and without the option, the order is the caller's.
  const given = ['Shop', 'search', 'pay', 'order', 'slow', 'fast', 'Admin', 'login', 'audit']
  assert.deepEqual(table({}), given)
  assert.deepEqual(table({ defaultSort: 'rpm' }, { sortChildren: undefined }), given)
  assert.deepEqual(deep[0].children.map(r => r.id), ['g1', 'g2', 'g3'], 'the caller\'s own rows are not moved')
})

test('tree mode is a treegrid: levels, open state, guides, chevrons and their labels', () => {
  const out = html(<SortableTable {...treeProps(['a', 'a2'])} />)
  assert.match(out, /^<div class="table-scroll"><table role="treegrid"><thead>/)
  // The header is untouched by tree mode.
  assert.equal(out.slice(0, out.indexOf('<tbody>')).replace(' role="treegrid"', ''),
    html(<OriginalSortableTable columns={TREE_COLUMNS} rows={TREE} rowKey={byId} />).split('<tbody>')[0])

  const rows = bodyRows(out)
  assert.deepEqual(rows.map(r => [r.name, r.attrs]), [
    ['alpha', ' aria-level="1" aria-expanded="true"'],
    ['alpha-1', ' aria-level="2"'],
    ['alpha-2', ' aria-level="2" aria-expanded="true"'],
    ['alpha-2-x', ' aria-level="3"'],
    ['beta', ' aria-level="1"'],
    ['gamma', ' aria-level="1" aria-expanded="false"'],
    ['delta', ' aria-level="1"'],
  ])
  // One guide per level above the row.
  assert.deepEqual(rows.map(r => (r.cell.match(/class="st-guide"/g) ?? []).length), [0, 1, 1, 2, 0, 0, 0])

  // A row with children: guides, then a labelled chevron, then the name.
  assert.equal(rows[0].cell,
    '<span class="st-tree-cell"><span class="st-indent" aria-hidden="true"></span>' +
    '<button type="button" class="st-chev is-open" aria-expanded="true" aria-label="Collapse alpha">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>' +
    '</button>alpha</span>')
  assert.match(rows[5].cell, /<button type="button" class="st-chev" aria-expanded="false" aria-label="Expand gamma">/)
  // A row without: a blank the chevron's width in its place.
  assert.equal(rows[3].cell,
    '<span class="st-tree-cell"><span class="st-indent" aria-hidden="true"><span class="st-guide"></span><span class="st-guide"></span></span>' +
    '<span class="st-chev-space" aria-hidden="true"></span>alpha-2-x</span>')
  // An empty children list is no children: no chevron, no aria-expanded.
  assert.doesNotMatch(rows[6].cell, /<button/)

  // Only the first cell carries the tree; the rest are drawn as in a flat table.
  assert.match(out, /<tr aria-level="1" aria-expanded="true"><td class="mono st-tree-td" style="text-align:left"><span class="st-tree-cell">.*?<\/td><td>10<\/td><\/tr>/)
  assert.equal((out.match(/st-tree-td/g) ?? []).length, rows.length)
})

test('a chevron is labelled by the raw name when the cell renders markup, and by its verb alone otherwise', () => {
  const rendered = [{ key: 'name', label: 'Name', align: 'left', render: r => <b>{r.name}</b> }, { key: 'rpm', label: 'RPM' }]
  const out = html(<SortableTable {...treeProps([], { columns: rendered })} />)
  assert.match(out, /aria-label="Expand alpha"><svg/)
  const anonymous = [{ key: 'icon', label: '', render: () => <i /> }, { key: 'rpm', label: 'RPM' }]
  assert.match(html(<SortableTable {...treeProps([], { columns: anonymous })} />), /aria-label="Expand"><svg/)
  // A clipped first column keeps its clip inside the tree cell.
  const clipped = [{ key: 'name', label: 'Name', align: 'left', clip: 80, title: r => r.name }, { key: 'rpm', label: 'RPM' }]
  assert.match(html(<SortableTable {...treeProps([], { columns: clipped })} />),
    /aria-label="Expand alpha">.*?<\/button><span class="cell-clip" style="max-width:80px" title="alpha">alpha<\/span><\/span><\/td>/)
})

test('a picked child is marked, and kept drawn past the first twenty of the open list', () => {
  const picked = html(<SortableTable {...treeProps(['a', 'a2'], { selectedKey: 'a2x' })} />)
  assert.match(picked, /<tr class="selected" aria-level="3"><td class="mono st-tree-td"/)

  // Twenty-five roots, the last one open: its child is the 26th visible row.
  const roots = Array.from({ length: 25 }, (_, i) => ({ id: `r${i}`, name: `root-${i}`, rpm: i, children: i === 24 ? [{ id: 'deep', name: 'deep-child', rpm: 0 }] : undefined }))
  const long = { columns: TREE_COLUMNS, rows: roots, rowKey: byId, tree: { childrenOf, expanded: new Set(['r24']), onToggle: noop } }
  const plain = names(html(<SortableTable {...long} />))
  assert.equal(plain.length, REVEAL_STEP)
  const kept = html(<SortableTable {...long} selectedKey="deep" />)
  assert.deepEqual(names(kept).slice(-2), ['root-24', 'deep-child'])
  assert.equal(names(kept).length, 26)
  assert.match(kept, /<tr class="selected" aria-level="2">/)
  // A picked row inside a closed parent is not on screen, so nothing is kept.
  const hidden = html(<SortableTable {...long} tree={{ ...long.tree, expanded: new Set() }} selectedKey="deep" />)
  assert.equal(names(hidden).length, REVEAL_STEP)
  assert.doesNotMatch(hidden, /class="selected"/)
})

test('a tree with no roots draws the empty row', () => {
  const out = html(<SortableTable columns={TREE_COLUMNS} rows={[]} rowKey={byId} empty="No queries" tree={{ childrenOf, expanded: new Set(), onToggle: noop }} />)
  assert.match(out, /<table role="treegrid">/)
  assert.match(out, /<tbody><tr class="svc-empty-row"><td colSpan="2">No queries<\/td><\/tr><\/tbody>/)
})
