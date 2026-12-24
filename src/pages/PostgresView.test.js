// PostgreSQL Query Insights' page (docs/query-insights/DESIGN.md): every tab
// of both instances renders over a short, an hour, a long and a part-future
// window; no series spends a status colour (CLAUDE.md rule 2); Top Queries
// ranks by load with the system queries hidden (R1, R2); every time and wait
// reads one way (R7, R8, R18); and the frame is the service page's.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { PG_INSTANCES, pgBlockingForWindow, pgQueriesForWindow } from '@/data/postgres'
import { REFERENCE_WINDOW } from '@/data/timeWindow'
import { pgUrl, parseRoute } from '@/utils/route'
import { fmtDur, fmtAas, fmtPct, fmtWait } from '@/components/postgres/pgFormat'
import PostgresView from './PostgresView.jsx'

const noop = () => {}
const EXPECTED = /width\(\d+\) and height\(\d+\) of chart|useLayoutEffect does nothing on the server/
function quietly(fn) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try { return fn() } finally { Object.assign(console, { warn, error }) }
}

const render = (pg, value = '1h', search = '', { asIs = false } = {}) => {
  const url = pgUrl(pg) + search
  return quietly(() => renderToStaticMarkup(
    <MemoryRouter initialEntries={[url]}>
      <PostgresView goHome={noop} pg={asIs ? { instance: null, tab: 'top-queries', queryId: null, ...pg } : parseRoute(pgUrl(pg)).pg} timeRange={{ kind: 'preset', value }} setTimeRange={noop}
        settingsOpen={false} setSettingsOpen={noop} setToast={noop} onOpenLink={noop} onOpenTrace={noop} />
    </MemoryRouter>,
  ))
}

const STATUS_HEX = /#(22C55E|F59E0B|EF4444|34D399|EAB308|F97316|FB7185)\b/i
const TABS = ['top-queries', 'query', 'locks', 'active', 'metrics']

test('the fleet and every tab of both instances render on every window, with no status hue in a series', () => {
  for (const value of ['5m', '1h', '7d', 'today']) {
    const fleet = render({ instance: null }, value)
    assert.match(fleet, />Summary</)
    assert.doesNotMatch(fleet, STATUS_HEX, `fleet ${value}`)
    for (const inst of PG_INSTANCES) {
      for (const tab of TABS) {
        const html = render({ instance: inst.id, tab }, value)
        assert.doesNotMatch(html, STATUS_HEX, `${inst.id} ${tab} ${value}`)
        assert.match(html, /class="view-tab/, `${inst.id} ${tab}: one row of tabs`)
      }
    }
  }
})

test('the frame: an Instance strip and no other filter, five tabs, Locks counting its roots, no scorecards', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'top-queries' })
  // Metrics first, and the tab an instance opens on, as production has it.
  const tabRow = html.slice(html.indexOf('class="view-tabs'))
  const order = ['Metrics', 'Top Queries', 'Query Detail', 'Locks', 'Active Queries'].map(label => tabRow.search(new RegExp(`>${label}<`)))
  assert.ok(order.every(at => at >= 0), 'all five tabs')
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'Metrics, Top Queries, Query Detail, Locks, Active Queries')
  const activeTab = h => h.match(/class="view-tab active"[^>]*>(?:<svg[\s\S]*?<\/svg>)?([^<]+)</)?.[1]
  assert.equal(activeTab(render({ instance: PG_INSTANCES[0].id })), 'Metrics', 'an instance opens on Metrics')
  assert.equal(activeTab(html), 'Top Queries')
  assert.match(html, /title="Instance: aurora-pg-insights"/)
  assert.doesNotMatch(html, /title="Database: ALL"/, 'no Database filter')
  assert.doesNotMatch(html, /title="User: ALL"/, 'no User filter')
  assert.match(html, /view-tab-count">2</, 'two root blocking queries in the hour')
  // No scorecard row over the instance's tabs: the load panel leads.
  assert.doesNotMatch(html, /class="kpi-grid"/, 'no instance scorecards')
})

