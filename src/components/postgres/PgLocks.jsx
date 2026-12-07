import { useMemo, useState } from 'react'
import { Lock, ChevronLeft, ChevronRight } from 'lucide-react'
import { SortableTable } from '@/components/shared/SortableTable'
import FilterSelect from '@/components/shared/FilterSelect'
import EmptyState from '@/components/shared/EmptyState'
import CardMenu from '@/components/CardMenu'
import InfoTip from '@/components/shared/InfoTip'
import Nudge from '@/components/shared/Nudge'
import { pgBlockingForWindow, pgSnapshotAt, pgSnapshotTimes, pgQuery } from '@/data/postgres'
import { statusForBlocked, statusForIdleTxn } from '@/utils/status'
import { collapseSpacing } from '@/utils/sql/formatSql'
import { fmtAgo, fmtDur, fmtTime, fmtWait } from './pgFormat'
import PgSessionDrawer from './PgSessionDrawer'

const VIEWS = [{ id: 'by-query', label: 'By query' }, { id: 'by-snapshot', label: 'By snapshot' }]

const sqlCell = text => <span className="pg-sql-clamp mono" title={text}>{collapseSpacing(text)}</span>

/** The worst root blocker in the range, as the findings nudge words it (D7, D11). */
function worstBlocking(blocking) {
  const r = blocking.roots[0]
  if (!r) return null
  const q = pgQuery(r.queryId)
  const chain = blocking.chains.find(c => c.rootQueryId === r.queryId && c.waiters === r.peakBlocked) ?? blocking.chains.find(c => c.rootQueryId === r.queryId)
  const idle = chain && chain.blockMs
  return { root: r, query: q, chain, idleSec: idle ? idle / 1000 : 0 }
}

// One chain of a snapshot as tree rows: the root, then everyone waiting behind
// it, at any depth (production's tree, D7).
function chainRows(chain, ms) {
  const toRow = (n, role) => ({
    key: String(n.pid), pid: n.pid, session: n.session, direct: n.direct, total: n.total, role, ms,
    children: n.children.map(k => toRow(k, 'waiter')),
  })
  return toRow(chain, 'root')
}

/**
 * Locks (docs/query-insights/DESIGN.md D7): one panel with one switch. By
 * query (the default) groups blocking over the whole range, root blocking
 * queries with the queries they held up; By snapshot is production's view, a
 * snapshot's blocking tree with its defects fixed (local times, units,
 * transaction age, direct and total counts). The load chart above shades where
 * blocking happened, marks the chosen snapshot, and picks one on a click.
 */
