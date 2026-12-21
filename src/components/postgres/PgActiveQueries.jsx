import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { SortableTable } from '@/components/shared/SortableTable'
import FilterSelect from '@/components/shared/FilterSelect'
import CardMenu from '@/components/CardMenu'
import InfoTip from '@/components/shared/InfoTip'
import { pgSnapshotAt, pgSnapshotTimes } from '@/data/postgres'
import { statusForIdleTxn } from '@/utils/status'
import { collapseSpacing } from '@/utils/sql/formatSql'
import { fmtDur, fmtTime, fmtWait } from './pgFormat'
import PgSessionDrawer from './PgSessionDrawer'

/**
 * Active Queries (docs/query-insights/DESIGN.md D8): production's sessions
 * table for one snapshot, any snapshot in the range rather than only the latest
 * (R13). The load chart above is the index of snapshots, so a click on it picks
 * one; ‹ › step through them, and the picker lists them all. The line over the
 * table is production's context line, carrying GCP's summary.
 */
export default function PgActiveQueries({ win, instanceId, snapMs, onSnap, onOpenQuery, onOpenLocks }) {
  const [onlyBlocking, setOnlyBlocking] = useState(false)
  const [drawerKey, setDrawerKey] = useState(null)

  const times = useMemo(() => pgSnapshotTimes(win, instanceId, { blockingOnly: onlyBlocking }), [win, instanceId, onlyBlocking])
  const cur = times.includes(snapMs) ? snapMs : (snapMs != null && !onlyBlocking ? snapMs : times[0] ?? null)
  const snap = useMemo(() => (cur != null ? pgSnapshotAt(instanceId, cur, win.nowSec) : null), [instanceId, cur, win.nowSec])

  const sessions = useMemo(() => snap?.sessions ?? [], [snap])
  const active = useMemo(() => sessions
    .filter(s => s.state !== 'idle')
    .map(s => ({ ...s, key: String(s.pid), queryAgeMs: s.queryStartMs != null ? cur - s.queryStartMs : null, xactAgeMs: s.xactStartMs != null ? cur - s.xactStartMs : null }))
    .sort((a, b) => (b.queryAgeMs ?? 0) - (a.queryAgeMs ?? 0))
    .slice(0, 50), [sessions, cur])

  const counts = useMemo(() => {
    const by = st => sessions.filter(s => s.state === st).length
    const waiting = {}
    for (const s of sessions) if (s.state !== 'idle' && s.waitType && s.waitType !== 'Client') waiting[s.waitType] = (waiting[s.waitType] ?? 0) + 1
    return { total: sessions.length, active: by('active'), idleTxn: by('idle in transaction'), idle: by('idle'), waiting }
  }, [sessions])

  const label = ms => fmtTime(ms)
  const ordered = useMemo(() => [...times].sort((a, b) => a - b), [times])
  const step = d => {
    const i = ordered.indexOf(cur)
    const next = i < 0 ? ordered[ordered.length - 1] : ordered[i + d]
    if (next != null) onSnap(next)
  }

  // The user's order (review, 2026-12-18): who, what, and what holds it up
  // first, then production's remaining columns (back on review, 2026-12-21)
  // in production's order. Rows stay longest running first.
  const columns = [
    { key: 'pid', label: 'PID', align: 'left', mono: true },
    { key: 'query', label: 'Query', align: 'left', sortable: false, render: s => <span className="pg-sql-clamp mono" title={s.query}>{collapseSpacing(s.query)}</span> },
    { key: 'state', label: 'State', align: 'left' },
    {
      key: 'blockedBy', label: 'Blocked by', align: 'left', sortable: false,
      render: s => (s.blockingPids.length
        ? s.blockingPids.map(pid => (
          <button key={pid} type="button" className="pg-link mono" onClick={e => { e.stopPropagation(); onOpenLocks(cur) }} title="Open this snapshot in Locks">{pid}</button>
        ))
        : '—'),
    },
    { key: 'database', label: 'Database', align: 'left' },
    { key: 'user', label: 'User', align: 'left' },
    { key: 'app', label: 'Application', align: 'left' },
    { key: 'queryAgeMs', label: 'Query age', render: s => fmtDur(s.queryAgeMs) },
    {
      key: 'xactAgeMs', label: 'Transaction age',
      render: s => (s.state === 'idle in transaction'
        ? <span className={`pg-idle ${statusForIdleTxn((cur - s.stateChangeMs) / 1000)}`}>{fmtDur(s.xactAgeMs)} · idle {fmtDur(cur - s.stateChangeMs)}</span>
        : fmtDur(s.xactAgeMs)),
    },
    { key: 'wait', label: 'Wait', align: 'left', sortKey: 'waitType', render: s => fmtWait(s.waitType, s.waitEvent) },
    { key: 'client', label: 'Client', align: 'left', mono: true },
  ]

  const di = drawerKey ? active.findIndex(s => s.key === drawerKey) : -1
  const dRow = di >= 0 ? active[di] : null
  const waits = Object.entries(counts.waiting).map(([k, v]) => `${k} ${v}`).join(' · ')

  return (
    <div className="panel">
      <div className="panel-head is-stacked">
        <div className="panel-head-row">
          <div className="panel-head-left">
            Active queries
            <InfoTip label="About Active queries">
              Sessions that were not idle in one pg_stat_activity snapshot, longest running first (top
              50). Click the load chart to pick a moment; snapshots are taken every 10 s.
            </InfoTip>
          </div>
          <CardMenu kind="table" title="Active queries" columns={columns.map(c => c.label)} />
        </div>
        <div className="pg-snap-bar">
          <button type="button" className="hbtn icon-only" onClick={() => step(-1)} disabled={cur == null || ordered[0] === cur} title="Earlier snapshot" aria-label="Earlier snapshot"><ChevronLeft /></button>
          <FilterSelect
            className="is-endpoint pg-field pg-snap-select"
            label="Snapshot"
            value={cur != null ? label(cur) : ''}
            options={times.map(label)}
            onSelect={v => { const ms = times.find(t => label(t) === v); if (ms != null) onSnap(ms) }}
            placeholder="No snapshot"
          />
          <button type="button" className="hbtn icon-only" onClick={() => step(1)} disabled={cur == null || ordered[ordered.length - 1] === cur} title="Later snapshot" aria-label="Later snapshot"><ChevronRight /></button>
          <label className="pg-check">
            <input type="checkbox" checked={onlyBlocking} onChange={e => setOnlyBlocking(e.target.checked)} />
            Only snapshots with blocking
          </label>
        </div>
        {snap && (
          <p className="pg-context-line">
            At <strong>{fmtTime(cur, { date: true })}</strong>: {counts.total} connections · {counts.active} active · {counts.idleTxn} idle in transaction · {counts.idle} idle
            {waits && <> · waiting: {waits}</>}
          </p>
        )}
      </div>
      <SortableTable
        columns={columns}
        rows={active}
        rowKey={s => s.key}
        selectedKey={dRow?.key}
        onRowClick={s => setDrawerKey(s.key)}
        empty={cur != null ? `No active sessions at ${fmtTime(cur)}` : 'No snapshot in this range'}
      />
      {dRow && (
        <PgSessionDrawer
          session={dRow}
          ms={cur}
          rows={active.length}
          index={di}
          role={snap?.chains.some(c => c.pid === dRow.pid) ? 'root' : dRow.blockingPids.length ? 'waiter' : null}
          onNavigate={i => setDrawerKey(active[i].key)}
          onClose={() => setDrawerKey(null)}
          onOpenQuery={onOpenQuery}
        />
      )}
    </div>
  )
}