test('Top Queries is production\'s table, its first seven columns, ranked by load, system queries hidden (R1, R2, R3)', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'top-queries' })
  const table = html.slice(html.indexOf('class="panel pg-top-queries"'))
  const head = table.slice(table.indexOf('<thead>'), table.indexOf('</thead>'))
  const labels = [...head.matchAll(/class="sortable-th-btn">([^<]+)</g)].map(m => m[1])
  assert.deepEqual(labels, ['Query', 'Database', 'Query ID', '% of load', 'Total time', 'Calls', 'Avg latency'])
  for (const gone of ['Rows', 'Blocks hit', 'Blocks read', 'Temp blocks']) assert.ok(!head.includes(gone), `no ${gone} column`)
  assert.match(table, /Search by query, database or query_id \(e\.g\. query:abc AND database:value\)/, "production's search")
  const top = pgQueriesForWindow(REFERENCE_WINDOW, PG_INSTANCES[0].id).filter(q => !q.system).sort((a, b) => b.load - a.load)[0]
  const firstRow = table.slice(table.indexOf('<tbody>'), table.indexOf('</tr>', table.indexOf('<tbody>')))
  assert.ok(firstRow.includes(top.id), 'the query with the most load leads, its id whole on its row')
  assert.doesNotMatch(table, /pg_stat_activity WHERE pid/, 'the collector\'s own query is not listed')
  assert.doesNotMatch(table, /system queries hidden/, 'the title\'s scope says which queries are listed')
})

test('Query Detail opens on the top query when none is named: its per-call scorecards, load, charts and plan, no findings', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'query', queryId: '6866536492582542706' })
  assert.match(html, /Execution plan \(estimated\)/)
  assert.match(html, /Highest cost/)
  assert.doesNotMatch(html, /aria-label="Findings"/, 'no findings note')
  // Production's last four Top Queries columns, as scorecards over the load panel.
  const kpis = html.slice(html.indexOf('class="kpi-grid"'), html.indexOf('class="panel pg-load-panel"'))
  assert.ok(html.indexOf('class="panel pg-sql-panel"') < html.indexOf('class="kpi-grid"'), 'under the SQL')
  assert.ok(html.indexOf('class="kpi-grid"') < html.indexOf('class="panel pg-load-panel"'), 'over the load panel')
  assert.deepEqual([...kpis.matchAll(/<span class="lbl">([^<]+)</g)].map(m => m[1]), ['Rows / call', 'Blocks hit / call', 'Blocks read / call', 'Temp blocks written'])
  assert.match(kpis, /title="24,890 per call\. Shared buffer blocks one call found in cache/, 'the exact figure on hover')
  assert.doesNotMatch(kpis, STATUS_HEX)
  // A figure that held says nothing: no "No change" line under it.
  assert.doesNotMatch(kpis, /No change/)
  // One place says which query this is: the SQL panel, whose head switches it.
  assert.doesNotMatch(html, /class="endpoint-strip/, 'no Query strip over the SQL')
  const sqlHead = html.slice(html.indexOf('class="ex-genq-head"'), html.indexOf('class="ex-genq-body'))
  assert.match(sqlHead, /class="filter-select pg-query-switch"/)
  assert.match(sqlHead, /aria-label="Switch query \(Query: SELECT count\(\*\), sum\(amount\) FROM orders WHERE customer_id = \?\)"/)
  assert.match(sqlHead, /aria-expanded="false"><span class="filter-value"><span>Switch query<\/span>/, 'the action alone, no "Query" label')
  assert.ok(sqlHead.indexOf('pg-query-switch') < sqlHead.indexOf('ex-genq-copy'), 'before Copy')
  // The query's own load panel, sliced by wait type, between the SQL and the charts.
  assert.ok(html.indexOf('class="panel pg-sql-panel"') < html.indexOf('class="panel pg-load-panel"'), 'under the SQL')
  assert.ok(html.indexOf('class="panel pg-load-panel"') < html.indexOf('class="infra-card-grid"'), 'over the charts')
  assert.match(html, /aria-label="Slice Load by"/)
  assert.match(html, /role="treegrid"/, 'the plan is a tree')
  // Production's six charts, in its order and its words.
  const titles = [...html.matchAll(/<span class="clbl-text">([^<]+)/g)].map(m => m[1])
  assert.deepEqual(titles, ['Load (avg active executions)', 'Calls per Minute', 'Avg Latency', 'Rows per Call', 'Shared Blocks per Call', 'Sessions Running It, by Wait Type'])
  assert.match(html, />hit_per_call</)
  assert.match(html, />read_per_call</)
  // A Query Detail with no query named (the tab clicked before any query was).
  const unnamed = render({ instance: PG_INSTANCES[0].id, tab: 'query' }, '1h', '', { asIs: true })
  assert.match(unnamed, /Query ID/)
  // Samples scrolls inside its own panel, under its head and column header.
  assert.match(html, /class="panel pg-samples"><div class="panel-head">[\s\S]*?class="table-scroll pg-samples-scroll"><table><thead>/)
})

