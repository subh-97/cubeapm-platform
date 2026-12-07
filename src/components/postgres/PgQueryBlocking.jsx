import { useMemo } from 'react'
import { ArrowRight } from 'lucide-react'
import { SortableTable } from '@/components/shared/SortableTable'
import InfoTip from '@/components/shared/InfoTip'
import { pgBlockingForWindow, pgQuery } from '@/data/postgres'
import { collapseSpacing } from '@/utils/sql/formatSql'
import { fmtAgo, fmtDur } from './pgFormat'

// What this query's blocking looked like over the range, read from Locks' own
// grouping (pgBlockingForWindow): the queries it held up when it was at the
// root of a chain, and the root blockers that held it up when it waited.
function blockingRows(blocking, queryId) {
  const rows = []
  for (const root of blocking.roots) {
    if (root.queryId === queryId) {
      for (const w of root.waiters) {
        rows.push({ key: `blocking:${w.queryId}`, relation: 'Blocking', otherId: w.queryId, maxWaitMs: w.maxWaitMs, occurrences: w.occurrences, lastSeenMs: w.lastSeenMs })
      }
    }
    const me = root.waiters.find(w => w.queryId === queryId)
    if (me) {
      rows.push({ key: `blockedBy:${root.queryId}`, relation: 'Blocked by', otherId: root.queryId, maxWaitMs: me.maxWaitMs, occurrences: me.occurrences, lastSeenMs: me.lastSeenMs })
    }
  }
  return rows
}

/**
 * Query Detail's Blocking section (under the plan): Locks' By query view
 * narrowed to one query, in a single small table. "Blocking" rows are the
 * queries it held up; "Blocked by" rows are the root blockers that held it
 * up. Each row opens the other query; the head opens Locks. With nothing to
 * show it is one muted line rather than an empty state, so a query that never
 * blocked costs the page a single row of space.
 */
export default function PgQueryBlocking({ win, instanceId, queryId, onOpenQuery, onOpenLocks }) {
  const nowMs = win.nowSec * 1000
  const rows = useMemo(() => blockingRows(pgBlockingForWindow(win, instanceId), queryId), [win, instanceId, queryId])

  const columns = [
    { key: 'relation', label: 'Relation', align: 'left', render: r => <span className="pg-role-chip">{r.relation}</span> },
    {
      key: 'query', label: 'Query', align: 'left', sortable: false,
      render: r => {
        const text = pgQuery(r.otherId)?.text ?? r.otherId
        return <span className="pg-sql-line mono" title={`${text} - open in Query Detail`}>{collapseSpacing(text)}</span>
      },
    },
    { key: 'maxWaitMs', label: 'Max wait', render: r => fmtDur(r.maxWaitMs) },
    { key: 'occurrences', label: 'Occurrences' },
    { key: 'lastSeenMs', label: 'Last seen', render: r => fmtAgo(r.lastSeenMs, nowMs) },
  ]

  return (
    <div className="panel pg-query-blocking">
      <div className="panel-head">
        <div className="panel-head-left">
          Blocking
          <InfoTip label="About Blocking">
            Lock waits this query was part of over the range, grouped as Locks groups them: the
            queries it held up while it held a lock (Blocking), and the root blockers that held it
            up (Blocked by). Max wait is the longest the waiting query waited.
          </InfoTip>
        </div>
        <div className="panel-head-right">
          <button type="button" className="pg-link pg-open-locks" onClick={onOpenLocks}>
            Open in Locks<ArrowRight aria-hidden="true" />
          </button>
        </div>
      </div>
      {rows.length ? (
        <SortableTable
          columns={columns}
          rows={rows}
          rowKey={r => r.key}
          defaultSort="maxWaitMs"
          onRowClick={r => onOpenQuery(r.otherId)}
        />
      ) : (
        <p className="pg-blocking-none">No lock waits involved this query in this range.</p>
      )}
    </div>
  )
}
