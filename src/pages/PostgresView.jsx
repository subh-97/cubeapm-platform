import { useCallback, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Gauge, ScanSearch, Lock, Activity, ChartLine } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import ViewTabs from '@/components/shared/ViewTabs'
import FilterSelect from '@/components/shared/FilterSelect'
import KpiCardRow from '@/components/shared/KpiCardRow'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import StatusDot from '@/components/shared/StatusDot'
import CardChart from '@/components/charts/CardChart'
import CardMenu, { CardActionContext } from '@/components/CardMenu'
import { useScrollReveal, revealClass } from '@/hooks/useScrollReveal'
import { resolveWindow, shiftWindow } from '@/data/timeWindow'
import {
  PG_INSTANCES, PG_SLICE_IDS, pgInstance, pgQueriesForWindow, pgKpisForWindow, pgBlockingForWindow,
  pgFleetForWindow, pgMetricsForWindow, pgNearestSnapshot, pgBusiestSnapshotIn, lockEpisodeIn,
} from '@/data/postgres'
import { pgUrl, PG_TABS } from '@/utils/route'
import { infraColor } from '@/utils/chartPalette'
import { statusForDbLoad, statusForBlocked, STATUS } from '@/utils/status'
import { changeText } from '@/utils/changeText'
import { collapseSpacing } from '@/utils/sql/formatSql'
import PgLoadPanel from '@/components/postgres/PgLoadPanel'
import PgTopQueries from '@/components/postgres/PgTopQueries'
import PgQueryDetail from '@/components/postgres/PgQueryDetail'
import PgLocks from '@/components/postgres/PgLocks'
import PgActiveQueries from '@/components/postgres/PgActiveQueries'
import PgCallingServices from '@/components/postgres/PgCallingServices'
import { PgDrawerHost } from '@/components/postgres/pgDrawerHost'
import { fmtAas, fmtDur, fmtNum, fmtTime } from '@/components/postgres/pgFormat'
import '@/components/postgres/postgres.css'

// The instance page's tabs (docs/query-insights/DESIGN.md D1): production's
// two views and its four sub-tabs in one row, Waits & Dimensions being the
// load panel's legend now.
const TAB_META = {
  'top-queries': { label: 'Top Queries', Icon: Gauge },
  query: { label: 'Query Detail', Icon: ScanSearch },
  locks: { label: 'Locks', Icon: Lock },
  active: { label: 'Active Queries', Icon: Activity },
  metrics: { label: 'Metrics', Icon: ChartLine },
}

const ALL = 'ALL'

/**
 * PostgreSQL in Infrastructure: the fleet of instances, and an instance's
 * Query Insights (docs/query-insights/DESIGN.md). The service page's frame,
 * turned to face the database: an instance strip with Database and User
 * filters, one row of tabs, a KPI row, and the tab's body. The path is the
 * place (D12); the query string holds the slice, the Locks view and the
 * snapshot, so a moment can be pasted into an incident channel.
 */
