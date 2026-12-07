import { useMemo, useState } from 'react'
import { Search, Copy, Check } from 'lucide-react'
import GeneratedQuery from '@/components/explore/GeneratedQuery'
import CardChart from '@/components/charts/CardChart'
import RequestTraceSplit from '@/components/trace/RequestTraceSplit'
import { SortableTable } from '@/components/shared/SortableTable'
import CardMenu from '@/components/CardMenu'
import InfoTip from '@/components/shared/InfoTip'
import { pgQueriesForWindow, pgQuerySeries, pgSamplesForQuery } from '@/data/postgres'
import { noiseAt, spreadTimes } from '@/data/timeWindow'
import { RESOURCE_COLORS } from '@/utils/chartPalette'
import { tokenizeSql } from '@/utils/sql/tokenizeSql'
import { formatSql } from '@/utils/sql/formatSql'
import { copyText } from '@/utils/clipboard'
import { fmtAas, fmtDur, fmtNum, fmtTime, fmtWait } from './pgFormat'
import PgLoadPanel from './PgLoadPanel'
import PgPlan from './PgPlan'
import PgQueryBlocking from './PgQueryBlocking'
import PgCallingServices from './PgCallingServices'
import PgSessionDrawer from './PgSessionDrawer'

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
 * Query Detail (docs/query-insights/DESIGN.md D5, as reviewed): what the query
 * is, production's six charts, its plan, the blocking it took part in, what
 * the server saw, which requests waited on it, and who calls it.
 */
export default function PgQueryDetail({ win, instanceId, queryId, onOpenLink, onOpenTrace, onOpenService, onOpenQuery, onOpenLocks, syncId, onFocus }) {
  const [sampleKey, setSampleKey] = useState(null)
  const [copied, setCopied] = useState(false)

  const q = useMemo(() => pgQueriesForWindow(win, instanceId).find(r => r.id === queryId) ?? null, [win, instanceId, queryId])
  const series = useMemo(() => (q ? pgQuerySeries(win, instanceId, q.id) : null), [win, instanceId, q])
  const samples = useMemo(() => (q ? pgSamplesForQuery(win, instanceId, q.id) : []), [win, instanceId, q])
  const slow = useMemo(() => (q ? slowExecutions(win, q) : []), [win, q])
  const filter = useMemo(() => (r => r.id === queryId), [queryId])

  if (!q) return <div className="panel"><div className="err-empty">This query did not run on this instance in this range.</div></div>

  // Production's six charts, in its order and its words
  // (reference/production.md, "Query detail"): one line each in brand blue
  // where production drew green (R4), hit and read under production's legend
  // names, and the wait split in the load drilldown's frame, on the window's
  // own buckets (R16).
  const ONE = '#3B82F6'
  const line = (title, pick, fmt, infoText) => ({
    title,
    info: <InfoTip label={`About ${title}`}>{infoText}</InfoTip>,
    fmt,
    series: [{ key: 'value', label: title, color: ONE, rows: pick(series) }],
    forWindow: w => ({ series: [{ key: 'value', label: title, color: ONE, rows: pick(pgQuerySeries(w, instanceId, q.id)) }] }),
  })
  const blocks = s => [
    { key: 'hit', label: 'hit_per_call', color: RESOURCE_COLORS.used, rows: s.blocksHitPerCall },
    { key: 'read', label: 'read_per_call', color: RESOURCE_COLORS.committed, rows: s.blocksReadPerCall },
  ]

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
        </div>
      </div>

      <div className="infra-card-grid">
        <CardChart win={win} onFocus={onFocus} syncId={syncId} span="half"
          {...line('Load (avg active executions)', x => x.load, v => fmtAas(v), 'How many executions of this query were running or waiting at once, on average: its calls a second times its average duration.')} />
        <CardChart win={win} onFocus={onFocus} syncId={syncId} span="half"
          {...line('Calls per Minute', x => x.callsPerMin, v => fmtNum(v), 'How many times the query ran each minute.')} />
        <CardChart win={win} onFocus={onFocus} syncId={syncId} span="half"
          {...line('Avg Latency', x => x.avgMs, v => fmtDur(v), 'The average execution time of one call, each minute.')} />
        <CardChart win={win} onFocus={onFocus} syncId={syncId} span="half"
          {...line('Rows per Call', x => x.rowsPerCall, v => fmtNum(v), 'Rows returned or affected by one call, on average.')} />
        <CardChart
          win={win} onFocus={onFocus} syncId={syncId} span="half" title="Shared Blocks per Call" fmt={v => fmtNum(v)}
          info={<InfoTip label="About Shared Blocks per Call">Shared buffer blocks one call found in cache (hit) and had to read from disk or the OS cache (read).</InfoTip>}
          series={blocks(series)}
          forWindow={w => ({ series: blocks(pgQuerySeries(w, instanceId, q.id)) })}
        />
        <PgLoadPanel
          card
          cardTitle="Sessions Running It, by Wait Type"
          win={win}
          instanceId={instanceId}
          slice="wait_type"
          filter={filter}
          title="Load"
          unit="AAE"
          ceiling={false}
          syncId={syncId}
          onFocus={onFocus}
          info="Sessions running this query, by what they were waiting on: average active executions per wait type over the range, and each type's share."
        />
      </div>

      <PgPlan key={q.id} plans={q.plans} />

      <PgQueryBlocking win={win} instanceId={instanceId} queryId={q.id} onOpenQuery={onOpenQuery} onOpenLocks={onOpenLocks} />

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