export default function PgLocks({ win, instanceId, view, onView, snapMs, onSnap, onOpenQuery, rootFilter, onRootFilter, onViewSnapshot }) {
  const blocking = useMemo(() => pgBlockingForWindow(win, instanceId), [win, instanceId])
  const [expanded, setExpanded] = useState(() => new Set(blocking.roots.map(r => r.queryId)))
  const [drawer, setDrawer] = useState(null)   // { index }
  const nowMs = win.nowSec * 1000

  const worst = worstBlocking(blocking)

  if (!blocking.chains.length) {
    return (
      <div className="panel">
        <EmptyState
          icon={Lock}
          title="No blocking in this range"
          description="No session waited on a lock another session held. Lock waits shorter than the 10 s collector interval may not be caught."
        />
      </div>
    )
  }

  return (
    <>
      {worst && (
        <Nudge
          status={statusForBlocked(worst.root.peakBlocked)}
          icon={Lock}
          label="Worst blocking"
          title={(
            <>
              <strong className="mono pg-nudge-sql">{collapseSpacing(worst.query?.text ?? '')}</strong>
              <span>({worst.query?.app}) blocked up to {worst.root.peakBlocked} sessions at once, {worst.root.occurrences} times in this range</span>
            </>
          )}
          facts={[
            `held the lock up to ${fmtDur(worst.root.maxBlockMs)}`,
            worst.chain?.waits?.length ? `longest wait ${fmtDur(Math.max(...worst.chain.waits.map(w => w.waitMs)))}` : null,
            `last at ${fmtTime(worst.root.lastSeenMs)}`,
          ].filter(Boolean)}
          action={{ label: 'View snapshot', onClick: () => onViewSnapshot(worst.root.queryId, worst.chain?.ms ?? null) }}
        />
      )}
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-left">
            <span>Blocking</span>
            <div className="seg-toggle" role="tablist" aria-label="Blocking view">
              {VIEWS.map(v => (
                <div
                  key={v.id}
                  role="tab"
                  tabIndex={0}
                  aria-selected={view === v.id}
                  className={`seg${view === v.id ? ' active' : ''}`}
                  onClick={() => onView(v.id)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onView(v.id) } }}
                >
                  {v.label}
                </div>
              ))}
            </div>
            <InfoTip label="About blocking">
              By query groups every blocking chain the collector caught in the range by the query at
              its root, with the queries it held up. By snapshot shows one pg_stat_activity snapshot&apos;s
              chain, as production does. Snapshots are taken every 10 s.
            </InfoTip>
          </div>
          <CardMenu kind="table" title="Blocking" />
        </div>
        {view === 'by-snapshot'
          ? <BySnapshot win={win} instanceId={instanceId} snapMs={snapMs} onSnap={onSnap} rootFilter={rootFilter} onRootFilter={onRootFilter} onOpenSession={setDrawer} drawer={drawer} onOpenQuery={onOpenQuery} />
          : <ByQuery blocking={blocking} expanded={expanded} setExpanded={setExpanded} nowMs={nowMs} onOpenQuery={onOpenQuery} onSnapshots={qid => onViewSnapshot(qid, null)} />}
      </div>
    </>
  )
}

function ByQuery({ blocking, expanded, setExpanded, nowMs, onOpenQuery, onSnapshots }) {
  const rows = useMemo(() => blocking.roots.map(r => {
    const q = pgQuery(r.queryId)
    return {
      key: r.queryId, kind: 'root', queryId: r.queryId, text: q?.text ?? r.queryId, app: q?.app, tables: q?.tables ?? [],
      maxBlockMs: r.maxBlockMs, maxWaitMs: null, occurrences: r.occurrences, lastSeenMs: r.lastSeenMs, peak: r.peakBlocked,
      children: [
        ...r.waiters.map(w => {
          const wq = pgQuery(w.queryId)
          return {
            key: `${r.queryId}>${w.queryId}`, kind: 'waiter', queryId: w.queryId, text: wq?.text ?? w.queryId, app: wq?.app, tables: wq?.tables ?? [],
            maxBlockMs: null, maxWaitMs: w.maxWaitMs, occurrences: w.occurrences, lastSeenMs: w.lastSeenMs,
          }
        }),
        { key: `${r.queryId}>link`, kind: 'link', queryId: r.queryId, text: '', tables: [], maxBlockMs: null, maxWaitMs: null, occurrences: null, lastSeenMs: null },
      ],
    }
  }), [blocking])

  const columns = [
    {
      key: 'text', label: 'Root blocking query', align: 'left', sortable: false,
      render: r => (r.kind === 'link'
        ? <button type="button" className="pg-link" onClick={e => { e.stopPropagation(); onSnapshots(r.queryId) }}>View its snapshots →</button>
        : (
          <span className="pg-blocking-q">
            {r.kind === 'waiter' && <span className="pg-role-chip">waiting</span>}
            <button type="button" className="pg-sql-btn" onClick={e => { e.stopPropagation(); onOpenQuery(r.queryId) }} title={`${r.text} - open in Query Detail`}>
              {sqlCell(r.text)}
            </button>
            {r.app && <span className="pg-app-chip">{r.app}</span>}
          </span>
        )),
    },
    { key: 'tables', label: 'Tables', align: 'left', sortable: false, render: r => r.tables.map(t => <span key={t} className="pg-table-chip mono">{t}</span>) },
    { key: 'maxBlockMs', label: 'Max block time', render: r => (r.maxBlockMs != null ? fmtDur(r.maxBlockMs) : '—') },
    { key: 'maxWaitMs', label: 'Max wait', render: r => (r.maxWaitMs != null ? fmtDur(r.maxWaitMs) : '—') },
    { key: 'occurrences', label: 'Occurrences', render: r => r.occurrences ?? '' },
    { key: 'lastSeenMs', label: 'Last seen', render: r => (r.lastSeenMs ? fmtAgo(r.lastSeenMs, nowMs) : '') },
  ]

  return (
    <>
      <div className="pg-tree-tools">
        <span className="pg-muted">{rows.length} root blocking {rows.length === 1 ? 'query' : 'queries'} over the range, the longest block first</span>
        <button type="button" className="hbtn" onClick={() => setExpanded(new Set(rows.map(r => r.key)))}>Expand all</button>
        <button type="button" className="hbtn" onClick={() => setExpanded(new Set())}>Collapse all</button>
      </div>
      <SortableTable
        columns={columns}
        rows={rows}
        rowKey={r => r.key}
        defaultSort="maxBlockMs"
        tree={{ childrenOf: r => r.children, expanded, onToggle: k => setExpanded(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n }) }}
      />
    </>
  )
}

