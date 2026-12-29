// The shared controls the service and Infrastructure pages were drawing for
// themselves, now drawn from one place for them and the Browser page: the
// Table | Graph switch, the column-driven table, the service picker and the
// filter dropdown.
//
// Each moved without changing what it draws. The originals are kept below as
// fixtures, copied exactly as they stood in ServiceOverview.jsx and
// InfraView.jsx, and every default render is compared to theirs character for
// character - so when those pages switch to these modules, nothing on them can
// move. The new options are then checked for what they add.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { services } from '@/data/services'
import { useSortedRows } from '@/hooks/useSortedRows'
import { useScrollReveal, revealClass } from '@/hooks/useScrollReveal'
import ViewToggle from './ViewToggle.jsx'
import { SortableTable, SortableTh, SortArrow, CellBar } from './SortableTable.jsx'
import CellLines from './CellLines.jsx'
import FilterSelect from './FilterSelect.jsx'
import ServicePicker from '../ServicePicker.jsx'
import ViewTabs from './ViewTabs.jsx'
import FilterChips from './FilterChips.jsx'
import SearchCount from './SearchCount.jsx'
import HealthStrip from './HealthStrip.jsx'
import KpiCardRow from './KpiCardRow.jsx'
import ScopeBar from './ScopeBar.jsx'
import { RuntimeScope } from '@/components/runtime/RuntimeRail'
import { runtimeRoster } from '@/data/runtimeHosts'
import { resolveWindow } from '@/data/timeWindow'
import { statusColor } from '@/utils/status'
import { REVEAL_STEP } from '@/hooks/useRevealRows'
import { viewTabId, viewTabPanelId } from './viewTabIds.js'
import { Gauge, Crosshair, ChartLine, Globe, Database, TriangleAlert, Cpu, PanelsTopLeft, ArrowLeftRight, Activity, CirclePlay, TextSearch } from 'lucide-react'
import { SERVICE_TABS } from '@/utils/route'
import { BROWSER_TABS } from '@/utils/browserUrl'

const noop = () => {}
const html = el => renderToStaticMarkup(el)

/* ── Fixtures: the originals, verbatim ── */

// ServiceOverview.jsx, RedViewToggle.
function RedViewToggle({ view, setView }) {
  const isGraph = view === 'graph'
  return (
    <div className="view-toggle">
      <button
        type="button"
        className={`view-toggle-btn${!isGraph ? ' active' : ''}`}
        onClick={() => setView('table')}
        title="Table view"
        aria-pressed={!isGraph}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18" /></svg>
        <span>Table</span>
      </button>
      <button
        type="button"
        className={`view-toggle-btn${isGraph ? ' active' : ''}`}
        onClick={() => setView('graph')}
        title="Graph view"
        aria-pressed={isGraph}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
        <span>Graph</span>
      </button>
    </div>
  )
}

