import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Copy, Check } from 'lucide-react'
import GeneratedQuery from '@/components/explore/GeneratedQuery'
import CardChart from '@/components/charts/CardChart'
import RequestTraceSplit from '@/components/trace/RequestTraceSplit'
import { SortableTable } from '@/components/shared/SortableTable'
import CardMenu from '@/components/CardMenu'
import InfoTip from '@/components/shared/InfoTip'
import FilterSelect from '@/components/shared/FilterSelect'
import KpiCardRow from '@/components/shared/KpiCardRow'
import { pgQueriesForWindow, pgQuerySeries, pgSamplesForQuery } from '@/data/postgres'
import { noiseAt, shiftWindow, spreadTimes } from '@/data/timeWindow'
import { RESOURCE_COLORS } from '@/utils/chartPalette'
import { STATUS } from '@/utils/status'
import { changeText } from '@/utils/changeText'
import { tokenizeSql } from '@/utils/sql/tokenizeSql'
import { collapseSpacing, formatSql } from '@/utils/sql/formatSql'
import { copyText } from '@/utils/clipboard'
import { fmtAas, fmtDur, fmtNum, fmtTime, fmtWait } from './pgFormat'
import PgLoadPanel from './PgLoadPanel'
import PgPlan from './PgPlan'
import PgQueryBlocking from './PgQueryBlocking'
import PgCallingServices from './PgCallingServices'
import PgSessionDrawer from './PgSessionDrawer'

// What the query's own load panel can split it by: who ran it and what it
// waited on. Query and Database are left out, since both are this one query's.
const QUERY_SLICES = ['wait_type', 'wait_event', 'user', 'application', 'client']