function BySnapshot({ win, instanceId, snapMs, onSnap, rootFilter, onRootFilter, onOpenSession, drawer, onOpenQuery }) {
  // Production's picker: snapshots with blocked sessions, most blocked first.
  const snaps = useMemo(() => {
    const times = pgSnapshotTimes(win, instanceId, { blockingOnly: true, max: 2000 })
    return times.map(ms => {
      const s = pgSnapshotAt(instanceId, ms, win.nowSec)
      const roots = s.chains.map(c => c.session.queryId)
      return { ms, blocked: s.chains.reduce((a, c) => a + c.total, 0), roots, snap: s }
    }).filter(x => !rootFilter || x.roots.includes(rootFilter))
  }, [win, instanceId, rootFilter])
  const byBlocked = useMemo(() => [...snaps].sort((a, b) => b.blocked - a.blocked || b.ms - a.ms), [snaps])
  const byTime = useMemo(() => [...snaps].sort((a, b) => a.ms - b.ms), [snaps])
  const cur = snaps.find(x => x.ms === snapMs) ?? byBlocked[0] ?? null
  const label = x => `${fmtTime(x.ms)} · ${x.blocked} blocked`
  const step = d => {
    if (!cur) return
    const i = byTime.findIndex(x => x.ms === cur.ms)
    const next = byTime[i + d]
    if (next) onSnap(next.ms)
  }

  const [expanded, setExpanded] = useState(null)
  const rows = useMemo(() => (cur ? cur.snap.chains.map(c => chainRows(c, cur.ms)) : []), [cur])
  const allKeys = useMemo(() => {
    const out = new Set()
    const walk = r => { out.add(r.key); r.children.forEach(walk) }
    rows.forEach(walk)
    return out
  }, [rows])
  const open = expanded ?? allKeys
  const flat = useMemo(() => {
    const out = []
    const walk = r => { out.push(r); r.children.forEach(walk) }
    rows.forEach(walk)
    return out
  }, [rows])

  const rootQ = rootFilter ? pgQuery(rootFilter) : null

  const columns = [
    { key: 'pid', label: 'PID', align: 'left', mono: true, sortable: false, render: r => <>{r.pid}{r.role === 'root' && <span className="pg-root-chip">Root blocker</span>}</> },
    { key: 'blocking', label: 'Blocking', sortable: false, info: <InfoTip label="About Blocking">Sessions waiting directly on this one, and all sessions waiting behind it at any depth.</InfoTip>, render: r => (r.total ? `${r.direct} direct · ${r.total} total` : '—') },
    { key: 'state', label: 'State', align: 'left', sortable: false, render: r => r.session.state },
    { key: 'wait', label: 'Wait', align: 'left', sortable: false, render: r => fmtWait(r.session.waitType, r.session.waitEvent) },
    { key: 'lock', label: 'Lock mode', align: 'left', sortable: false, render: r => r.session.lockMode ?? '—' },
    { key: 'table', label: 'Locked table', align: 'left', sortable: false, render: r => r.session.lockedTable ?? '—' },
    { key: 'waiting', label: 'Waiting', sortable: false, render: r => (r.session.blockingPids.length ? fmtDur(r.ms - r.session.queryStartMs) : '—') },
    {
      key: 'xact', label: 'Transaction age', sortable: false,
      render: r => {
        const age = r.session.xactStartMs != null ? r.ms - r.session.xactStartMs : null
        if (age == null) return '—'
        if (r.session.state === 'idle in transaction') {
          const idle = r.ms - r.session.stateChangeMs
          return <span className={`pg-idle ${statusForIdleTxn(idle / 1000)}`}>{fmtDur(age)} · idle {fmtDur(idle)}</span>
        }
        return fmtDur(age)
      },
    },
    { key: 'app', label: 'Application', align: 'left', sortable: false, render: r => r.session.app },
    { key: 'query', label: 'Query', align: 'left', sortable: false, render: r => sqlCell(r.session.query) },
  ]

  const di = drawer ? flat.findIndex(r => r.key === drawer.key) : -1
  const dRow = di >= 0 ? flat[di] : null

  return (
    <>
      <div className="pg-snap-bar">
        <span className="pg-muted">Snapshot</span>
        <button type="button" className="hbtn icon-only" onClick={() => step(-1)} disabled={!cur || byTime[0]?.ms === cur.ms} title="Earlier snapshot" aria-label="Earlier snapshot"><ChevronLeft /></button>
        <FilterSelect
          label="Snapshot"
          hideLabel
          value={cur ? label(cur) : ''}
          options={byBlocked.map(label)}
          onSelect={v => { const x = byBlocked.find(s => label(s) === v); if (x) onSnap(x.ms) }}
          placeholder="No blocking snapshot"
        />
        <button type="button" className="hbtn icon-only" onClick={() => step(1)} disabled={!cur || byTime[byTime.length - 1]?.ms === cur.ms} title="Later snapshot" aria-label="Later snapshot"><ChevronRight /></button>
        <span className="pg-muted">Snapshots with blocked sessions, most blocked first. Taken once per collector interval (10 s).</span>
        {rootQ && (
          <span className="pg-filter-chip" title={rootQ.text}>
            root: <span className="mono">{collapseSpacing(rootQ.text).slice(0, 48)}{rootQ.text.length > 48 ? '…' : ''}</span>
            <button type="button" aria-label="Show every root" title="Show every root" onClick={() => onRootFilter(null)}>×</button>
          </span>
        )}
      </div>
      {cur ? (
        <SortableTable
          columns={columns}
          rows={rows}
          rowKey={r => r.key}
          sortable={false}
          selectedKey={dRow?.key}
          onRowClick={r => onOpenSession({ key: r.key })}
          tree={{ childrenOf: r => r.children, expanded: open, onToggle: k => setExpanded(() => { const n = new Set(open); if (n.has(k)) n.delete(k); else n.add(k); return n }) }}
        />
      ) : (
        <div className="err-empty">No snapshot in this range caught {rootQ ? 'this root blocking' : 'blocking'}.</div>
      )}
      {dRow && (
        <PgSessionDrawer
          session={dRow.session}
          ms={dRow.ms}
          rows={flat.length}
          index={di}
          role={dRow.role}
          onNavigate={i => onOpenSession({ key: flat[i].key })}
          onClose={() => onOpenSession(null)}
          onOpenQuery={onOpenQuery}
        />
      )}
    </>
  )
}
