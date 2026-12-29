import { useState, useMemo, useCallback } from 'react'
import { servicesForWindow, healthHistoryForWindow, serviceEdges, externalDependencies } from '@/data/services'
import { resolveWindow, windowHint } from '@/data/timeWindow'
import { zoomRange } from '@/utils/timeRange'
import { MIN_FOCUS_MS } from '@/components/charts/useTimeFocus'
import PageBar from '@/components/layout/PageBar'
import { highlightTerms } from '@/utils/highlight'
import TableSearch from '@/components/TableSearch'
import TabBar from '@/components/shared/TabBar'
import HealthStrip from '@/components/shared/HealthStrip'
import { useStripFocus } from '@/hooks/useStripFocus'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import { parsePodQuery, matchesPod, highlightsFor, tagHighlightsFor, tagTerms, SERVICE_FIELDS } from '@/utils/tableQuery'
import HomeAlerts from '@/components/alerts/home/HomeAlerts'

// What a severity dot says when it disagrees with the numbers beside it (the
// Health tab's rows).
//
// Over a wide range both readings are true and they differ: the window averages
// out fine, and the service still broke inside it. Without this the row looks
// like a bug — a red dot next to a healthy-looking p90 — so the dot says which
// question it is answering.
function statusTitle(s) {
  if (s.status === s.aggregateStatus) return `Status: ${s.status}`
  return `Breached during this window: p90 reached ${s.peakLatencyP90} ms and errors ${s.peakErrorRatePct}%. `
    + `The figures in this row are the window's averages, which is why they read ${s.aggregateStatus} — `
    + `narrow the range to see the breach.`
}

// The one tag a row always carries: who owns the service. The rest (tier,
// oncall) stay searchable — service.tier:critical — and show on a row only
// when a search matches them, so a hit is never invisible.
const SHOWN_TAGS = new Set(['team'])

function ServiceName({ s, hits, tagHits }) {
  const tags = Object.entries(s.tags ?? {}).filter(([k, v]) => SHOWN_TAGS.has(k)
    || tagTerms(tagHits, 'service', k).some(t => String(v).toLowerCase().includes(String(t).toLowerCase())))
  return (
    <span className="infra-name-cell">
      <span>{highlightTerms(s.name, hits.service, 'svc-hit')}</span>
      {tags.map(([k, v]) => (
        <span key={k} className="svc-tag" title={`${k}: ${v} — search as service.${k}:${v}`}>
          <span className="svc-tag-k">{k}</span>
          <span className="svc-tag-v">{highlightTerms(v, tagTerms(tagHits, 'service', k), 'svc-hit')}</span>
        </span>
      ))}
    </span>
  )
}

const formatRpm = rpm => (rpm >= 1000 ? `${(rpm / 1000).toFixed(2)}K` : rpm.toFixed(2))

function DetailTable({ services, onServiceClick }) {
  const [search, setSearch] = useState('')
  const term = search.trim()
  // A query that does not parse leaves the rows alone rather than emptying the
  // table under someone mid-`service.team:(`.
  const { node: queryNode, ok } = parsePodQuery(search, SERVICE_FIELDS)

  // Filtering only removes rows, so severity order survives it — `services` is
  // already sorted critical-first at the data layer, and a search must never be
  // the thing that quietly reorders the list alphabetically.
  const shown = useMemo(
    () => (ok ? services.filter(s => matchesPod(queryNode, s, SERVICE_FIELDS)) : services),
    [services, queryNode, ok]
  )

  // Two highlight sets: the service name, and the tag chips. A term aimed at
  // one tag underlines only that tag; free text underlines wherever it could
  // have matched, which is both.
  const hits = useMemo(
    () => (ok ? highlightsFor(queryNode, SERVICE_FIELDS) : { service: [] }), [queryNode, ok])
  const tagHits = useMemo(
    () => (ok ? tagHighlightsFor(queryNode, SERVICE_FIELDS) : {}), [queryNode, ok])

  // The hint slot earns its keep either way: the sort rule when the whole list
  // is showing, the count when it is not.
  const hint = term
    ? `${shown.length} of ${services.length} services`
    : 'Sorted by severity - critical first'

  const columns = [
    { key: 'name', label: 'Service', align: 'left', mono: true, sortable: false, render: s => <ServiceName s={s} hits={hits} tagHits={tagHits} /> },
    { key: 'rpm', label: 'RPM', render: s => formatRpm(s.rpm) },
    { key: 'latencyP90', label: 'p90 Latency', render: s => `${s.latencyP90} ms` },
    { key: 'latencyAvg', label: 'Avg Latency', render: s => `${s.latencyAvg} ms` },
    { key: 'errorRatePct', label: 'Error %', render: s => <CellBar fill={s.errorRatePct * 12}>{s.errorRatePct}%</CellBar> },
  ]

  return (
    <div className="panel">
      <div className="panel-head is-stacked">
        {/* Title and hint share the top row so the search below them can span
            the panel's full width rather than stopping short of the hint. */}
        <div className="panel-head-row">
          <span>All services</span>
          <span className="hint">{hint}</span>
        </div>
        <TableSearch onApply={setSearch} />
      </div>
      {/* The shared table (components/shared/SortableTable), as on the service,
          Infrastructure and Browser pages. Rows arrive worst first and keep
          that order until a figure's header is clicked; nothing in a row
          marks how bad it is. */}
      <SortableTable
        columns={columns}
        rows={shown}
        rowKey={s => s.id}
        onRowClick={s => onServiceClick(s.id)}
        empty={`No service matches “${term}”.`}
      />
    </div>
  )
}