export default function PostgresView({ goHome, pg, timeRange, setTimeRange, settingsOpen, setSettingsOpen, setToast, onOpenLink, onOpenTrace }) {
  const win = useMemo(() => resolveWindow(timeRange), [timeRange])
  const navigate = useNavigate()
  const location = useLocation()
  const params = useMemo(() => new URLSearchParams(location.search), [location.search])
  const inst = pg?.instance ? pgInstance(pg.instance) : null
  const tab = PG_TABS.includes(pg?.tab) ? pg.tab : 'top-queries'

  // One navigation for a place and its query string: `next` changes the path
  // (instance, tab, query), `patch` the keys (null removes one). Changing only
  // keys replaces the entry, so a slice or a snapshot is not a Back step.
  const go = useCallback((next = {}, patch = {}, { keep = true } = {}) => {
    const url = pgUrl({ instance: inst?.id ?? null, tab, queryId: pg?.queryId ?? null, ...next })
    const p = new URLSearchParams(keep ? location.search : '')
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '') p.delete(k); else p.set(k, String(v))
    }
    const s = p.toString()
    const target = url + (s ? `?${s}` : '')
    if (target === location.pathname + location.search) return
    navigate(target, { replace: url === location.pathname })
  }, [inst, tab, pg, location, navigate])
  const setParam = useCallback((key, value) => go({}, { [key]: value }), [go])

  const onCardAction = useCallback((action, title) => {
    setToast?.(`${action} · ${title} - that screen is not part of this prototype yet.`)
  }, [setToast])

  const syncId = `pg~${inst?.id ?? 'fleet'}~${tab}`
  const { reveal, onScroll } = useScrollReveal(syncId)
  const [drawerHost, setDrawerHost] = useState(null)

  const crumbs = (
    <>
      <a onClick={goHome}>CubeAPM</a>
      <span className="sep">/</span>
      <span className="crumb-static">Infrastructure</span>
      <span className="sep">/</span>
      {inst ? <a onClick={() => navigate(pgUrl())}>PostgreSQL</a> : <span className="current">PostgreSQL</span>}
      {inst && (
        <>
          <span className="sep">/</span>
          <span className={tab === 'top-queries' ? 'current mono' : 'crumb-static mono'}>{inst.id}</span>
          {tab !== 'top-queries' && (
            <>
              <span className="sep">/</span>
              <span className="current">{TAB_META[tab].label}</span>
            </>
          )}
        </>
      )}
    </>
  )

  return (
    <CardActionContext.Provider value={onCardAction}>
      <PageBar timeRange={timeRange} setTimeRange={setTimeRange} showSettings settingsOpen={settingsOpen} setSettingsOpen={setSettingsOpen}>
        {crumbs}
      </PageBar>
      {inst ? (
        <InstancePage
          inst={inst} tab={tab} win={win} pg={pg} params={params} setParam={setParam} go={go} syncId={syncId}
          setTimeRange={setTimeRange} reveal={reveal} onScroll={onScroll} onOpenLink={onOpenLink} onOpenTrace={onOpenTrace}
          drawerHost={drawerHost} setDrawerHost={setDrawerHost} setToast={setToast}
        />
      ) : (
        <div className="svc-main infra-main">
          <Fleet win={win} syncId={syncId} setTimeRange={setTimeRange} onOpen={id => navigate(pgUrl({ instance: id }))} />
        </div>
      )}
    </CardActionContext.Provider>
  )
}

/* ============ The fleet (D14) ============ */

function Fleet({ win, syncId, setTimeRange, onOpen }) {
  const rows = useMemo(() => pgFleetForWindow(win), [win])
  const atWin = w => pgFleetForWindow(w)
  const lines = (key, rs) => rs.map((r, i) => ({ key: r.id, label: r.id, color: infraColor(i), rows: r[key] }))
  const columns = [
    { key: 'id', label: 'Instance', align: 'left', mono: true, render: r => <span className="pg-caller-name"><StatusDot status={r.status} size="sm" />{r.id}</span> },
    { key: 'engine', label: 'Engine', align: 'left' },
    { key: 'vcpus', label: 'vCPUs' },
    { key: 'load', label: 'DB load (AAS)', render: r => fmtAas(r.load) },
    { key: 'loadPerVcpu', label: 'Load / vCPU', render: r => <CellBar fill={Math.min(100, r.loadPerVcpu * 100)}>{r.loadPerVcpu.toFixed(2)}</CellBar> },
    { key: 'connections', label: 'Connections', render: r => fmtNum(r.connections) },
    { key: 'callsPerSec', label: 'Calls / s', render: r => fmtNum(r.callsPerSec) },
    { key: 'peakBlocked', label: 'Peak blocked' },
  ]
  const RANK = { [STATUS.critical]: 3, [STATUS.warning]: 2, [STATUS.healthy]: 1 }
  const sorted = rows
    .map(r => {
      const status = [statusForDbLoad(r.loadPerVcpu), statusForBlocked(r.peakBlocked)].sort((a, b) => (RANK[b] ?? 0) - (RANK[a] ?? 0))[0]
      return { ...r, status }
    })
    .sort((a, b) => (RANK[b.status] ?? 0) - (RANK[a.status] ?? 0) || b.loadPerVcpu - a.loadPerVcpu)
  return (
    <>
      <div className="infra-card-grid">
        <CardChart win={win} onFocus={setTimeRange} syncId={syncId} span="third" title="DB load (AAS)" fmt={fmtAas} series={lines('loadSeries', rows)} forWindow={w => ({ series: lines('loadSeries', atWin(w)) })} />
        <CardChart win={win} onFocus={setTimeRange} syncId={syncId} span="third" title="Calls / s" fmt={v => fmtNum(v)} series={lines('callsSeries', rows)} forWindow={w => ({ series: lines('callsSeries', atWin(w)) })} />
        <CardChart win={win} onFocus={setTimeRange} syncId={syncId} span="third" title="Connections" fmt={v => fmtNum(v)} series={lines('connectionsSeries', rows)} forWindow={w => ({ series: lines('connectionsSeries', atWin(w)) })} />
      </div>
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-left">Summary</div>
          <CardMenu kind="table" title="Summary" columns={columns.map(c => c.label)} />
        </div>
        <SortableTable columns={columns} rows={sorted} rowKey={r => r.id} onRowClick={r => onOpen(r.id)} />
      </div>
    </>
  )
}

