import { useMemo, useState } from 'react'
import { Search, TriangleAlert, Copy, Check } from 'lucide-react'
import GeneratedQuery from '@/components/explore/GeneratedQuery'
import CardChart from '@/components/charts/CardChart'
import RequestTraceSplit from '@/components/trace/RequestTraceSplit'
import { SortableTable } from '@/components/shared/SortableTable'
import CardMenu from '@/components/CardMenu'
import InfoTip from '@/components/shared/InfoTip'
import Nudge from '@/components/shared/Nudge'
import KpiCardRow from '@/components/shared/KpiCardRow'
import { pgQueriesForWindow, pgQuerySeries, pgSamplesForQuery, pgBlockingForWindow } from '@/data/postgres'
import { shiftWindow, noiseAt, spreadTimes } from '@/data/timeWindow'
import { RESOURCE_COLORS } from '@/utils/chartPalette'
import { STATUS, statusForIdleTxn, worstStatus } from '@/utils/status'
import { tokenizeSql } from '@/utils/sql/tokenizeSql'
import { formatSql } from '@/utils/sql/formatSql'
import { copyText } from '@/utils/clipboard'
import { changeText } from '@/utils/changeText'
import { fmtAas, fmtDur, fmtNum, fmtTime, fmtWait } from './pgFormat'
import PgLoadPanel from './PgLoadPanel'
import PgPlan from './PgPlan'
import PgCallingServices from './PgCallingServices'
import PgSessionDrawer from './PgSessionDrawer'

const QUERY_SLICES = ['wait_type', 'wait_event', 'user', 'application', 'client']

/**
 * What is wrong with a query, failures only (docs/query-insights/DESIGN.md
 * D11): Datadog's five vitals and one more, said in the Home nudge's words.
 */
function queryFindings(q, prev, blocking, { onOpenLocks, onSeePlan } = {}) {
  const out = []
  const lockShare = q.waits.Lock ?? 0
  if (lockShare > 0.25 && q.load > 0) {
    out.push({ key: 'lock', status: STATUS.warning, title: <><strong>Lock contention:</strong> {Math.round(lockShare * 100)}% of its time is spent waiting on locks</>, action: onOpenLocks && { label: 'Open Locks', onClick: onOpenLocks } })
  }
  const root = blocking.roots.find(r => r.queryId === q.id)
  if (root) {
    const idleSec = root.maxBlockMs / 1000
    out.push({ key: 'idle', status: statusForIdleTxn(idleSec), title: <><strong>Idle in transaction:</strong> held a transaction open while idle, blocking others for up to {fmtDur(root.maxBlockMs)}</>, action: onOpenLocks && { label: 'Open Locks', onClick: onOpenLocks } })
  }
  if (prev && prev.avgMs > 0 && q.avgMs / prev.avgMs >= 2 && q.callsPerMin > 0) {
    out.push({ key: 'regression', status: STATUS.warning, title: <><strong>Regression:</strong> average latency {changeText(q.avgMs, prev.avgMs, 'the previous period')}</> })
  }
  if (q.avgMs >= 1000 && q.callsPerMin > 0) {
    out.push({ key: 'slow', status: STATUS.warning, title: <><strong>Slow:</strong> {fmtDur(q.avgMs)} on average</> })
  }
  const scan = q.plans[0] && findCostliest(q.plans[0])
  if (scan?.type?.includes('Seq Scan') && scan.filter && scan.relationRows && scan.rows && scan.relationRows / scan.rows >= 1000) {
    out.push({ key: 'rows', status: STATUS.warning, title: <><strong>Row volume:</strong> reads about {fmtNum(scan.relationRows / scan.rows)} rows for each row it returns</>, action: onSeePlan && { label: 'See plan', onClick: onSeePlan } })
  }
  if (q.temp > 0 && q.callsPerMin > 0) {
    out.push({ key: 'spill', status: STATUS.warning, title: <><strong>Spills to temp files:</strong> about {fmtNum(q.temp)} temp blocks a call. Raise work_mem or add an index</> })
  }
  return out
}

function findCostliest(root) {
  let best = null
  const walk = n => { if (!best || n.self > best.self) best = n; n.children.forEach(walk) }
  walk(root)
  return best
}

// Client spans that ran this query, slowest first, for the Slow Requests list
// (D5 panel 9). Only a query a traced service runs has any.
function slowExecutions(win, q) {
  if (!q.callers.length || q.callsPerMin <= 0) return []
  const n = 24
  const times = spreadTimes(win, n)
  return times.map((ms, i) => {
    const c = q.callers[i % q.callers.length]
    const u = noiseAt(q.callsProfile.seed + 300 + i, Math.floor(ms / 1000))
    const latencyMs = Math.round((q.avgMs * (0.6 + 6 * u * u) + 0.4) * 100) / 100
    const hex = Array.from({ length: 4 }, (_, k) => Math.floor(noiseAt(q.callsProfile.seed + k * 31 + i, Math.floor(ms / 1000)) * 0xffffffff).toString(16).padStart(8, '0')).join('')
    return { traceId: hex, endpoint: `${c.service} · ${c.endpoint}`, latencyMs, timeMs: ms, timestamp: fmtTime(ms) }
  }).sort((a, b) => b.latencyMs - a.latencyMs)
}

