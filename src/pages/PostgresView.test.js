// PostgreSQL Query Insights' page (docs/query-insights/DESIGN.md): every tab
// of both instances renders over a short, an hour, a long and a part-future
// window; no series spends a status colour (CLAUDE.md rule 2); Top Queries
// ranks by load with the system queries hidden (R1, R2); every time and wait
// reads one way (R7, R8, R18); and the frame is the service page's.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { PG_INSTANCES, pgQueriesForWindow } from '@/data/postgres'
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

test('the frame: an Instance strip with Database and User, five tabs, Locks counting its roots', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'top-queries' })
  for (const label of ['Top Queries', 'Query Detail', 'Locks', 'Active Queries', 'Metrics']) assert.match(html, new RegExp(`>${label}<`))
  assert.match(html, /Instance/)
  assert.match(html, /Database/)
  assert.match(html, /User/)
  assert.match(html, /view-tab-count">2</, 'two root blocking queries in the hour')
  assert.match(html, /class="kpi-grid"/, 'the KPI row')
  assert.match(html, /vs previous period/, 'every KPI compares (rule 6)')
})

test('Top Queries ranks by load and hides the system queries (R1, R2)', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'top-queries' })
  const top = pgQueriesForWindow(REFERENCE_WINDOW, PG_INSTANCES[0].id).filter(q => !q.system).sort((a, b) => b.load - a.load)[0]
  const first = html.indexOf('class="split-ep-row')
  assert.ok(first > 0)
  // The first row's name is the top query's text.
  assert.ok(html.slice(first, first + 1200).includes(top.text.slice(0, 30).replace(/'/g, '&#x27;')), 'top query leads')
  assert.doesNotMatch(html.slice(first), /pg_stat_activity WHERE pid/, 'the collector\'s own query is not listed')
  assert.match(html, /system queries hidden/)
})

test('Query Detail opens on the top query when none is named, with its plan and findings', () => {
  const html = render({ instance: PG_INSTANCES[0].id, tab: 'query', queryId: '6866536492582542706' })
  assert.match(html, /Execution plan \(estimated\)/)
  assert.match(html, /Highest cost/)
  assert.match(html, /Row volume:/, 'the Seq Scan finding')
  assert.match(html, /role="treegrid"/, 'the plan is a tree')
  // A Query Detail with no query named (the tab clicked before any query was).
  const unnamed = render({ instance: PG_INSTANCES[0].id, tab: 'query' }, '1h', '', { asIs: true })
  assert.match(unnamed, /Query ID/)
})

test('Locks opens grouped by query, and By snapshot is production\'s tree, fixed', () => {
  const byQuery = render({ instance: PG_INSTANCES[0].id, tab: 'locks' })
  assert.match(byQuery, /Root blocking query/)
  assert.match(byQuery, /View its snapshots/)
  const bySnap = render({ instance: PG_INSTANCES[0].id, tab: 'locks' }, '1h', '?view=by-snapshot')
  assert.match(bySnap, /1 direct · 3 total/, 'R11')
  assert.match(bySnap, /Root blocker/)
  assert.match(bySnap, /idle \d/, 'R9: how long the holder sat idle')
  assert.doesNotMatch(bySnap, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/, 'R7: no UTC ISO times')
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