/* ============ An instance (D1) ============ */

function InstancePage({ inst, tab, win, pg, params, setParam, go, syncId, setTimeRange, reveal, onScroll, onOpenLink, onOpenTrace, drawerHost, setDrawerHost, setToast }) {
  const drawerCtx = useMemo(() => ({ host: drawerHost, onOpenLink, setToast }), [drawerHost, onOpenLink, setToast])
  const db = params.get('db') || ALL
  const user = params.get('user') || ALL
  const slice = PG_SLICE_IDS.includes(params.get('slice')) ? params.get('slice') : 'wait_type'
  const lockView = params.get('view') === 'by-snapshot' ? 'by-snapshot' : 'by-query'
  const snapParam = Number(params.get('snap'))
  const snapMs = Number.isFinite(snapParam) && snapParam > 0 ? snapParam : null
  const rootFilter = params.get('root') || null

  const queries = useMemo(() => pgQueriesForWindow(win, inst.id), [win, inst.id])
  const databases = useMemo(() => [...new Set(queries.filter(q => !q.system).map(q => q.database))].sort(), [queries])
  const users = useMemo(() => [...new Set(queries.filter(q => !q.system).map(q => q.user))].sort(), [queries])
  const filter = useMemo(() => (db === ALL && user === ALL ? null : (q => (db === ALL || q.database === db) && (user === ALL || q.user === user))), [db, user])

  const blocking = useMemo(() => pgBlockingForWindow(win, inst.id), [win, inst.id])
  const tabs = PG_TABS.map(id => ({ id, ...TAB_META[id], ...(id === 'locks' && blocking.roots.length ? { count: blocking.roots.length } : null) }))

  // Query Detail opens on the query asked for, else the one with the most load.
  const appQueries = queries.filter(q => !q.system && (!filter || filter(q))).sort((a, b) => b.load - a.load)
  const queryId = pg?.queryId && queries.some(q => q.id === pg.queryId) ? pg.queryId : appQueries[0]?.id ?? null
  const openQuery = id => go({ tab: 'query', queryId: id })
  const openLocksAt = ms => go({ tab: 'locks', queryId: null }, { view: 'by-snapshot', snap: ms, root: null })
  const onOpenService = serviceId => onOpenLink?.({ view: 'service', serviceId, subTab: 'db' })

  const episode = lockEpisodeIn(win)
  const shade = episode ? [{ x1: episode.fromMs, x2: episode.toMs, tone: statusForBlocked(blocking.peakBlocked) }] : []

  const pickSnap = ms => setParam('snap', pgBusiestSnapshotIn(win, inst.id, ms))
  const pickLockSnap = ms => {
    // A click on or near the shading picks the deepest chain nearest it.
    const chains = blocking.chains
    if (!chains.length) return
    const near = chains.reduce((a, c) => (Math.abs(c.ms - ms) < Math.abs(a.ms - ms) ? c : a), chains[0])
    if (Math.abs(near.ms - ms) > 5 * 60 * 1000) return
    go({}, { view: 'by-snapshot', snap: near.ms, root: null })
  }

  let body
  if (tab === 'top-queries') {
    body = (
      <>
        <InstanceKpis win={win} inst={inst} filter={filter} />
        <PgLoadPanel win={win} instanceId={inst.id} slice={slice} onSlice={s => setParam('slice', s === 'wait_type' ? null : s)} filter={filter} syncId={syncId} onFocus={setTimeRange} />
        <PgTopQueries win={win} instanceId={inst.id} filter={filter} onOpenQuery={openQuery} syncId={syncId} onFocus={setTimeRange} />
        <PgCallingServices win={win} instanceId={inst.id} onOpenService={onOpenService} />
      </>
    )
  } else if (tab === 'query') {
    body = queryId
      ? <PgQueryDetail key={queryId} win={win} instanceId={inst.id} queryId={queryId} onOpenLocks={() => go({ tab: 'locks', queryId: null })} onOpenLink={onOpenLink} onOpenTrace={onOpenTrace} onOpenService={onOpenService} syncId={syncId} onFocus={setTimeRange} />
      : <div className="panel"><div className="err-empty">No query ran on this instance in this range.</div></div>
  } else if (tab === 'locks') {
    // With no snapshot asked for, By snapshot opens on production's first:
    // the most blocked, the latest of those (the picker's order).
    const lockSnap = snapMs ?? [...blocking.chains]
      .filter(c => !rootFilter || c.rootQueryId === rootFilter)
      .sort((a, b) => b.waiters - a.waiters || b.ms - a.ms)[0]?.ms ?? null
    body = (
      <>
        <InstanceKpis win={win} inst={inst} filter={filter} />
        <PgLoadPanel
          win={win} instanceId={inst.id} slice={slice} onSlice={s => setParam('slice', s === 'wait_type' ? null : s)} filter={filter}
          syncId={syncId} onFocus={setTimeRange} intervals={shade}
          marker={lockView === 'by-snapshot' && lockSnap ? { ms: lockSnap, label: fmtTime(lockSnap) } : null}
          defaultSelected="Lock"
          onPick={pickLockSnap}
          info={<>Average active sessions by wait. Shaded where sessions were blocked{blocking.peakBlocked ? `, up to ${blocking.peakBlocked} at once` : ''}: click the shading to open the snapshot there.</>}
        />
        <PgLocks
          win={win} instanceId={inst.id} view={lockView} onView={v => setParam('view', v === 'by-query' ? null : v)}
          snapMs={lockSnap} onSnap={ms => setParam('snap', ms)} onOpenQuery={openQuery}
          rootFilter={rootFilter} onRootFilter={id => setParam('root', id)}
          onViewSnapshot={(root, ms) => go({}, { view: 'by-snapshot', snap: ms, root })}
        />
      </>
    )
  } else if (tab === 'active') {
    const latest = pgNearestSnapshot(win, win.nowSec * 1000)
    const cur = snapMs ?? latest
    body = (
      <>
        <InstanceKpis win={win} inst={inst} filter={filter} />
        <PgLoadPanel
          win={win} instanceId={inst.id} slice={slice} onSlice={s => setParam('slice', s === 'wait_type' ? null : s)} filter={filter}
          syncId={syncId} onFocus={setTimeRange} marker={{ ms: cur, label: fmtTime(cur) }} onPick={pickSnap}
          info={<>Average active sessions by wait. Click the chart to see the sessions at that moment; the dashed line marks the snapshot below.</>}
        />
        <PgActiveQueries win={win} instanceId={inst.id} snapMs={cur} onSnap={ms => setParam('snap', ms)} onOpenQuery={openQuery} onOpenLocks={openLocksAt} filter={filter} />
      </>
    )
  } else {
    body = <PgMetrics win={win} inst={inst} syncId={syncId} setTimeRange={setTimeRange} />
  }

  const queryOptions = appQueries.map(q => collapseSpacing(q.text))
  const current = queries.find(q => q.id === queryId)

  return (
    <>
      <div className="card-tab-strip">
        <div className="subtab-row">
          <div className="subtab-left">
            <FilterSelect className="is-endpoint pg-instance-select" label="Instance" value={inst.id} options={PG_INSTANCES.map(i => i.id)} onSelect={id => id && go({ instance: id, queryId: null }, { snap: null, root: null })} />
          </div>
          <div className="subtab-filters">
            <FilterSelect label="Database" value={db} options={[ALL, ...databases]} onSelect={v => setParam('db', v === ALL ? null : v)} />
            <FilterSelect label="User" value={user} options={[ALL, ...users]} onSelect={v => setParam('user', v === ALL ? null : v)} />
          </div>
        </div>
        <ViewTabs tabs={tabs} active={tab} onSelect={id => go({ tab: id, queryId: id === 'query' ? queryId : null })} ariaLabel="Instance views" />
      </div>
      <PgDrawerHost.Provider value={drawerCtx}>
        <div className="pg-body">
          <div className="svc-main infra-main" onScroll={onScroll}>
            {tab === 'query' && current && (
              <div className={`endpoint-strip is-sticky${revealClass(reveal)}`}>
                <FilterSelect
                  className="is-endpoint"
                  label="Query"
                  value={collapseSpacing(current.text)}
                  options={queryOptions.includes(collapseSpacing(current.text)) ? queryOptions : [collapseSpacing(current.text), ...queryOptions]}
                  onSelect={v => { const q = queries.find(x => collapseSpacing(x.text) === v); if (q) openQuery(q.id) }}
                />
              </div>
            )}
            {body}
          </div>
          <div className="pg-drawer-host" ref={setDrawerHost} />
        </div>
      </PgDrawerHost.Provider>
    </>
  )
}

