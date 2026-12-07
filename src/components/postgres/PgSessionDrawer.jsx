import { useContext, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { LogRecordDrawer } from '@/components/LogRecordDrawer'
import { formatLocal } from '@/utils/timeRange'
import { STATUS } from '@/utils/status'
import { copyText } from '@/utils/clipboard'
import { PgDrawerHost } from './pgDrawerHost'

// A session's fields as the record the Logs and Traces drawer reads
// (docs/query-insights/DESIGN.md D9): db.* tags make it a Database call, so
// the drawer leads with the system, the operation and how long it has run, and
// titles it by the statement.
function sessionRecord(s, ms) {
  const op = (s.query.match(/^\s*(\w+)/)?.[1] ?? '').toUpperCase()
  const runMs = s.queryStartMs != null ? Math.max(0, ms - s.queryStartMs) : null
  const xactAge = s.xactStartMs != null ? Math.max(0, ms - s.xactStartMs) : null
  const tags = {
    'db.system': 'postgresql',
    'db.name': s.database,
    ...(s.query ? { 'db.statement': s.query, 'db.operation': op } : null),
    ...(runMs != null && s.state !== 'idle' ? { duration_ms: Math.round(runMs) } : null),
    pid: s.pid,
    state: s.state,
    wait_event_type: s.waitType ?? 'CPU',
    ...(s.waitEvent ? { wait_event: s.waitEvent } : null),
    ...(s.queryId ? { query_id: s.queryId } : null),
    application_name: s.app,
    usename: s.user,
    client_addr: s.client,
    ...(s.blockingPids?.length ? { blocking_pids: s.blockingPids.join(', ') } : null),
    ...(s.lockMode ? { lock_mode: s.lockMode } : null),
    ...(s.lockedTable ? { locked_table: s.lockedTable } : null),
    ...(s.xactStartMs != null ? { xact_start: formatLocal(s.xactStartMs, 'MMM DD HH:mm:ss') } : null),
    ...(xactAge != null ? { transaction_age_ms: Math.round(xactAge) } : null),
    ...(s.queryStartMs != null ? { query_start: formatLocal(s.queryStartMs, 'MMM DD HH:mm:ss') } : null),
    backend_start: formatLocal(s.backendStartMs, 'MMM DD HH:mm:ss'),
  }
  const iso = new Date(ms).toISOString()
  return {
    id: `pg-session:${s.pid}:${ms}`,
    level: 'info',
    message: s.query || `${s.state} session`,
    time: new Date(ms),
    dateStr: iso.slice(0, 10),
    timeStr: iso.slice(11, 23),
    tags,
  }
}

/**
 * One session of a snapshot, in the 560 px record drawer Logs and Traces use.
 * Newer / Older step through the table it was opened from. Its badge says the
 * session's part in a blocking chain, or its state.
 */
export default function PgSessionDrawer({ session, ms, rows, index, onNavigate, onClose, role, onOpenQuery }) {
  const { host, onOpenLink: openPage, setToast } = useContext(PgDrawerHost) ?? {}
  const record = useMemo(() => sessionRecord(session, ms), [session, ms])
  const badge = role === 'root'
    ? { status: STATUS.critical, label: 'Root blocker' }
    : session.blockingPids?.length
      ? { status: STATUS.warning, label: 'Blocked' }
      : { status: STATUS.info, label: session.state === 'idle in transaction' ? 'Idle in transaction' : session.state === 'active' ? 'Active' : 'Idle' }
  const onOpenLink = link => {
    if (link?.view === 'pg-query') onOpenQuery?.(link.queryId)
  }
  // A field's "add to search" opens the samples in Logs, filtered by it: the
  // session is a db.server.query_sample record there.
  const onAddChip = chip => openPage?.({ view: 'logs', chips: [{ field: 'event_name', op: 'eq', value: 'db.server.query_sample' }, chip] })
  const onCopy = async (text, message) => { if (await copyText(text)) setToast?.(message ?? 'Copied to clipboard') }
  if (!host) return null
  return createPortal((
    <LogRecordDrawer
      className="pg-session-drawer"
      record={record}
      searchTerms={[]}
      onAddChip={onAddChip}
      onCopy={onCopy}
      onClose={onClose}
      index={index}
      total={rows}
      onNavigate={onNavigate}
      badge={badge}
      onOpenLink={onOpenLink}
      tabs={session.queryId && onOpenQuery ? [{
        id: 'query',
        label: 'Query',
        render: () => (
          <div className="pg-drawer-query">
            <p>This session was running query <span className="mono">{session.queryId}</span>.</p>
            <button type="button" className="hbtn" onClick={() => onOpenQuery(session.queryId)}>Open in Query Detail</button>
          </div>
        ),
      }] : undefined}
    />
  ), host)
}