const HEALTH_BLOCKS = 36

function HealthTab({ services, win, setTimeRange }) {
  // Each block is the status that slice of the window averaged out at, read off
  // the same profile as every number on the page — so the red blocks sit where
  // the incident actually was, and narrowing the range spreads it out rather
  // than redrawing a different random history.
  const history = useMemo(
    () => Object.fromEntries(services.map(s => [
      s.id,
      healthHistoryForWindow(win, s.id, HEALTH_BLOCKS).map(status => ({ status, title: `Status: ${status}` })),
    ])),
    [services, win],
  )

  // Drag across the strip to make that span the page's range, committing through
  // the same `zoomRange` with the same floor as the charts, so a drag here and a
  // drag on a chart land on the same window. Block i is an exact instant range,
  // spanSec/36 seconds from win.start + i * spanSec/36. One drag for every row:
  // rows are columns of the same instants (useStripFocus).
  const spanAt = useCallback(i => {
    const blockSec = win.spanSec / HEALTH_BLOCKS
    return { from: (win.start + i * blockSec) * 1000, to: (win.start + (i + 1) * blockSec) * 1000 }
  }, [win])
  const onFocus = useCallback(({ from, to }) => {
    const next = zoomRange(from, Math.min(to, win.end * 1000), {
      // Snap to the bucket when buckets are finer than a minute, or a short
      // drag would hand back more span than was actually selected.
      snapMs: Math.min(win.step * 1000, 60000),
      minSpanMs: MIN_FOCUS_MS,
      // "Today" runs past now; a drag over the empty tail of it selects
      // nothing rather than a window into the future.
      notAfterMs: win.nowSec * 1000,
    })
    if (next) setTimeRange?.(next)
  }, [win, setTimeRange])
  const focus = useStripFocus({ count: HEALTH_BLOCKS, spanAt, onFocus })

  return (
    <div className="panel">
      <div className="panel-head">
        Health history <span className="hint">{windowHint(win)} · drag across a row to focus that span</span>
      </div>
      {services.map(s => (
        <div className="health-row" key={s.id}>
          <div className="name">
            <span className={`status-dot ${s.status}`} title={statusTitle(s)} />
            {s.name}
          </div>
          <HealthStrip blocks={history[s.id]} focus={focus} />
        </div>
      ))}
    </div>
  )
}

function GraphTab({ services }) {
  const pos = {
    'payment-service': [50, 18], 'order-service': [22, 18], 'shipment-service': [78, 18],
    'notify-service': [22, 44], 'search-service': [50, 44], 'analytics-service': [78, 44],
    'demo-nodejs-service': [50, 64], 'redis.0': [50, 88], 'mysql.cubedemo': [20, 88],
    'mongodb.cubedemo': [64, 88], 'api.twilio.com': [84, 88], 'maps.googleapis.com': [34, 100],
    'email.ap-south-1.amazonaws.com': [98, 100],
  }
  return (
    <div className="panel">
      <div className="panel-head">Service graph <span className="hint">Node color = status · red edges trace the incident path</span></div>
      <div className="graph-wrap">
        <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
          {serviceEdges.map(([a, b], i) => {
            const pa = pos[a], pb = pos[b]
            if (!pa || !pb) return null
            const crit = a === 'payment-service' || b === 'payment-service' || b === 'redis.0'
            return <line key={i} x1={`${pa[0]}%`} y1={`${pa[1]}%`} x2={`${pb[0]}%`} y2={`${pb[1]}%`} stroke={crit ? 'rgba(239,68,68,.4)' : 'var(--border-panel)'} strokeWidth="1.5" />
          })}
        </svg>
        {[...services, ...externalDependencies].map(n => {
          const p = pos[n.id]
          if (!p) return null
          const dep = !!n.type && !services.find(s => s.id === n.id)
          return (
            <div key={n.id} className={`graph-node ${dep ? 'dep' : n.status}`} style={{ left: `${p[0]}%`, top: `${p[1]}%` }}>
              {n.name}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const HOME_TABS = [
  { id: 'detail', label: 'Detail' },
  { id: 'health', label: 'Health' },
  { id: 'graph', label: 'Service Graph' },
]

export default function HomePage({ selectService, timeRange, setTimeRange }) {
  const [homeTab, setHomeTab] = useState('detail')

  // The fleet as the selected window saw it. Severity order is recomputed with
  // it: a range that does not contain the incident has nothing critical in it,
  // and the list says so rather than carrying yesterday's verdict forward.
  const win = useMemo(() => resolveWindow(timeRange), [timeRange])
  const services = useMemo(() => servicesForWindow(win), [win])

  return (
    <>
      <PageBar timeRange={timeRange} setTimeRange={setTimeRange}>
        <span>CubeAPM</span>
        <span className="sep">/</span>
        <span className="current">Home</span>
      </PageBar>
      <div className="home-scroll">
      {/* What Alerts says about the fleet (docs/alerts/DESIGN.md D13). */}
      <HomeAlerts />
      <div style={{ marginBottom: 12 }}>
        <TabBar tabs={HOME_TABS} active={homeTab} onChange={setHomeTab} ariaLabel="Service view" />
      </div>
      {homeTab === 'detail' && <DetailTable services={services} onServiceClick={selectService} />}
      {homeTab === 'health' && <HealthTab services={services} win={win} setTimeRange={setTimeRange} />}
      {homeTab === 'graph' && <GraphTab services={services} />}
      </div>
    </>
  )
}