/* ============ The KPI row (D2) ============ */

function InstanceKpis({ win, inst, filter }) {
  const prevWin = useMemo(() => shiftWindow(win, win.spanSec), [win])
  const k = useMemo(() => pgKpisForWindow(win, inst.id, filter), [win, inst.id, filter])
  const p = useMemo(() => pgKpisForWindow(prevWin, inst.id, filter), [prevWin, inst.id, filter])
  const period = 'previous period'
  const lat = fmtDur(k.avgLatencyMs)
  const cards = [
    { lbl: 'DB load', val: fmtAas(k.load), unit: `AAS of ${inst.vcpus} vCPUs`, status: statusForDbLoad(k.loadPerVcpu), change: changeText(k.load, p.load, period), title: `${fmtAas(k.loadPerVcpu)} sessions per vCPU` },
    { lbl: 'Calls / s', val: fmtNum(k.callsPerSec), unit: '', status: STATUS.neutral, change: changeText(k.callsPerSec, p.callsPerSec, period) },
    { lbl: 'Avg query latency', val: lat.split(' ')[0], unit: lat.split(' ').slice(1).join(' '), status: STATUS.neutral, change: changeText(k.avgLatencyMs, p.avgLatencyMs, period) },
    { lbl: 'Peak blocked sessions', val: String(k.peakBlocked), unit: '', status: statusForBlocked(k.peakBlocked), change: changeText(k.peakBlocked, p.peakBlocked, period) },
  ]
  return <KpiCardRow cards={cards} />
}