test('Slow executions: an untraced query lists the samples\' ten longest, longest first; a traced one keeps its traces', () => {
  const transfer = render({ instance: PG_INSTANCES[0].id, tab: 'query', queryId: '9400689230595851307' })
  const panel = transfer.slice(transfer.indexOf('class="panel pg-slow-panel"'), transfer.indexOf('Called by'))
  assert.match(panel, /From the database&#x27;s samples: <strong>transfer<\/strong> runs this query without traces/)
  const head = panel.slice(panel.indexOf('<thead>'), panel.indexOf('</thead>'))
  const labels = [...head.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim())
  assert.deepEqual(labels, ['Running for', 'Time', 'PID', 'Wait', 'Blocked by', 'Application'])
  const durations = [...panel.slice(panel.indexOf('<tbody>')).matchAll(/<tr[^>]*><td[^>]*>([^<]+)</g)].map(m => m[1])
  assert.equal(durations.length, 10, 'ten executions')
  assert.doesNotMatch(panel, /No traced service ran this query/)
  // A query traced services run (order-service, shipment-service) keeps its traces' split.
  const traced = pgQueriesForWindow(REFERENCE_WINDOW, PG_INSTANCES[0].id).find(r => r.callers.length && r.totalCalls > 0)
  assert.ok(traced, 'a traced query runs on the instance')
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'query', queryId: traced.id })
  const tp = html.slice(html.indexOf('class="panel pg-slow-panel"'), html.indexOf('Called by'))
  assert.match(tp, /slowreq-split/)
  assert.doesNotMatch(tp, /From the database/)
})

test('Active Queries: PID, Query, State, Blocked by, Database, User, Application, then production\'s other four', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'active' })
  const table = html.slice(html.indexOf('Active queries'))
  const head = table.slice(table.indexOf('<thead>'), table.indexOf('</thead>'))
  const labels = [...head.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim())
  assert.deepEqual(labels, ['PID', 'Query', 'State', 'Blocked by', 'Database', 'User', 'Application', 'Query age', 'Transaction age', 'Wait', 'Client'])
  assert.match(html, /class="filter-select is-endpoint pg-field pg-snap-select"[^>]*title="Snapshot: /, 'the same snapshot field as Locks')
  assert.match(table, /<tbody>[\s\S]*?<td/, 'the snapshot\'s sessions are listed')
})

test('Locks opens on Blocking Samples by snapshot: production\'s tree, fixed, the query right after the PID', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'locks' })
  assert.match(html, /<span>Blocking Samples<\/span>/)
  assert.match(html, /role="tab"[^>]*aria-selected="true"[^>]*>By snapshot<[\s\S]*?aria-selected="false"[^>]*>By query</, 'By snapshot first, and the default')
  assert.doesNotMatch(html, /Root blocking query|View its snapshots/, 'By query waits for its tab')
  assert.doesNotMatch(html, /home-nudge|Worst blocking|View snapshot/, 'no worst-blocker nudge over the panel')
  // A link that names the default view opens the same samples.
  assert.equal(render({ instance: PG_INSTANCES[0].id, tab: 'locks' }, '1h', '?view=by-snapshot'), html)
  const table = html.slice(html.indexOf('<span>Blocking Samples</span>'))
  const head = table.slice(table.indexOf('<thead>'), table.indexOf('</thead>'))
  const labels = [...head.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim())
  assert.deepEqual(labels.slice(0, 3), ['PID', 'Query', 'Blocking'])
  assert.equal(labels.at(-1), 'Application')
  assert.match(html, /class="filter-select is-endpoint pg-field pg-snap-select"[^>]*title="Snapshot: [^"]+ blocked"/, 'the snapshot picker is the Instance picker\'s field, its label inside')
  assert.match(html, /class="filter-select is-endpoint pg-field pg-instance-select"/)
  assert.match(html, /1 direct · 3 total/, 'R11')
  assert.match(html, /Root blocker/)
  assert.match(html, /idle \d/, 'R9: how long the holder sat idle')
  assert.doesNotMatch(html, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/, 'R7: no UTC ISO times')
})

