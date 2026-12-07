import { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import TitleDropdown from '@/components/shared/TitleDropdown'
import TableQuerySearch from '@/components/TableQuerySearch'
import SearchCount from '@/components/shared/SearchCount'
import SeriesBudgetFooter from '@/components/charts/SeriesBudgetFooter'
import { useSeriesBudget } from '@/components/charts/useSeriesBudget'
import { fixesAxis } from '@/components/charts/seriesBudget'
import { SplitEndpointList, SplitChartCard, SplitChartLegend, EndpointBreakdownRows } from '@/components/split/SplitParts'
import { pgQueriesForWindow, pgQuerySeries, pgCallersForWindow } from '@/data/postgres'
import { parsePodQuery, matchesPod } from '@/utils/tableQuery'
import { infraColor } from '@/utils/chartPalette'
import { collapseSpacing } from '@/utils/sql/formatSql'
import { fmtAas, fmtDur, fmtNum, fmtPct } from './pgFormat'

// Production's search dialect for this table (reference/production.md):
// query:, database:, query_id:, plus user: as GCP and Datadog filter by.
const QUERY_FIELDS = [
  { name: 'query', key: 'text' },
  { name: 'database', key: 'database' },
  { name: 'query_id', key: 'id' },
  { name: 'user', key: 'user' },
]

const QUERY_SCOPES = ['Application queries', 'All queries', 'System queries']
const inScope = (q, scope) => (scope === 'All queries' ? true : scope === 'System queries' ? q.system : !q.system)

// The split's three cards (DESIGN.md D4): a query's load, its rate and its
// latency. Single-query areas draw in these; a line per query takes its row's
// colour.
const CHARTS = [
  { title: 'Load (avg active executions)', metric: 'load', color: '#3B82F6', unit: ' AAE', formatVal: fmtAas },
  { title: 'Calls / min', metric: 'calls', color: '#A78BFA', unit: '', formatVal: v => fmtNum(v) },
  { title: 'Avg latency', metric: 'avg', color: '#F472B6', unit: '', formatVal: v => fmtDur(v) },
]

const nameOf = q => collapseSpacing(q.text)

// The list's columns after the query: the service DB tab's Time % bar becomes
// production's % of load, then calls, average and rows per call. The per-call
// I/O production also listed is diagnosis, and lives in Query Detail.
const COLUMNS = [
  { key: 'text', label: 'Query' },
  {
    key: 'loadPct', label: '% of load',
    cell: q => (
      <div className="split-ep-bar">
        <span className="split-ep-cell dim">{fmtPct(q.loadPct)}</span>
        <span className="track"><span className="fill" style={{ width: `${Math.min(100, q.loadPct)}%` }} /></span>
      </div>
    ),
  },
  { key: 'callsPerMin', label: 'Calls', cell: q => <div className="split-ep-cell" title={`${fmtNum(q.callsPerMin)} calls a minute`}>{fmtNum(q.callsPerMin)}/m</div> },
  { key: 'avgMs', label: 'Avg', cell: q => <div className="split-ep-cell dim">{fmtDur(q.avgMs)}</div> },
  { key: 'rowsPerCall', label: 'Rows/call', cell: q => <div className="split-ep-cell dim">{fmtNum(q.rowsPerCall)}</div> },
]

// "Called by" rows in the callers block's shape: each service endpoint (or
// application) and its share of the query's executions.
function calledBy(win, instanceId, q) {
  const callers = pgCallersForWindow(win, instanceId, q.id)
  const total = callers.reduce((a, c) => a + c.executions, 0) || 1
  const rows = []
  for (const c of callers) {
    const minutes = win.pastMinutes || 1
    if (c.kind === 'service') {
      for (const e of c.endpoints) {
        rows.push({ endpoint: `${c.name} · ${e.endpoint}`, kind: 'web', timeConsumedPct: Math.round((e.executions / total) * 100), rpm: e.executions / minutes, avg: Math.round(q.avgMs * 100) / 100, errPct: 0 })
      }
    } else {
      rows.push({ endpoint: c.name, kind: 'app', timeConsumedPct: Math.round((c.executions / total) * 100), rpm: c.executions / minutes, avg: Math.round(q.avgMs * 100) / 100, errPct: 0 })
    }
  }
  return rows
}

/**
 * Top Queries (docs/query-insights/DESIGN.md D4), as the service DB tab's
 * split: the list ranked by load beside three charts that follow the row picked,
 * with the query's callers under them, and a way on to Query Detail.
 */
export default function PgTopQueries({ win, instanceId, filter, onOpenQuery, syncId, onFocus }) {
  const [scope, setScope] = useState(QUERY_SCOPES[0])
  const [query, setQuery] = useState('')
  const [selName, setSelName] = useState(null)
  const [hoverKey, setHoverKey] = useState(null)

  const all = useMemo(() => pgQueriesForWindow(win, instanceId).filter(q => !filter || filter(q)), [win, instanceId, filter])
  const scoped = useMemo(() => all.filter(q => inScope(q, scope)), [all, scope])
  const hidden = all.filter(q => q.system).length
  const { node, ok } = parsePodQuery(query, QUERY_FIELDS)
  const rows = useMemo(() => (ok && query.trim() ? scoped.filter(q => matchesPod(node, q, QUERY_FIELDS)) : scoped), [scoped, node, ok, query])
  const selIdx = selName != null ? rows.findIndex(q => nameOf(q) === selName) : -1
  const sel = selIdx >= 0 ? rows[selIdx] : null

  // Every chart over any window, as the DB tab's: the window's queries in this
  // scope, each one's series, filed under its name.
  const at = useMemo(() => {
    const cache = new WeakMap()
    return w => {
      if (cache.has(w)) return cache.get(w)
      const list = w === win ? rows : pgQueriesForWindow(w, instanceId).filter(q => (!filter || filter(q)) && inScope(q, scope))
      const sorted = [...list].sort((a, b) => b.load - a.load)
      const rowSeries = new Map()
      const lines = sorted.map((q, i) => {
        const s = pgQuerySeries(w, instanceId, q.id)
        const entry = { load: s.load, calls: s.callsPerMin, avg: s.avgMs }
        rowSeries.set(nameOf(q), entry)
        return { key: `q${i}`, label: nameOf(q), color: infraColor(i), ...entry }
      })
      const of = metric => lines.map(l => ({ key: l.key, label: l.label, color: l.color, data: l[metric] }))
      const out = { rowSeries, multi: { load: of('load'), calls: of('calls'), avg: of('avg') }, lines }
      cache.set(w, out)
      return out
    }
  }, [win, rows, instanceId, filter, scope])

  const own = at(win)
  const [plotWidth, setPlotWidth] = useState(0)
  const budget = useSeriesBudget(own.lines.length, plotWidth)
  const group = { drawCount: budget.count, fixAxis: fixesAxis(budget.status), onWidth: setPlotWidth, hoverKey, setHoverKey }
  const callers = useMemo(() => (sel ? calledBy(win, instanceId, sel) : []), [sel, win, instanceId])

  const title = (
    <TitleDropdown value={scope} options={QUERY_SCOPES} onChange={v => { setScope(v); setSelName(null); setHoverKey(null); budget.showFewer() }} ariaLabel="Which queries" />
  )

  return (
    <div className="svc-split pg-split">
      <SplitEndpointList
        title={title}
        endpoints={rows}
        selectedIdx={selIdx >= 0 ? selIdx : null}
        onSelect={i => setSelName(nameOf(rows[i]))}
        onClear={() => setSelName(null)}
        clearLabel="Clear"
        columns={COLUMNS}
        nameOf={nameOf}
        chipOf={q => q.database}
        renderName={q => <span className="pg-sql-clamp mono pg-split-sql">{nameOf(q)}</span>}
        defaultSort="loadPct"
        noun="queries"
        menuColumns={['% of load', 'Calls / min', 'Avg', 'Rows / call']}
        headExtra={sel && (
          <button type="button" className="split-ep-clear pg-open-detail" onClick={() => onOpenQuery(sel.id)}>
            Open in Query Detail<ArrowRight aria-hidden="true" />
          </button>
        )}
        searchNode={(
          <TableQuerySearch
            onApply={setQuery}
            fields={QUERY_FIELDS}
            placeholder="Search by query, database or query_id (e.g. query:orders AND database:appdb)"
            status={(
              <span className="pg-search-status">
                <SearchCount active={!!query.trim()} shown={rows.length} total={scoped.length} noun="queries" />
                {scope === QUERY_SCOPES[0] && hidden > 0 && !query.trim() && (
                  <span className="pg-hidden-note">{hidden} system {hidden === 1 ? 'query' : 'queries'} hidden</span>
                )}
              </span>
            )}
          />
        )}
      />
      <div className="split-charts">
        {CHARTS.map(c => (
          <SplitChartCard key={c.title} chart={c} ep={sel} at={at} group={group} noun="queries" nameOf={nameOf} syncId={syncId} win={win} onFocus={onFocus} />
        ))}
        {!sel && <SplitChartLegend lines={own.multi.load.slice(0, budget.count)} hoverKey={hoverKey} setHoverKey={setHoverKey} />}
        {!sel && <SeriesBudgetFooter budget={budget} noun="queries" />}
        {sel && <EndpointBreakdownRows rows={callers} title="Called by" empty="No traced service or application ran this query in this range" />}
      </div>
    </div>
  )
}