/* ============ Metrics (production's other view) ============ */

const METRICS = [
  ['connections', 'Connections', v => fmtNum(v)],
  ['txPerSec', 'Transactions / s', v => fmtNum(v)],
  ['cacheHitPct', 'Cache hit %', v => `${v.toFixed(1)}%`],
  ['rowsFetchedPerSec', 'Rows fetched / s', v => fmtNum(v)],
  ['rowsReturnedPerSec', 'Rows returned / s', v => fmtNum(v)],
  ['deadlocks', 'Deadlocks / min', v => v.toFixed(2)],
  ['tempBytesPerSec', 'Temp bytes / s', v => fmtNum(v)],
  ['oldestXactSec', 'Oldest transaction (s)', v => v.toFixed(1)],
  ['replicationLagMs', 'Replication lag (ms)', v => fmtNum(v)],
  ['deadTuples', 'Dead tuples', v => fmtNum(v)],
]

function PgMetrics({ win, inst, syncId, setTimeRange }) {
  const m = useMemo(() => pgMetricsForWindow(win, inst.id), [win, inst.id])
  const prev = useMemo(() => pgMetricsForWindow(shiftWindow(win, win.spanSec), inst.id), [win, inst.id])
  const s = m.summary
  const period = 'previous period'
  const cards = [
    { lbl: 'Connections (peak)', val: fmtNum(Math.round(s.connectionsPeak)), unit: `of ${inst.maxConnections}`, status: STATUS.neutral, change: changeText(s.connectionsPeak, prev.summary.connectionsPeak, period) },
    { lbl: 'Transactions / s', val: fmtNum(s.txPerSec), unit: '', status: STATUS.neutral, change: changeText(s.txPerSec, prev.summary.txPerSec, period) },
    { lbl: 'Cache hit', val: s.cacheHitPct.toFixed(1), unit: '%', status: STATUS.neutral, change: null },
    { lbl: 'Replication lag', val: fmtNum(s.replicationLagMs), unit: 'ms', status: STATUS.neutral, change: changeText(s.replicationLagMs, prev.summary.replicationLagMs, period) },
  ]
  return (
    <>
      <KpiCardRow cards={cards} />
      <div className="infra-card-grid">
        {METRICS.map(([key, title, fmt]) => (
          <CardChart
            key={key} win={win} onFocus={setTimeRange} syncId={syncId} span="third" title={title} fmt={fmt}
            series={[{ key: 'value', label: inst.id, color: '#3B82F6', rows: m[key] }]}
            forWindow={w => ({ series: [{ key: 'value', label: inst.id, color: '#3B82F6', rows: pgMetricsForWindow(w, inst.id)[key] }] })}
          />
        ))}
      </div>
    </>
  )
}