test('Locks by query: the range\'s samples grouped by root blocking query, each open on the queries it held up', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'locks' }, '1h', '?view=by-query')
  assert.match(html, /<span>Blocking Samples<\/span>/)
  assert.match(html, /aria-selected="true"[^>]*>By query</)
  assert.doesNotMatch(html, /pg-snap-bar/, 'no snapshot picker: the rows cover the range')
  const table = html.slice(html.indexOf('<span>Blocking Samples</span>'))
  const head = table.slice(table.indexOf('<thead>'), table.indexOf('</thead>'))
  const labels = [...head.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim())
  assert.deepEqual(labels, ['Root blocking query', 'Tables', 'Max block time', 'Max wait', 'Occurrences', 'Last seen'])
  const { roots } = pgBlockingForWindow(REFERENCE_WINDOW, PG_INSTANCES[0].id)
  assert.ok(roots.length > 1, 'more than one root blocked in the hour')
  assert.match(table, new RegExp(`${roots.length} root blocking queries over the range`))
  assert.equal((table.match(/View its snapshots →/g) ?? []).length, roots.length, 'each root opens its own samples')
  assert.equal((table.match(/class="pg-role-chip">waiting</g) ?? []).length, roots.reduce((n, r) => n + r.waiters.length, 0), 'every query it held up is listed, open')
})

test('one duration formatter and one wait wording (R8, R18, C3)', () => {
  assert.equal(fmtDur(0.34), '340 µs')
  assert.equal(fmtDur(1.354), '1.35 ms')
  assert.equal(fmtDur(133.7), '134 ms')
  assert.equal(fmtDur(1262), '1.26 s')
  assert.equal(fmtDur(21000), '21.0 s')
  assert.equal(fmtDur(125000), '2m 05s')
  assert.equal(fmtAas(0.896), '0.90')
  assert.equal(fmtAas(0.0004), '< 0.001')
  assert.equal(fmtPct(67.4), '67%')
  assert.equal(fmtWait(null, null), 'CPU')
  assert.equal(fmtWait('Lock', 'tuple'), 'Lock: tuple')
})

test('Query Detail\'s Blocking section, under the plan: both directions in one small table, or one line', () => {
  const pg = id => render({ instance: PG_INSTANCES[0].id, tab: 'query', queryId: id })
  const section = html => html.slice(html.indexOf('class="panel pg-query-blocking"'), html.indexOf('</table>', html.indexOf('class="panel pg-query-blocking"')) + 8)
  // transfer waits behind the lock-holder, and holds payout up when it holds the row itself.
  const transfer = pg('9400689230595851307')
  assert.ok(transfer.indexOf('Execution plan (estimated)') < transfer.indexOf('class="panel pg-query-blocking"'), 'under the plan')
  const t = section(transfer)
  assert.match(t, />Blocked by</)
  assert.match(t, />Blocking</)
  assert.match(t, /FOR UPDATE/, 'the lock-holder is its root blocker')
  assert.match(t, /balance - \?/, 'payout waits on it')
  assert.match(t, /Open in Locks/)
  // The missing-index lookup never waited on a lock: one muted line, no table.
  const lookup = pg('6866536492582542706')
  assert.match(lookup, /No lock waits involved this query in this range\./)
  assert.doesNotMatch(lookup.slice(lookup.indexOf('class="panel pg-query-blocking"'), lookup.indexOf('class="panel pg-query-blocking"') + 1500), /<table>/)
})