/**
 * Query Detail (docs/query-insights/DESIGN.md D5), in the service Detail tab's
 * order: what the query is, what is wrong with it, how much, where its time
 * goes and who runs it, how it behaves over time, its plan, what the server
 * saw, which requests waited on it, and who calls it.
 */
export default function PgQueryDetail({ win, instanceId, queryId, onOpenLocks, onOpenLink, onOpenTrace, onOpenService, syncId, onFocus }) {
  const [slice, setSlice] = useState('wait_type')
  const [sampleKey, setSampleKey] = useState(null)
  const [copied, setCopied] = useState(false)

  const q = useMemo(() => pgQueriesForWindow(win, instanceId).find(r => r.id === queryId) ?? null, [win, instanceId, queryId])
  const prevWin = useMemo(() => shiftWindow(win, win.spanSec), [win])
  const prev = useMemo(() => pgQueriesForWindow(prevWin, instanceId).find(r => r.id === queryId) ?? null, [prevWin, instanceId, queryId])
  const blocking = useMemo(() => pgBlockingForWindow(win, instanceId), [win, instanceId])
  const series = useMemo(() => (q ? pgQuerySeries(win, instanceId, q.id) : null), [win, instanceId, q])
  const samples = useMemo(() => (q ? pgSamplesForQuery(win, instanceId, q.id) : []), [win, instanceId, q])
  const slow = useMemo(() => (q ? slowExecutions(win, q) : []), [win, q])
  const filter = useMemo(() => (r => r.id === queryId), [queryId])

  if (!q) return <div className="panel"><div className="err-empty">This query did not run on this instance in this range.</div></div>

  const period = win.label ? 'previous period' : 'previous period'
  const findings = queryFindings(q, prev, blocking, {
    onOpenLocks,
    onSeePlan: () => document.getElementById('pg-plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  })
  const cards = [
    { lbl: 'Load', val: fmtAas(q.load), unit: 'AAE', status: STATUS.neutral, change: changeText(q.load, prev?.load, period) },
    { lbl: 'Calls / min', val: fmtNum(q.callsPerMin), unit: '', status: STATUS.neutral, change: changeText(q.callsPerMin, prev?.callsPerMin, period) },
    { lbl: 'Avg latency', val: fmtDur(q.avgMs).split(' ')[0], unit: fmtDur(q.avgMs).split(' ').slice(1).join(' '), status: STATUS.neutral, change: changeText(q.avgMs, prev?.avgMs, period) },
    { lbl: 'Rows / call', val: fmtNum(q.rowsPerCall), unit: '', status: STATUS.neutral, change: null },
  ]

  const card = (title, metricSeries, color, fmt, key = 'value') => ({
    title,
    series: [{ key, label: title, color, rows: metricSeries }],
    fmt,
    forWindow: w => {
      const s = pgQuerySeries(w, instanceId, q.id)
      const pick = { 'Calls / min': s.callsPerMin, 'Avg latency': s.avgMs, 'Rows / call': s.rowsPerCall }[title]
      return { series: [{ key, label: title, color, rows: pick }] }
    },
  })

  const sampleCols = [
    { key: 'ms', label: 'Time', align: 'left', render: s => fmtTime(s.ms, { date: true }) },
    { key: 'pid', label: 'PID', mono: true },
    { key: 'state', label: 'State', align: 'left' },
    { key: 'wait', label: 'Wait', align: 'left', sortKey: 'waitType', render: s => fmtWait(s.waitType, s.waitEvent) },
    { key: 'runningMs', label: 'Running for', render: s => fmtDur(s.runningMs) },
    { key: 'blockedBy', label: 'Blocked by', align: 'left', sortable: false, render: s => (s.blockedBy.length ? s.blockedBy.join(', ') : '—') },
    { key: 'app', label: 'Application', align: 'left' },
    { key: 'user', label: 'User', align: 'left' },
  ]
  const si = sampleKey ? samples.findIndex(s => s.id === sampleKey) : -1
  const sRow = si >= 0 ? samples[si] : null
  const sampleSession = sRow && {
    pid: sRow.pid, state: sRow.state, waitType: sRow.waitType, waitEvent: sRow.waitEvent, queryId: q.id, query: q.text,
    app: q.app, user: q.user, database: q.database, client: q.client, backendStartMs: sRow.ms - 3_600_000,
    xactStartMs: sRow.ms - sRow.runningMs - 1, queryStartMs: sRow.ms - sRow.runningMs, stateChangeMs: sRow.ms - sRow.runningMs,
    blockingPids: sRow.blockedBy, lockMode: null, lockedTable: null,
  }

  const searchInLogs = () => onOpenLink?.({
    view: 'logs',
    chips: [
      { field: 'event_name', op: 'eq', value: 'db.server.query_sample' },
      { field: 'host.name', op: 'eq', value: instanceId },
      { field: 'postgresql.query_id', op: 'eq', value: q.id },
    ],
  })

  return (
    <>
      <div className="panel pg-sql-panel">
        <GeneratedQuery query={formatSql(q.text)} tokenize={tokenizeSql} title="Query" />
        <div className="pg-sql-meta">
          <span className="pg-table-chip mono">{q.database}</span>
          <span>Query ID <span className="mono">{q.id}</span></span>
          <button type="button" className="hbtn icon-only" title="Copy query ID" aria-label="Copy query ID"
            onClick={async () => { if (await copyText(q.id)) { setCopied(true); setTimeout(() => setCopied(false), 1400) } }}>
            {copied ? <Check /> : <Copy />}
          </button>
          <span className="pg-muted">{q.plans.length} {q.plans.length === 1 ? 'plan' : 'plans'} · user {q.user} · application {q.app}</span>
        </div>
      </div>

      {findings.length > 0 && (
        <Nudge
          status={worstStatus(...findings.map(f => f.status))}
          icon={TriangleAlert}
          label="Findings"
          items={findings}
        />
      )}

      <KpiCardRow cards={cards} />

      <PgLoadPanel
        win={win}
        instanceId={instanceId}
        slice={slice}
        onSlice={setSlice}
        slices={QUERY_SLICES}
        filter={filter}
        title="Load"
        unit="AAE"
        ceiling={false}
        syncId={syncId}
        onFocus={onFocus}
        info={<>This query&apos;s average active executions: how many of its executions were running or waiting at once, on average, split by what they waited on or who ran them.</>}
      />

      <div className="infra-card-grid">
        <CardChart win={win} onFocus={onFocus} syncId={syncId} span="half" {...card('Calls / min', series.callsPerMin, '#3B82F6', v => fmtNum(v))} />
        <CardChart win={win} onFocus={onFocus} syncId={syncId} span="half" {...card('Avg latency', series.avgMs, '#3B82F6', v => fmtDur(v))} />
        <CardChart win={win} onFocus={onFocus} syncId={syncId} span="half" {...card('Rows / call', series.rowsPerCall, '#3B82F6', v => fmtNum(v))} />
        <CardChart
          win={win} onFocus={onFocus} syncId={syncId} span="half" title="Shared blocks / call" fmt={v => fmtNum(v)}
          series={[
            { key: 'hit', label: 'Hit', color: RESOURCE_COLORS.used, rows: series.blocksHitPerCall },
            { key: 'read', label: 'Read', color: RESOURCE_COLORS.committed, rows: series.blocksReadPerCall },
          ]}
          forWindow={w => {
            const s = pgQuerySeries(w, instanceId, q.id)
            return { series: [{ key: 'hit', label: 'Hit', color: RESOURCE_COLORS.used, rows: s.blocksHitPerCall }, { key: 'read', label: 'Read', color: RESOURCE_COLORS.committed, rows: s.blocksReadPerCall }] }
          }}
        />
      </div>

      <PgPlan key={q.id} plans={q.plans} />

      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-left">
            Samples
            <InfoTip label="About samples">
              What the server saw: pg_stat_activity snapshots of sessions running this query, kept as
              Logs records (event_name db.server.query_sample). Newest first; a row opens the session.
            </InfoTip>
          </div>
          <div className="panel-head-right">
            <button type="button" className="hbtn" onClick={searchInLogs}><Search aria-hidden="true" />Search in Logs</button>
            <CardMenu kind="table" title="Samples" columns={sampleCols.map(c => c.label)} />
          </div>
        </div>
        <SortableTable
          columns={sampleCols}
          rows={samples}
          rowKey={s => s.id}
          defaultSort="ms"
          selectedKey={sRow?.id}
          onRowClick={s => setSampleKey(s.id)}
          empty="No sample of this query in this range"
        />
      </div>
      {sRow && (
        <PgSessionDrawer
          session={sampleSession}
          ms={sRow.ms}
          rows={samples.length}
          index={si}
          role={sRow.blockedBy.length ? 'waiter' : null}
          onNavigate={i => setSampleKey(samples[i].id)}
          onClose={() => setSampleKey(null)}
        />
      )}

      <div className="panel pg-slow-panel">
        {slow.length ? (
          <RequestTraceSplit
            title="Slow executions"
            data={slow}
            onOpenTrace={onOpenTrace}
            limit={10}
            rowMeta={r => <>{r.timestamp} · trace <span className="mono">{r.traceId.slice(0, 8)}</span></>}
            durationLabel={r => fmtDur(r.latencyMs)}
            emptyPreview="Select an execution to view the request's trace"
          />
        ) : (
          <>
            <div className="panel-head"><div className="panel-head-left">Slow executions</div></div>
            <div className="err-empty">No traced service ran this query in this range: {q.app} runs it without traces.</div>
          </>
        )}
      </div>

      <PgCallingServices win={win} instanceId={instanceId} queryId={q.id} title="Called by" onOpenService={onOpenService} />
    </>
  )
}