// InfraView.jsx, InfraTable.
function InfraTable({ columns, rows, rowKey, defaultSort = null, onRowClick, empty, sortable = true }) {
  const { rows: sorted, sort, toggle } = useSortedRows(rows, defaultSort, 'desc')
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map(c => (sortable && c.sortable !== false
              ? <SortableTh key={c.key} sortKey={c.sortKey ?? c.key} sort={sort} onToggle={toggle} align={c.align ?? 'right'}>{c.label}</SortableTh>
              : <th key={c.key} style={c.align === 'left' ? { textAlign: 'left' } : undefined}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map(r => (
            <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}>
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
    </div>
  )
}

// ServicePicker.jsx's closed field, as it rendered for the service page before
// it took a list: the static markup of its one closed state.
const originalPickerField = s => '<div class="svc-picker"><div class="svc-picker-field">'
  + `<button type="button" class="svc-picker-control" title="Switch service" aria-label="Service: ${s.name}. Switch service" aria-haspopup="listbox" aria-expanded="false">`
  + `<span class="svc-picker-label" aria-hidden="true">Service</span><span class="svc-picker-name mono">${s.name}</span>`
  + (s.language ? `<span class="svc-lang">${s.language}</span>` : '')
  + '<svg class="svc-picker-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>'
  + '</button></div></div>'

// ServiceOverview.jsx's FilterSelect, closed: its trigger.
const originalFilterTrigger = (label, value, cls = '') => `<div class="filter-select${cls ? ` ${cls}` : ''}" title="${label}: ${value}">`
  + `<span class="filter-label">${label}</span><span class="filter-value"><span>${value}</span>`
  + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"></path></svg>'
  + '</span></div>'

/* ── ViewToggle ── */

test('ViewToggle with no options draws the RED panel switch exactly', () => {
  for (const view of ['graph', 'table', undefined, 'list']) {
    assert.equal(
      html(<ViewToggle view={view} setView={noop} />),
      html(<RedViewToggle view={view} setView={noop} />),
      `view=${view}`,
    )
  }
})

test('ViewToggle names its group only when asked, and draws the options it is given', () => {
  const named = html(<ViewToggle view="graph" setView={noop} ariaLabel="Panel view" />)
  assert.match(named, /^<div class="view-toggle" role="group" aria-label="Panel view">/)
  assert.equal(named.replace(' role="group" aria-label="Panel view"', ''), html(<RedViewToggle view="graph" setView={noop} />))

  const opts = [{ id: 'graph', label: 'Graph' }, { id: 'list', label: 'List', title: 'One row per call' }]
  const custom = html(<ViewToggle view="list" setView={noop} options={opts} />)
  assert.equal(custom,
    '<div class="view-toggle">'
    + '<button type="button" class="view-toggle-btn" title="Graph view" aria-pressed="false"><span>Graph</span></button>'
    + '<button type="button" class="view-toggle-btn active" title="One row per call" aria-pressed="true"><span>List</span></button>'
    + '</div>')
  // With options, a view that is none of them chooses none of them, rather
  // than falling back to the first the way the default pair falls to Table.
  assert.doesNotMatch(html(<ViewToggle view="table" setView={noop} options={opts} />), /active/)
})

/* ── SortableTable ── */

const HOSTS = [
  { host: 'ip-10-0-1-12', service: 'payment-service', cpu: 91.2, mem: 62.5, disk: 40.1, netIn: 1.2, netOut: 0.8, netInRate: 1.2e6, netOutRate: 0.8e6, unit: 'M' },
  { host: 'ip-10-0-1-40', service: null, cpu: 12.75, mem: 30, disk: 71.4, netIn: 310, netOut: 120.5, netInRate: 310e3, netOutRate: 120.5e3, unit: 'K' },
  { host: 'ip-10-0-2-7', service: 'order-service', cpu: 48.333, mem: 88.1, disk: 12, netIn: 2.5, netOut: 3.1, netInRate: 2.5e6, netOutRate: 3.1e6, unit: 'M' },
]
// InfraView's host columns: left-aligned mono names, a rendered cell with a
// title, CellBars, and columns ordered by a field other than the one shown.
const HOST_COLUMNS = [
  { key: 'host', label: 'Host', align: 'left', mono: true },
  { key: 'service', label: 'Service', align: 'left', mono: true, render: h => <span title={h.service ? undefined : 'No APM service reports from this host'}>{h.service ?? '—'}</span> },
  { key: 'cpu', label: 'CPU %', render: h => <CellBar fill={h.cpu}>{h.cpu.toFixed(2)}</CellBar> },
  { key: 'mem', label: 'Mem %', render: h => <CellBar fill={h.mem}>{h.mem.toFixed(2)}</CellBar> },
  { key: 'disk', label: 'Disk %', render: h => <CellBar fill={h.disk}>{h.disk.toFixed(1)}</CellBar> },
  { key: 'netIn', label: 'Net In', sortKey: 'netInRate', render: h => `${h.netIn.toFixed(2)}${h.unit}` },
  { key: 'netOut', label: 'Net Out', sortKey: 'netOutRate', render: h => `${h.netOut.toFixed(2)}${h.unit}` },
]
// A one-record table (sortable={false}) with a clipped, titled name column and
// a column that has nothing to order by.
const DETAIL_COLUMNS = [
  { key: 'host', label: 'Host', align: 'left', mono: true, clip: 160, title: h => h.host },
  { key: 'cpu', label: 'CPU %', render: h => <CellBar fill={h.cpu}>{h.cpu.toFixed(2)}</CellBar> },
  { key: 'actions', label: '', sortable: false, render: () => '…' },
]

test('SortableTable draws every Infra table exactly as InfraTable did', () => {
  const cases = [
    { columns: HOST_COLUMNS, rows: HOSTS, rowKey: h => h.host, defaultSort: 'cpu', onRowClick: noop, empty: 'No hosts' },
    { columns: HOST_COLUMNS, rows: HOSTS, rowKey: h => h.host },
    { columns: HOST_COLUMNS, rows: HOSTS, rowKey: h => h.host, defaultSort: 'netInRate' },
    { columns: HOST_COLUMNS, rows: [], rowKey: h => h.host, defaultSort: 'cpu', empty: 'No hosts match your search.' },
    { columns: DETAIL_COLUMNS, rows: HOSTS.slice(0, 1), rowKey: h => h.host, sortable: false },
    { columns: DETAIL_COLUMNS, rows: HOSTS, rowKey: h => h.host, defaultSort: 'host' },
  ]
  for (const [i, props] of cases.entries()) {
    assert.equal(html(<SortableTable {...props} />), html(<InfraTable {...props} />), `case ${i}`)
  }
})

// What an InfoTip draws until it is opened. The real one measures itself in a
// layout effect, which a server render can only warn about.
const InfoStandIn = ({ label }) => <button type="button" className="infotip-btn" aria-label={label}>i</button>

test('SortableTable column width, ⓘ, scroller class and default direction', () => {
  const columns = [
    { key: 'endpoint', label: 'Route', align: 'left', mono: true, width: 360 },
    { key: 'rpm', label: 'RPM', info: <InfoStandIn label="About RPM" /> },
    { key: 'avg', label: 'Response Time (avg)', render: r => `${r.avg} ms` },
  ]
  const rows = [
    { endpoint: '/checkout', rpm: 4.5, avg: 1810 },
    { endpoint: '/', rpm: 52.1, avg: 640 },
    { endpoint: '/cart', rpm: 12.3, avg: 920 },
  ]
  const out = html(<SortableTable columns={columns} rows={rows} rowKey={r => r.endpoint} defaultSort="avg" defaultDir="asc" className="brw-table" />)

  assert.match(out, /^<div class="table-scroll brw-table"><table>/)
  // The width lands on the header as a style, beside the sort header's own.
  assert.match(out, /<th class="sortable-th" style="text-align:left;cursor:pointer;user-select:none;width:360px" aria-sort="none">/)
  // The label is the header's sort button; the ⓘ sits after it — outside the
  // button, inside the span that keeps a click on it from sorting — and ahead
  // of the sort arrow.
  const rpmTh = /<th class="sortable-th"[^>]*><span class="sortable-th-inner"><span><button type="button" class="sortable-th-btn">RPM<\/button>(<span class="sortable-th-info"[^>]*>.*?<\/span>)<\/span><svg class="sortable-th-arrow/.exec(out)
  assert.ok(rpmTh, 'RPM header carries its ⓘ')
  assert.match(rpmTh[1], /^<span class="sortable-th-info" style="[^"]*text-transform:none[^"]*">/)
  assert.match(rpmTh[1], /<button type="button" class="infotip-btn" aria-label="About RPM"/)
  // Ascending by the default column, so the fastest route leads.
  const order = [...out.matchAll(/<td class="mono" style="text-align:left">([^<]*)<\/td>/g)].map(m => m[1])
  assert.deepEqual(order, ['/', '/cart', '/checkout'])
  assert.match(out, /<th class="sortable-th" style="text-align:right;cursor:pointer;user-select:none" aria-sort="ascending">/)

  // The same column, unsortable: a plain header with both styles and the ⓘ.
  const flat = html(<SortableTable columns={columns} rows={rows} rowKey={r => r.endpoint} sortable={false} />)
  assert.match(flat, /^<div class="table-scroll"><table>/)
  assert.match(flat, /<th style="text-align:left;width:360px">Route<\/th>/)
  assert.match(flat, /<th>RPM<span class="sortable-th-info"[^>]*><button type="button" class="infotip-btn"/)
  // An unsortable header has nothing to press, so its label stays text.
  assert.doesNotMatch(flat, /sortable-th-btn/)
  // No default sort: the rows keep the order they were handed in.
  assert.deepEqual([...flat.matchAll(/<td class="mono" style="text-align:left">([^<]*)<\/td>/g)].map(m => m[1]), ['/checkout', '/', '/cart'])
})

test('a sortable header\'s label is a button the keyboard can press; the cell keeps aria-sort', () => {
  const out = html(
    <table><thead><tr>
      <SortableTh sortKey="rpm" sort={{ key: 'rpm', dir: 'desc' }} onToggle={noop}>RPM</SortableTh>
      <SortableTh sortKey="avg" sort={{ key: 'rpm', dir: 'desc' }} onToggle={noop} align="left">Avg</SortableTh>
    </tr></thead></table>,
  )
  assert.match(out, /<th class="sortable-th"[^>]*aria-sort="descending"><span class="sortable-th-inner"><span><button type="button" class="sortable-th-btn">RPM<\/button><\/span><svg class="sortable-th-arrow active"/)
  assert.match(out, /aria-sort="none"><span class="sortable-th-inner align-left"><span><button type="button" class="sortable-th-btn">Avg<\/button>/)
})

/* ── ServicePicker ── */

test('SortArrow on its own is the arrow a sortable header draws', () => {
  const inHeader = sort => html(<table><thead><tr><SortableTh sortKey="k" sort={sort} onToggle={noop}>K</SortableTh></tr></thead></table>).match(/<svg.*?<\/svg>/)[0]
  assert.equal(html(<SortArrow />), inHeader(null))
  assert.equal(html(<SortArrow dir="desc" />), inHeader({ key: 'k', dir: 'desc' }))
  assert.equal(html(<SortArrow dir="asc" />), inHeader({ key: 'k', dir: 'asc' }))
  assert.deepEqual([null, 'desc', 'asc'].map(dir => html(<SortArrow dir={dir} />).match(/class="([^"]*)"/)[1]),
    ['sortable-th-arrow', 'sortable-th-arrow active', 'sortable-th-arrow active asc'])
})

test('CellLines is a figure with a line under it, and one line without', () => {
  assert.equal(html(<CellLines>99.9%</CellLines>), '<span class="cell-lines"><span class="cell-lines-main">99.9%</span></span>')
  assert.equal(html(<CellLines note="" title="t">99.9%</CellLines>), '<span class="cell-lines" title="t"><span class="cell-lines-main">99.9%</span></span>')
  assert.equal(html(<CellLines note="98% before" noteClass="over">99.9%</CellLines>),
    '<span class="cell-lines"><span class="cell-lines-main">99.9%</span><span class="cell-lines-note over">98% before</span></span>')
})

// Two stylesheets loaded in either order must not change how a button looks, so
// the rule for an unavailable one is global in index.css and nowhere else.
test('an unavailable button looks it on every page, whichever pages were opened before', () => {
  const css = file => readFileSync(join(process.cwd(), 'src', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const global = /(?:^|[},])\s*\.hbtn\[aria-disabled="true"\]/
  assert.match(css('index.css'), /\.hbtn\[aria-disabled="true"\][^{]*\{ opacity: \.45; cursor: not-allowed; \}/)
  const others = readdirSync(join(process.cwd(), 'src'), { recursive: true }).filter(f => f.endsWith('.css') && f !== 'index.css')
  assert.ok(others.length > 10)
  assert.deepEqual(others.filter(f => global.test(css(f))), [])
})

test('ServicePicker with no list draws the service page picker exactly', () => {
  assert.equal(html(<ServicePicker serviceId={services[0].id} onSelect={noop} />), originalPickerField(services[0]))
  assert.equal(html(<ServicePicker serviceId={services[2].id} onSelect={noop} />), originalPickerField(services[2]))
  // An id it does not know falls back to the first service, as before.
  assert.equal(html(<ServicePicker serviceId="no-such-service" onSelect={noop} />), originalPickerField(services[0]))
})

test('ServicePicker lists what it is given, in its words', () => {
  const apps = [
    { id: 'cubedemo-web', name: 'cubedemo-web', language: 'web' },
    { id: 'cubedemo-admin', name: 'cubedemo-admin', language: 'web' },
  ]
  const out = html(<ServicePicker serviceId="cubedemo-admin" onSelect={noop} items={apps} label="App" noun="app" idPrefix="brw" />)
  assert.match(out, /title="Switch app"/)
  assert.match(out, /aria-label="App: cubedemo-admin. Switch app"/)
  assert.match(out, /<span class="svc-picker-label" aria-hidden="true">App<\/span><span class="svc-picker-name mono">cubedemo-admin<\/span><span class="svc-lang">web<\/span>/)
  assert.doesNotMatch(out, /[Ss]ervice<|Switch service/)

  // The Browser page keeps the field's word, "Service", as production does;
  // the list is still its own, and an unknown id falls to its first item.
  const browser = html(<ServicePicker serviceId="gone" onSelect={noop} items={apps} />)
  assert.equal(browser, originalPickerField(apps[0]))
  // Nothing to list draws nothing.
  assert.equal(html(<ServicePicker serviceId="x" onSelect={noop} items={[]} />), '')
})

/* ── FilterSelect ── */

const A11Y = ' role="button" tabindex="0" aria-haspopup="listbox" aria-expanded="false"'

test('FilterSelect draws the original trigger, plus only what a keyboard needs', () => {
  const plain = html(<FilterSelect label="Category" value="ALL" options={['ALL', 'HTTP', 'DB']} onSelect={noop} />)
  assert.ok(plain.includes(A11Y), 'trigger is a focusable button with a listbox popup')
  assert.equal(plain.replace(A11Y, ''), originalFilterTrigger('Category', 'ALL'))

  const endpoint = html(<FilterSelect className="is-endpoint" label="Endpoint" value="GET /api/orders" options={['GET /api/orders']} onSelect={noop} />)
  assert.equal(endpoint.replace(A11Y, ''), originalFilterTrigger('Endpoint', 'GET /api/orders', 'is-endpoint'))

  // An empty value with no placeholder is still the original's empty span.
  const empty = html(<FilterSelect label="Endpoint" value="" options={['a']} onSelect={noop} />)
  assert.equal(empty.replace(A11Y, ''), originalFilterTrigger('Endpoint', ''))
})

test('FilterSelect shows its placeholder, muted, only while nothing is chosen', () => {
  for (const value of ['', null]) {
    const out = html(<FilterSelect className="is-endpoint" label="Endpoint" value={value} placeholder="All endpoints" clearLabel="All endpoints" options={['GET /a', 'GET /b']} onSelect={noop} />)
    assert.match(out, /title="Endpoint: All endpoints"/)
    assert.match(out, /<span class="filter-value"><span class="filter-placeholder" style="color:var\(--text-muted\);font-family:inherit;font-weight:400">All endpoints<\/span><svg/)
  }
  const chosen = html(<FilterSelect label="Error" value="TypeError" placeholder="All errors" options={['TypeError']} onSelect={noop} />)
  assert.match(chosen, /title="Error: TypeError"/)
  assert.match(chosen, /<span class="filter-value"><span>TypeError<\/span><svg/)
  assert.doesNotMatch(chosen, /All errors|filter-placeholder/)
})

/* ── useScrollReveal ── */

test('a strip starts in its place, and each state has its modifier', () => {
  function Strip({ resetKey }) {
    const { reveal } = useScrollReveal(resetKey)
    return <div className={`endpoint-strip is-sticky${revealClass(reveal)}`} data-reveal={reveal} />
  }
  assert.equal(html(<Strip resetKey="detail:GET /a" />), '<div class="endpoint-strip is-sticky" data-reveal="natural"></div>')
  assert.equal(html(<Strip resetKey={['detail', 'GET /a']} />), '<div class="endpoint-strip is-sticky" data-reveal="natural"></div>')
  assert.equal(revealClass('natural'), '')
  assert.equal(revealClass('hidden'), ' is-hidden')
  assert.equal(revealClass('revealed'), ' is-revealed')
})

/* ── ViewTabs ── */

// The two strips ViewTabs replaced, verbatim: the service page's, and
// Browser's, which is the full tablist pattern.
const SERVICE_VIEW_META = {
  overview: { label: 'Overview', Icon: Gauge },
  red: { label: 'RED', Icon: ChartLine },
  detail: { label: 'Detail', Icon: Crosshair },
  external: { label: 'External', Icon: Globe },
  db: { label: 'DB', Icon: Database },
  errors: { label: 'Errors', Icon: TriangleAlert },
  runtime: { label: 'Runtime', Icon: Cpu },
}
const SERVICE_VIEWS = SERVICE_TABS.map(id => ({ id, ...SERVICE_VIEW_META[id] }))
const BROWSER_TAB_META = {
  pageviews: { label: 'Page Views', Icon: PanelsTopLeft },
  'ajax-calls': { label: 'Ajax Calls', Icon: ArrowLeftRight },
  'web-vitals': { label: 'Web Vitals', Icon: Activity },
  errors: { label: 'Errors', Icon: TriangleAlert },
  'session-replay': { label: 'Session Replay', Icon: CirclePlay },
  traces: { label: 'Traces', Icon: TextSearch },
}
const TAB_STRIP = BROWSER_TABS.map(id => ({ id, ...BROWSER_TAB_META[id] }))

// ServiceOverview.jsx, the view strip.
function ServiceViewStrip({ serviceSubTab, setServiceSubTab }) {
  return (
    <div className="view-tabs" role="tablist" aria-label="Service views">
      {SERVICE_VIEWS.map(({ Icon, ...v }) => (
        <button
          key={v.id}
          type="button"
          role="tab"
          aria-selected={serviceSubTab === v.id}
          className={`view-tab${serviceSubTab === v.id ? ' active' : ''}`}
          onClick={() => setServiceSubTab(v.id)}
        >
          <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
          {v.label}
        </button>
      ))}
    </div>
  )
}

// BrowserView.jsx, the tab strip.
function BrowserTabStrip({ tab, selectTab, onTabKeyDown }) {
  const tabRefs = { current: {} }
  const tabId = id => `brw-tab-${id}`
  const PANEL_ID = 'brw-tab-panel'
  return (
    <div className="view-tabs" role="tablist" aria-label="Browser views" onKeyDown={onTabKeyDown}>
      {TAB_STRIP.map(({ Icon, ...t }) => (
        <button
          key={t.id}
          ref={el => { tabRefs.current[t.id] = el }}
          id={tabId(t.id)}
          data-tab={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          aria-controls={PANEL_ID}
          tabIndex={tab === t.id ? 0 : -1}
          className={`view-tab${tab === t.id ? ' active' : ''}`}
          onClick={() => selectTab(t.id)}
        >
          <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
          {t.label}
        </button>
      ))}
    </div>
  )
}

test('ViewTabs without an idPrefix draws the service page\'s strip exactly', () => {
  for (const active of [...SERVICE_TABS, 'nope']) {
    assert.equal(
      html(<ViewTabs tabs={SERVICE_VIEWS} active={active} onSelect={noop} ariaLabel="Service views" />),
      html(<ServiceViewStrip serviceSubTab={active} setServiceSubTab={noop} />),
      `active=${active}`,
    )
  }
})

test('ViewTabs with an idPrefix draws Browser\'s tablist exactly', () => {
  for (const active of BROWSER_TABS) {
    assert.equal(
      html(<ViewTabs tabs={TAB_STRIP} active={active} onSelect={noop} ariaLabel="Browser views" idPrefix="brw-tab" />),
      html(<BrowserTabStrip tab={active} selectTab={noop} onTabKeyDown={noop} />),
      `active=${active}`,
    )
  }
  assert.equal(viewTabId('brw-tab', 'errors'), 'brw-tab-errors')
  assert.equal(viewTabPanelId('brw-tab'), 'brw-tab-panel')
})

test('a count follows the label when given, and nothing is added when it is not', () => {
  const tabs = [
    { id: 'alerts', label: 'Rules', Icon: Gauge, count: 14 },
    { id: 'alert-stats', label: 'Insights', Icon: ChartLine, count: 0 },
    { id: 'alert-logs', label: 'Notifications', Icon: Cpu },
  ]
  const out = html(<ViewTabs tabs={tabs} active="alerts" onSelect={noop} ariaLabel="Alerts views" idPrefix="alr-tab" />)
  assert.match(out, /Rules<span class="view-tab-count">14<\/span><\/button>/)
  assert.match(out, /Insights<span class="view-tab-count">0<\/span><\/button>/, 'zero is a count')
  assert.match(out, /Notifications<\/button>/)
  assert.equal((out.match(/view-tab-count/g) ?? []).length, 2)
  assert.match(out, /^<div class="view-tabs" role="tablist" aria-label="Alerts views">/)
  assert.match(out, /id="alr-tab-alerts" data-tab="alerts" type="button" role="tab" aria-selected="true" aria-controls="alr-tab-panel" tabindex="0"/)
  const extra = html(<ViewTabs tabs={tabs} active="x" onSelect={noop} ariaLabel="A" className="is-alerts" />)
  assert.match(extra, /^<div class="view-tabs is-alerts" role="tablist" aria-label="A">/)
})

test('FilterChips: one choice among capsules, only it in the Tab order, an empty one dimmed, the mark decoration', () => {
  const out = html(
    <FilterChips
      ariaLabel="Kinds"
      active="b"
      onChange={noop}
      options={[{ id: 'a', label: 'All', count: 3 }, { id: 'b', label: 'Bees', count: 3, icon: <svg /> }, { id: 'c', label: 'Cats', count: 0 }]}
    />,
  )
  assert.match(out, /^<div class="chips" role="radiogroup" aria-label="Kinds">/)
  assert.match(out, /<button type="button" role="radio" aria-checked="false" tabindex="-1" class="chip">All<span class="chip-count">3<\/span><\/button>/)
  assert.match(out, /<button type="button" role="radio" aria-checked="true" tabindex="0" class="chip is-on"><span class="chip-icon" aria-hidden="true"><svg><\/svg><\/span>Bees<span class="chip-count">3<\/span><\/button>/)
  assert.match(out, /class="chip is-empty">Cats<span class="chip-count">0<\/span>/)
})

test('a long SortableTable draws twenty rows, a picked one wherever it sorts, and nothing extra when short', () => {
  const rows = Array.from({ length: 64 }, (_, i) => ({ id: `h${i}`, cpu: i }))
  const columns = [{ key: 'id', label: 'Host', align: 'left' }, { key: 'cpu', label: 'CPU' }]
  const trs = h => h.split('<tr').length - 2
  const long = html(<SortableTable columns={columns} rows={rows} rowKey={r => r.id} defaultSort="cpu" />)
  assert.equal(trs(long), REVEAL_STEP)
  // Sorted before it is cut: the top twenty by CPU, the busiest first.
  assert.match(long, /<tbody><tr><td style="text-align:left">h63<\/td>/)
  assert.match(long, /<\/table><div class="reveal-sentinel" aria-hidden="true"><\/div><\/div>$/)
  // A picked row past the twentieth: every row down to it.
  const picked = html(<SortableTable columns={columns} rows={rows} rowKey={r => r.id} defaultSort="cpu" selectedKey="h20" />)
  assert.equal(trs(picked), 44)
  assert.match(picked, /<tr class="selected"><td style="text-align:left">h20<\/td>/)
  const short = html(<SortableTable columns={columns} rows={rows.slice(0, REVEAL_STEP)} rowKey={r => r.id} />)
  assert.equal(trs(short), REVEAL_STEP)
  assert.match(short, /<\/table><\/div>$/)
})

test('a table search says how many rows it kept, only while it is searching', () => {
  assert.equal(html(<SearchCount active={false} shown={3} total={64} noun="hosts" />), '')
  assert.equal(html(<SearchCount active shown={3} total={1200} noun="hosts" />), '<div class="search-count" role="status">3 of 1,200 hosts</div>')
})

/* ── What the new sections add to them ── */

test('FilterChips with no choice of its own keeps one capsule in the Tab order, the first', () => {
  const options = [{ id: 'a', label: 'All' }, { id: 'b', label: 'Bees' }, { id: 'c', label: 'Cats' }]
  for (const active of [undefined, null, 'gone']) {
    const out = html(<FilterChips ariaLabel="Kinds" active={active} onChange={noop} options={options} />)
    assert.deepEqual([...out.matchAll(/tabindex="(-?\d)"/g)].map(m => m[1]), ['0', '-1', '-1'], String(active))
    assert.doesNotMatch(out, /aria-checked="true"|is-on/, String(active))
  }
})

test('SortableTable tells its page the order a header click leaves it in', () => {
  const columns = [{ key: 'id', label: 'Host', align: 'left' }, { key: 'cpu', label: 'CPU' }, { key: 'mem', label: 'Memory' }]
  // The table's own tree, called inside a render so its hooks run, for the
  // handler each header is given.
  const press = (props, key) => {
    let tree
    const Probe = () => { tree = SortableTable({ columns, rows: [], rowKey: r => r.id, ...props }); return null }
    html(<Probe />)
    const find = el => {
      if (Array.isArray(el)) return el.map(find).find(Boolean)
      if (!el?.props) return null
      return el.type === SortableTh && el.props.sortKey === key ? el.props : find(el.props.children)
    }
    find(tree).onToggle(key)
  }
  const told = []
  const onSort = s => told.push(s)
  press({ onSort }, 'cpu')
  press({ onSort, defaultSort: 'cpu' }, 'cpu')
  press({ onSort, defaultSort: 'cpu', defaultDir: 'asc' }, 'cpu')
  press({ onSort, defaultSort: 'cpu', defaultDir: 'asc' }, 'mem')
  // useSortedRows' cycle: largest first, smallest first, then the rows' own order.
  assert.deepEqual(told, [{ key: 'cpu', dir: 'desc' }, { key: 'cpu', dir: 'asc' }, null, { key: 'mem', dir: 'desc' }])
  assert.equal(
    html(<SortableTable columns={columns} rows={[{ id: 'a', cpu: 1, mem: 2 }]} rowKey={r => r.id} onSort={onSort} />),
    html(<SortableTable columns={columns} rows={[{ id: 'a', cpu: 1, mem: 2 }]} rowKey={r => r.id} />),
    'nothing is drawn for it',
  )
})

test('KpiCardRow leaves out the ⋮ of the card that says so, and of no other', () => {
  const cards = [{ lbl: 'Uptime', val: 65, unit: '%', status: 'neutral' }, { lbl: 'Checks', val: 60, unit: '', status: 'neutral' }]
  const both = html(<KpiCardRow cards={cards} />)
  assert.equal((both.match(/class="card-menu-btn"/g) ?? []).length, 2)
  const one = html(<KpiCardRow cards={[{ ...cards[0], menu: false }, cards[1]]} />)
  assert.match(one, /<div class="kpi-card-head"><span class="lbl">Uptime<\/span><\/div>/)
  assert.deepEqual([...one.matchAll(/class="card-menu-btn" title="([^"]+) options"/g)].map(m => m[1]), ['Checks'])
})

// HomePage.jsx's strip, as its Health tab drew it before HealthStrip took it.
const homeStrip = statuses => (
  <div className="health-strip">
    {statuses.map((st, i) => (
      <div
        key={i}
        className="health-block"
        style={{ background: statusColor(st), opacity: st === 'healthy' ? 0.5 : 1 }}
        title={`Status: ${st}`}
      />
    ))}
  </div>
)

test('HealthStrip draws Home\'s strip exactly, whoever holds the drag', () => {
  const statuses = ['healthy', 'warning', 'critical', 'neutral']
  const blocks = statuses.map(status => ({ status, title: `Status: ${status}` }))
  const focus = { sel: null, blockProps: () => null }
  assert.equal(html(<HealthStrip blocks={blocks} focus={focus} />), html(homeStrip(statuses)))
  assert.equal(html(<HealthStrip blocks={blocks} spanAt={i => ({ from: i, to: i + 1 })} onPick={noop} />), html(homeStrip(statuses)))
})

test('HealthStrip: the band covers the blocks the drag does, by the strip\'s own gaps', () => {
  const blocks = Array.from({ length: 4 }, () => ({ status: 'healthy' }))
  const out = html(<HealthStrip blocks={blocks} focus={{ sel: { from: 1, to: 2 }, blockProps: () => null }} />)
  assert.match(out, /^<div class="health-strip is-focusing">/)
  assert.match(out, /<div class="health-focus-band" style="left:calc\(\(\(100% - 6px\) \/ 4\) \* 1 \+ 2px\);width:calc\(\(\(100% - 6px\) \/ 4\) \* 2 \+ 2px\)"><\/div><\/div>$/)
})

test('HealthStrip: a block that failed for part of its time is healthy under a cap no shorter than a third', () => {
  const style = b => html(<HealthStrip blocks={[b]} />).match(/class="health-block" style="([^"]*)"/)[1]
  const cap = (status, pct) => `background:linear-gradient(to bottom, ${statusColor(status)} ${pct}%, color-mix(in srgb, ${statusColor('healthy')} 50%, transparent) ${pct}%)`
  assert.equal(style({ status: 'critical', bad: 0.005 }), cap('critical', 33.33))
  assert.equal(style({ status: 'warning', bad: 0.5 }), cap('warning', 50))
  // Failed throughout, or healthy throughout: the block Home draws.
  assert.equal(style({ status: 'critical', bad: 1 }), `background:${statusColor('critical')};opacity:1`)
  assert.equal(style({ status: 'healthy', bad: 0 }), `background:${statusColor('healthy')};opacity:0.5`)
  assert.equal(style({ status: 'neutral', bad: 0 }), `background:${statusColor('neutral')};opacity:1`)
  // Nobody checked: as quiet as a healthy one.
  assert.equal(style({ status: 'neutral', bad: 0, quiet: true }), `background:${statusColor('neutral')};opacity:0.5`)
})

test('HealthStrip that only shows has no crosshair, and one image to say what it shows', () => {
  const out = html(<HealthStrip blocks={[{ status: 'healthy', title: 'up' }]} label="Checkout: 60 of 60 minutes up" height={18} />)
  assert.match(out, /^<div class="health-strip is-still" role="img" aria-label="Checkout: 60 of 60 minutes up">/)
  assert.match(out, /style="[^"]*height:18px" title="up"/)
})

// RuntimeRail.jsx's strip, as it stood before ScopeBar took it.
const runtimeStrip = (host, reveal) => (
  <div className={`rt-scope${reveal === 'hidden' ? ' is-hidden' : ''}${reveal === 'revealed' ? ' is-revealed' : ''}`}>
    <span>
      Showing runtime results for{' '}
      {host ? <>host - <span className="rt-scope-host">{host}</span></> : <span className="rt-scope-what">all hosts</span>}
    </span>
  </div>
)

test('the Runtime tab\'s strip, through ScopeBar, is the strip it was', () => {
  const win = resolveWindow({ kind: 'preset', value: '1h' })
  const id = 'ip-10-0-142-133'
  for (const reveal of ['natural', 'hidden', 'revealed']) {
    for (const host of [null, id]) {
      const out = html(<RuntimeScope win={win} roster={runtimeRoster(win, host)} selectedId={host} onShowAll={noop} reveal={reveal} />)
      assert.equal(out, html(runtimeStrip(host, reveal)), `${reveal}, ${host}`)
    }
  }
})

test('ScopeBar: what is picked, what is known of it, then the ways on and the way back', () => {
  assert.equal(
    html(<ScopeBar label="Only Pixel 8" detail="412 sessions" action={<a href="/x">Open</a>} onClear={noop} clearLabel="Show all phones" />),
    '<div class="rt-scope"><span>Only Pixel 8</span><span class="rt-scope-detail">412 sessions</span>'
    + '<span class="rt-scope-end"><a href="/x">Open</a><button type="button" class="logs-filters-clear">Show all phones</button></span></div>',
  )
})
