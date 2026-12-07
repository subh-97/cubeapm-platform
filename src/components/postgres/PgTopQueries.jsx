import { useMemo, useState } from 'react'
import TitleDropdown from '@/components/shared/TitleDropdown'
import TableQuerySearch from '@/components/TableQuerySearch'
import SearchCount from '@/components/shared/SearchCount'
import InfoTip from '@/components/shared/InfoTip'
import CardMenu from '@/components/CardMenu'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import { pgQueriesForWindow } from '@/data/postgres'
import { parsePodQuery, matchesPod, highlightsFor } from '@/utils/tableQuery'
import { highlightTerms } from '@/utils/highlight'
import { collapseSpacing } from '@/utils/sql/formatSql'
import { fmtDur, fmtNum, fmtPct } from './pgFormat'

// Production's search dialect for this table (reference/production.md):
// query:, database:, query_id:, plus user: as GCP and Datadog filter by.
const QUERY_FIELDS = [
  { name: 'query', key: 'text' },
  { name: 'database', key: 'database' },
  { name: 'query_id', key: 'id' },
  { name: 'user', key: 'user' },
]
const NO_HITS = { query: [], database: [], query_id: [], user: [] }

const QUERY_SCOPES = ['Application queries', 'All queries', 'System queries']
const inScope = (q, scope) => (scope === 'All queries' ? true : scope === 'System queries' ? q.system : !q.system)

const info = (label, text) => <InfoTip label={`About ${label}`}>{text}</InfoTip>

/**
 * Top Queries (docs/query-insights/DESIGN.md D4, as reviewed): production's
 * table, its first seven columns (query, database, query id, % of load, total
 * time, calls, average latency), in the platform's own table and search: Home's
 * and Infra's Summary's. Ranked by load with the system queries hidden (R1,
 * R2); a row opens the query in Query Detail, where its per-call figures, plan
 * and callers are.
 */
export default function PgTopQueries({ win, instanceId, onOpenQuery }) {
  const [scope, setScope] = useState(QUERY_SCOPES[0])
  const [query, setQuery] = useState('')

  const all = useMemo(() => pgQueriesForWindow(win, instanceId), [win, instanceId])
  const scoped = useMemo(() => all.filter(q => inScope(q, scope)), [all, scope])
  const { node, ok } = parsePodQuery(query, QUERY_FIELDS)
  const searching = ok && !!query.trim()
  const rows = useMemo(() => (searching ? scoped.filter(q => matchesPod(node, q, QUERY_FIELDS)) : scoped), [scoped, node, searching])
  const hits = useMemo(() => (searching ? highlightsFor(node, QUERY_FIELDS) : NO_HITS), [node, searching])
  const maxPct = Math.max(1, ...rows.map(q => q.loadPct))

  const columns = [
    {
      key: 'text', label: 'Query', align: 'left', sortKey: 'text',
      info: info('Query', 'The normalised statement, as pg_stat_statements records it: literals become ? or $n. A row opens it in Query Detail.'),
      render: q => <span className="pg-sql-clamp mono" title={q.text}>{highlightTerms(collapseSpacing(q.text), hits.query, 'svc-hit')}</span>,
    },
    {
      key: 'database', label: 'Database', align: 'left',
      info: info('Database', 'The database the statement ran in.'),
      render: q => highlightTerms(q.database, hits.database, 'svc-hit'),
    },
    {
      key: 'id', label: 'Query ID', align: 'left', mono: true,
      info: info('Query ID', 'pg_stat_statements’ queryid: the same statement keeps it across sessions and restarts.'),
      render: q => <span className="pg-query-id">{highlightTerms(q.id, hits.query_id, 'svc-hit')}</span>,
    },
    {
      key: 'loadPct', label: '% of load',
      info: info('% of load', 'The share of the database’s load (average active sessions) this statement accounts for over the range.'),
      render: q => <CellBar fill={(q.loadPct / maxPct) * 100}>{fmtPct(q.loadPct)}</CellBar>,
    },
    {
      key: 'totalMs', label: 'Total time',
      info: info('Total time', 'Time spent executing the statement over the range, all calls together.'),
      render: q => fmtDur(q.totalMs),
    },
    {
      key: 'totalCalls', label: 'Calls',
      info: info('Calls', 'How many times the statement ran over the range.'),
      render: q => fmtNum(Math.round(q.totalCalls)),
    },
    {
      key: 'avgMs', label: 'Avg latency',
      info: info('Avg latency', 'Total time divided by calls: the average execution time of one call.'),
      render: q => fmtDur(q.avgMs),
    },
  ]

  return (
    <div className="panel pg-top-queries">
      <div className="panel-head is-stacked">
        <div className="panel-head-row">
          <div className="panel-head-left">
            <TitleDropdown value={scope} options={QUERY_SCOPES} onChange={setScope} ariaLabel="Which queries" />
          </div>
          <CardMenu kind="table" title="Top Queries" columns={columns.map(c => c.label)} />
        </div>
        <TableQuerySearch
          onApply={setQuery}
          fields={QUERY_FIELDS}
          placeholder="Search by query, database or query_id (e.g. query:abc AND database:value)"
          status={<SearchCount active={searching} shown={rows.length} total={scoped.length} noun="queries" />}
        />
      </div>
      <SortableTable
        columns={columns}
        rows={rows}
        rowKey={q => q.id}
        defaultSort="loadPct"
        onRowClick={q => onOpenQuery(q.id)}
        empty={searching ? `No query matches “${query.trim()}”.` : 'No query ran in this range'}
      />
    </div>
  )
}