// The four per-query figures Top Queries leaves out of its table
// (production's last four columns), as scorecards over the load panel: three
// per call, and temp blocks over the range. A per-call figure needs a call, so
// a query that did not run reads "—", and it is compared with the previous
// period only when the query ran then too (CLAUDE.md rule 6). A card says
// nothing when its figure held: a "No change" line on every card read as
// clutter (the user's call, 2026-12-18). Neutral: none of the four has a
// threshold in status.js.
function queryScorecards(q, prev) {
  const ran = q.totalCalls > 0
  const ranBefore = prev != null && prev.totalCalls > 0
  const period = 'previous period'
  const moved = t => (t == null || t.startsWith('No change') ? null : t)
  const exact = v => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—')
  const perCall = (lbl, key, about) => ({
    lbl,
    val: fmtNum(ran ? q[key] : null),
    unit: '',
    status: STATUS.neutral,
    change: ran && ranBefore ? moved(changeText(q[key], prev[key], period)) : null,
    title: ran ? `${exact(q[key])} per call. ${about}` : about,
  })
  return [
    perCall('Rows / call', 'rowsPerCall', 'Rows returned or affected by one call, on average.'),
    perCall('Blocks hit / call', 'blocksHitPerCall', 'Shared buffer blocks one call found in cache, on average.'),
    perCall('Blocks read / call', 'blocksReadPerCall', 'Shared buffer blocks one call had to read from disk or the OS cache, on average.'),
    {
      lbl: 'Temp blocks written',
      val: fmtNum(q.tempBlocksWritten),
      unit: '',
      status: STATUS.neutral,
      change: prev ? moved(changeText(q.tempBlocksWritten, prev.tempBlocksWritten, period)) : null,
      title: `${exact(q.tempBlocksWritten)} over the range. Blocks the query wrote to temporary files: sorts and hashes that outgrew work_mem and spilled to disk.`,
    },
  ]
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
 * Query Detail (docs/query-insights/DESIGN.md D5, as reviewed): what the query
 * is, its per-call figures, its load by a slice, production's six charts, its
 * plan, the blocking it took part in, what the server saw, which requests
 * waited on it, and who calls it.
 */
export default function PgQueryDetail({ win, instanceId, queryId, onOpenLink, onOpenTrace, onOpenService, onOpenQuery, onOpenLocks, syncId, onFocus }) {
  const [sampleKey, setSampleKey] = useState(null)
  const [copied, setCopied] = useState(false)
  const [slice, setSlice] = useState('wait_type')
  const samplesRef = useRef(null)

  const queries = useMemo(() => pgQueriesForWindow(win, instanceId), [win, instanceId])
  const q = useMemo(() => queries.find(r => r.id === queryId) ?? null, [queries, queryId])
  const prev = useMemo(() => pgQueriesForWindow(shiftWindow(win, win.spanSec), instanceId).find(r => r.id === queryId) ?? null, [win, instanceId, queryId])
  // The SQL panel's switcher lists the application queries by load, as Top
  // Queries ranks them, each as its SQL on one line. A system query opened
  // from a link heads the list, so the one on screen is always in it.
  const switchOptions = useMemo(() => {
    const ranked = queries.filter(r => !r.system).sort((a, b) => b.load - a.load)
    const list = (q && q.system ? [q, ...ranked] : ranked).map(r => ({ id: r.id, label: collapseSpacing(r.text) }))
    const seen = new Set()
    return list.filter(o => !seen.has(o.label) && seen.add(o.label))
  }, [queries, q])
  const series = useMemo(() => (q ? pgQuerySeries(win, instanceId, q.id) : null), [win, instanceId, q])
  const samples = useMemo(() => (q ? pgSamplesForQuery(win, instanceId, q.id) : []), [win, instanceId, q])
  const slow = useMemo(() => (q ? slowExecutions(win, q) : []), [win, q])
  const filter = useMemo(() => (r => r.id === queryId), [queryId])

  // Samples scrolls inside its panel, so a sample the drawer's ‹ › moved to
  // could sit out of sight behind the list's edge or its stuck header. Bring
  // it into the list's view, moving the list alone and never the page.
  useEffect(() => {
    const box = samplesRef.current?.querySelector('.pg-samples-scroll')
    const row = box?.querySelector('tbody tr.selected')
    if (!row) return
    const b = box.getBoundingClientRect()
    const r = row.getBoundingClientRect()
    const top = b.top + (box.querySelector('thead')?.getBoundingClientRect().height ?? 0)
    if (r.top < top) box.scrollTop -= top - r.top
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom
  }, [sampleKey])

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
  // A query no traced service runs has no request to show, but the server saw
  // its executions: Slow executions lists the samples' ten longest, longest
  // first, in Samples' own columns (review, 2026-12-21). A row opens the session.
  const longest = slow.length ? [] : [...samples].sort((a, b) => b.runningMs - a.runningMs).slice(0, 10)
  // The duration leads, so it reads from the left edge as the first column
  // does in every table here.
  const slowCols = ['runningMs', 'ms', 'pid', 'wait', 'blockedBy', 'app'].map(k => sampleCols.find(c => c.key === k))
    .map(c => (c.key === 'runningMs' ? { ...c, align: 'left' } : c))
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
        <GeneratedQuery
          query={formatSql(q.text)}
          tokenize={tokenizeSql}
          title="Query"
          actions={(
            <FilterSelect
              className="pg-query-switch"
              label="Query"
              display="Switch query"
              value={collapseSpacing(q.text)}
              options={switchOptions.map(o => o.label)}
              onSelect={label => { const o = switchOptions.find(x => x.label === label); if (o && o.id !== q.id) onOpenQuery?.(o.id) }}
            />
          )}
        />
        <div className="pg-sql-meta">
          <span className="pg-table-chip mono">{q.database}</span>
          <span>Query ID <span className="mono">{q.id}</span></span>
          <button type="button" className="hbtn icon-only" title="Copy query ID" aria-label="Copy query ID"
            onClick={async () => { if (await copyText(q.id)) { setCopied(true); setTimeout(() => setCopied(false), 1400) } }}>
            {copied ? <Check /> : <Copy />}
          </button>
        </div>
      </div>

      <KpiCardRow cards={queryScorecards(q, prev)} />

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

      <div className="panel pg-samples" ref={samplesRef}>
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
          className="pg-samples-scroll"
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
        ) : longest.length ? (
          <>
            <div className="panel-head is-stacked">
              <div className="panel-head-row">
                <div className="panel-head-left">
                  Slow executions
                  <InfoTip label="About slow executions">
                    The longest executions of this query the server&apos;s samples caught (pg_stat_activity,
                    every 10 s), longest first. No traced service runs it, so none links to a request&apos;s
                    trace; a row opens the session.
                  </InfoTip>
                </div>
                <CardMenu kind="table" title="Slow executions" columns={slowCols.map(c => c.label)} />
              </div>
              <p className="pg-context-line">From the database&apos;s samples: <strong>{q.app}</strong> runs this query without traces.</p>
            </div>
            <SortableTable
              columns={slowCols}
              rows={longest}
              rowKey={s => s.id}
              defaultSort="runningMs"
              selectedKey={sRow?.id}
              onRowClick={s => setSampleKey(s.id)}
            />
          </>
        ) : (
          <>
            <div className="panel-head"><div className="panel-head-left">Slow executions</div></div>
            <div className="err-empty">No traced service ran this query in this range, and no sample of it was caught: {q.app} runs it without traces.</div>
          </>
        )}
      </div>

      <PgCallingServices win={win} instanceId={instanceId} queryId={q.id} title="Called by" onOpenService={onOpenService} />
    </>
  )
}
