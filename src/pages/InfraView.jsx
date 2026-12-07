import { useState, useMemo, useCallback, createContext, useContext, lazy, Suspense } from 'react'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts'
import {
  INFRA_SOURCE_INDEX, infraHostsForWindow, HOST_PROCESSES,
  k8sAllocationForWindow, k8sContainersSeriesForWindow, k8sClusterSummary, k8sNamespaceSummary, k8sDeploymentSummary, k8sNamespaceDetailForWindow,
  k8sNodesForWindow, k8sPodsForWindow, K8S_NAMESPACES,
  mysqlSummary, mysqlSeriesForWindow, redisSummary, redisSeriesForWindow, BASE_TIME,
} from '@/data/observability'
import { resolveWindow } from '@/data/timeWindow'
import PageBar from '@/components/layout/PageBar'
import TableQuerySearch from '@/components/TableQuerySearch'
import SearchCount from '@/components/shared/SearchCount'
import CardMenu, { CardActionContext } from '@/components/CardMenu'
import ChartActions from '@/components/charts/ChartActions'
import { alertPayloadForHostCpu } from '@/utils/alerts/editorPayloads'
import SearchGlyph from '@/components/shared/SearchGlyph'
import FilterSelect from '@/components/shared/FilterSelect'
import { useScrollReveal, revealClass } from '@/hooks/useScrollReveal'
import { parsePodQuery, matchesPod, highlightsFor, tagHighlightsFor, tagTerms, POD_FIELDS, POD_NODE_FIELDS, HOST_FIELDS } from '@/utils/tableQuery'
import { highlightTerms } from '@/utils/highlight'
import { withX } from '@/components/charts/timeAxis'
import { TimeChart, SvcTooltip } from '@/components/charts/TimeChart'
import CardChart from '@/components/charts/CardChart'
import { TOOLTIP_ROWS } from '@/components/charts/seriesBudget'
import LegendLineChart from '@/components/charts/LegendLineChart'
import { GRID_PROPS, NO_ANIM, LINE_PROPS, LIMIT_DASH, valueAxisProps, maxOf, fmtBytes, fmtCount, fmtCompact, fmtPct1, fmtPct2, fmtPctTick } from '@/components/charts/chartDefaults'
import { infraColor, RESOURCE_COLORS } from '@/utils/chartPalette'
import { SortableTable, CellBar } from '@/components/shared/SortableTable'
import QueryBuilder, { chipsToString, FIELD_CATALOG } from '@/components/QueryBuilder'
import PipeToolbar from '@/components/PipeToolbar'
import QueryHistoryDrawer from '@/components/explorer/QueryHistoryDrawer'
import { composeQuery, serializePipes, withImpliedCount, parsePipes } from '@/utils/pipes'
import { tryParseConditions, splitQuery } from '@/utils/rawQuery'
// The process column borrows a legend's scrolling rule (.drill2-legend.is-scroll)
// from LegendLineChart's stylesheet, so it is named here rather than left to
// arrive with that component.
import ScoreFigure from '@/components/shared/ScoreFigure'
import '@/components/charts/legend-line-chart.css'

// The window every chart on this page draws, the setter a drag commits to, and
// the syncId that lines the charts of one view up on the same instant.
//
// Infrastructure nests deeply - source → node → pod, and each level carries its
// own charts - so threading three props the whole way down would touch every
// component on the page to tell them all the same thing. The page publishes
// them once instead, and a chart asks for them where it is drawn.
const InfraTime = createContext({ win: null, setTimeRange: () => {}, syncId: undefined })

// PostgreSQL's Query Insights is a page of its own (docs/query-insights/), and
// loads apart from the main bundle as Alerts and Dashboards do.
const PostgresView = lazy(() => import('@/pages/PostgresView'))

/* ============ Tables ============ */

// Every list on this page is one table, SortableTable
// (components/shared/SortableTable), built the way the service page's are: a
// plain <table> whose headers sort, names and identifiers in mono on the left,
// figures right-aligned in the body face, a percentage as its figure over a
// brand bar, and nothing that colours or marks a row by how bad its values are.
// The column lists below are its `columns` (the fields are documented there);
// a table of one record, or of none, passes sortable={false}. It began on this
// page and moved there when the Browser page's tables were built from it.

// A host's or node's network figure is printed in its own unit (K or M); the
// rate behind it is what a column of them is ordered by.
const netRate = (value, unit) => value * (unit === 'K' ? 1e3 : unit === 'M' ? 1e6 : 1)
const withNetRates = r => ({ ...r, netInRate: netRate(r.netIn, r.unit), netOutRate: netRate(r.netOut, r.unit) })

// A pod's name with its labels, each highlighted where the search matched. It
// runs inline, so a cell that clips it ends in an ellipsis rather than a cut.
function PodName({ pod, hits, tagHits }) {
  return (
    <span className="infra-name-cell">
      <span>{highlightTerms(pod.name, hits.pod, 'svc-hit')}</span>
      {Object.entries(pod.labels ?? {}).map(([k, v]) => (
        <span key={k} className="svc-tag" title={`${k}: ${v} — search as pod.${k}:${v}`}>
          <span className="svc-tag-k">{k}</span>
          <span className="svc-tag-v">{highlightTerms(v, tagTerms(tagHits, 'pod', k), 'svc-hit')}</span>
        </span>
      ))}
    </span>
  )
}

const HOST_COLUMNS = [
  { key: 'host', label: 'Host', align: 'left', mono: true },
  { key: 'service', label: 'Service', align: 'left', mono: true, render: h => <span title={h.service ? undefined : 'No APM service reports from this host'}>{h.service ?? '—'}</span> },
  { key: 'cpu', label: 'CPU %', render: h => <CellBar fill={h.cpu}>{h.cpu.toFixed(2)}</CellBar> },
  { key: 'mem', label: 'Mem %', render: h => <CellBar fill={h.mem}>{h.mem.toFixed(2)}</CellBar> },
  { key: 'disk', label: 'Disk %', render: h => <CellBar fill={h.disk}>{h.disk.toFixed(1)}</CellBar> },
  { key: 'netIn', label: 'Net In', sortKey: 'netInRate', render: h => `${h.netIn.toFixed(2)}${h.unit}` },
  { key: 'netOut', label: 'Net Out', sortKey: 'netOutRate', render: h => `${h.netOut.toFixed(2)}${h.unit}` },
]

const NODE_COLUMNS = [
  { key: 'name', label: 'Node', align: 'left', mono: true },
  { key: 'cpu', label: 'CPU Used %', render: n => <CellBar fill={n.cpu}>{n.cpu.toFixed(2)}</CellBar> },
  { key: 'mem', label: 'Memory Used %', render: n => <CellBar fill={n.mem}>{n.mem.toFixed(2)}</CellBar> },
  { key: 'disk', label: 'Disk Used %', render: n => <CellBar fill={n.disk}>{n.disk.toFixed(2)}</CellBar> },
  { key: 'netIn', label: 'Network In', sortKey: 'netInRate', render: n => `${n.netIn.toFixed(2)}${n.unit}` },
  { key: 'netOut', label: 'Network Out', sortKey: 'netOutRate', render: n => `${n.netOut.toFixed(2)}${n.unit}` },
  { key: 'pods', label: 'Pods' },
]

// The columns a table's ⋮ menu offers an alert and an exploration on: the
// measured ones, not the name columns a row is identified by.
const metricLabels = columns => columns.filter(c => c.align !== 'left').map(c => c.label)

const NAMESPACE_COLUMNS = [
  { key: 'namespace', label: 'Namespace', align: 'left', mono: true },
  { key: 'cpuUsed', label: 'CPU Used' },
  { key: 'cpuRequest', label: 'CPU Request' },
  { key: 'cpuLimit', label: 'CPU Limit', render: n => n.cpuLimit ?? '-' },
  { key: 'memUsed', label: 'Memory Used', render: n => fmtBytes(n.memUsed) },
  { key: 'memRequest', label: 'Memory Request', render: n => fmtBytes(n.memRequest) },
  { key: 'memLimit', label: 'Memory Limit', render: n => fmtBytes(n.memLimit) },
  { key: 'containers', label: 'Containers' },
]

const NAMESPACE_POD_COLUMNS = [
  { key: 'name', label: 'Pod', align: 'left', mono: true },
  { key: 'node', label: 'Node', align: 'left', mono: true },
  { key: 'cpuUsed', label: 'CPU Used' },
  { key: 'memUsed', label: 'Memory Used', render: p => fmtBytes(p.memUsed) },
  { key: 'memLimit', label: 'Memory Limit', render: p => (p.memLimit ? fmtBytes(p.memLimit) : '-') },
]

const EVENT_COLUMNS = ['Time', 'Type', 'Namespace', 'Name', 'Kind', 'Note'].map(label => ({ key: label, label, align: 'left' }))

const DEPLOYMENT_COLUMNS = [
  { key: 'namespace', label: 'Namespace', align: 'left', mono: true },
  { key: 'deployments', label: 'Deployments' },
  { key: 'podsDesired', label: 'Pods Desired' },
  { key: 'podsAvailable', label: 'Pods Available' },
]

const CONTAINER_COLUMNS = [
  { key: 'containerName', label: 'Container', align: 'left', mono: true },
  { key: 'cpuUsed', label: 'CPU Used' },
  { key: 'cpuRequest', label: 'CPU Request' },
  { key: 'cpuLimit', label: 'CPU Limit' },
  { key: 'memUsed', label: 'Memory Used', render: p => fmtBytes(p.memUsed) },
  { key: 'memRequest', label: 'Memory Request', render: p => fmtBytes(p.memRequest) },
  { key: 'memLimit', label: 'Memory Limit', render: p => fmtBytes(p.memLimit) },
]

// A node's pods. The name cell highlights search hits, so the page fills in
// its renderer where the table is drawn.
const NODE_POD_COLUMNS = [
  { key: 'name', label: 'Pod', align: 'left', mono: true, clip: 300, title: p => p.name },
  { key: 'cpuUsed', label: 'CPU Used (cores)' },
  { key: 'memUsed', label: 'Memory Used (bytes)', render: p => fmtBytes(p.memUsed) },
  // No memory limit, nothing remaining: a dash, and last whichever
  // way the column sorts.
  { key: 'memRemaining', label: 'Memory Remaining (bytes)', render: p => (p.memRemaining == null ? '-' : fmtBytes(p.memRemaining)) },
  { key: 'disk', label: 'Disk Used (%)', render: p => <CellBar fill={p.disk}>{p.disk.toFixed(2)}</CellBar> },
  { key: 'netIn', label: 'Network In (bytes/s)', render: p => p.netIn.toFixed(2) },
  { key: 'netOut', label: 'Network Out (bytes/s)', render: p => p.netOut.toFixed(2) },
  // Every pod here runs the one container its page lists.
  { key: 'containers', label: 'Containers', sortable: false, render: () => 1 },
]

const MYSQL_COLUMNS = [
  { key: 'host', label: 'Host', align: 'left', mono: true, clip: 220, title: s => s.host },
  { key: 'connections', label: 'Connections' },
  { key: 'opsPerMin', label: 'Operations / min' },
  { key: 'connErrPerMin', label: 'Connection Errors / min' },
  { key: 'slowQueriesPerMin', label: 'Slow Queries / min' },
  { key: 'replicationLag', label: 'Replication Lag', render: s => s.replicationLag ?? '-' },
  { key: 'dbSizeBytes', label: 'Database Size', render: s => fmtBytes(s.dbSizeBytes) },
]

const REDIS_COLUMNS = [
  { key: 'host', label: 'Host', align: 'left', mono: true },
  { key: 'connections', label: 'Connections' },
  { key: 'connPerMin', label: 'Connections / min' },
  { key: 'cmdPerMin', label: 'Commands / min' },
  { key: 'memUsedBytes', label: 'Memory Used', render: s => fmtBytes(s.memUsedBytes) },
  { key: 'cacheHitPct', label: 'Cache Hit %', render: s => <CellBar fill={s.cacheHitPct}>{s.cacheHitPct}%</CellBar> },
]

// A header-only table: the columns a source would list, over the reason it
// lists nothing.
const emptyColumns = labels => labels.map((label, i) => ({ key: label, label, align: i === 0 ? 'left' : undefined }))

/* ============ Charts ============ */

// Every chart on this page is one of the APM service page's, so the two read as
// one product rather than two that drift apart:
//
//   - A fleet — every host, every node — is three of the Runtime tab's cards
//     in a row, a line per host on each and no legend (FleetCards).
//   - Anything else is the Runtime tab's card (CardChart): a title with its
//     Expand and ⋮ menu and the window's reading beside it, the plot, and a
//     legend under any chart that draws more than one series.
//   - A host's CPU and memory sit in the Latency Drilldown's frame, the chart
//     beside the processes that use it (ProcessChartPanel).
//
// Series colours are identity, never severity (rule 2): infraColor for a fleet,
// RESOURCE_COLORS for a reading and its ceilings, the brand blue for a lone
// series. This page shows severity in its tables' dots and bars, and a red
// memory line beside them would read as a memory alarm.
//
// Every chart can be expanded and compared with an earlier window
// (docs/decisions/chart-compare-expand.md). A card draws its earlier copy by
// the derivation that gave it the page's window, run on the earlier window's
// rows: the same host, node or pod re-read there by name, as the page resolves
// its own selection, with the card's colours, order and Filter kept.

/** A CardChart on this page's window, with its drag and crosshair. */
function InfraCard(props) {
  const { win, setTimeRange, syncId } = useContext(InfraTime)
  return <CardChart win={win} onFocus={setTimeRange} syncId={syncId} {...props} />
}

// One build of a window's rows, however many cards ask for it. While a
// Compare is open every card of the view asks for the earlier window's rows on
// each render, and a host fleet is 64 hosts of six series wanted by three
// cards. Keyed on the window OBJECT, which the page memoises per range and
// shiftWindow per range and shift, so each window is built once and dropped
// with it. The page reads its own rows through the same caches, so a card and
// its Compare cannot be fed by two derivations.
function perWindow(build) {
  const built = new WeakMap()
  return win => {
    if (!built.has(win)) built.set(win, build(win))
    return built.get(win)
  }
}
const hostsAt = perWindow(infraHostsForWindow)
const nodesAt = perWindow(k8sNodesForWindow)
const podsAt = perWindow(k8sPodsForWindow)
const allocAt = perWindow(k8sAllocationForWindow)
const containersAt = perWindow(k8sContainersSeriesForWindow)
const mysqlAt = perWindow(mysqlSeriesForWindow)
const redisAt = perWindow(redisSeriesForWindow)

// The row a window holds under a name. A host, a node or a pod is selected by
// NAME (see InfraView), so another window's copy of it is found the same way.
const named = (rowsAt, key, name) => w => rowsAt(w).find(r => r[key] === name) ?? null

/**
 * A card drawn from one row (the host, node or pod a page is on), as its
 * props: what `of` makes of the page's row, and the card's `forWindow`, what
 * `of` makes of the row `rowIn(w)` finds in another window. One function for
 * both, so the earlier chart of a Compare cannot drift from the card above it.
 *
 * A row the other window does not hold draws nothing rather than the page's:
 * `none` is the card's empty chart (CardChart reads null as no series).
 */
const rowCard = (row, rowIn, none = null) => of => ({
  ...of(row),
  forWindow: w => {
    const r = rowIn(w)
    return r ? of(r) : none
  },
})

/** A card drawn from the window alone (a view's own series), as rowCard is from a row. */
const windowCard = win => of => ({ ...of(win), forWindow: of })

// One reading, labelled with what it was read from: a single-series card has no
// legend, so its tooltip row names the host, node or pod instead, as the
// Runtime tab's names the host.
const one = (label, rows) => [{ key: 'value', label, color: RESOURCE_COLORS.used, rows }]

// Traffic both ways, stacked into what crossed the interface. A host, a node
// and a pod draw it alike.
const netSeries = e => [
  { key: 'transmit', label: 'transmit', color: RESOURCE_COLORS.alt, rows: e.netOutSeries },
  { key: 'receive', label: 'receive', color: RESOURCE_COLORS.used, rows: e.netInSeries },
]

const fmtCores2 = v => (v == null || Number.isNaN(v) ? '' : `${v.toFixed(2)} cores`)
const fmtCores3 = v => (v == null || Number.isNaN(v) ? '' : `${v.toFixed(3)} cores`)
// A cores tick with the figures to tell ticks apart: a system pod's axis steps
// by 0.00005, which four decimals print as 0.0001 twice.
const fmtCoresTick = v => (v == null || Number.isNaN(v) ? '' : v === 0 ? '0' : String(+v.toPrecision(3)))

/**
 * The newest value a series actually holds.
 *
 * Not simply the last element: a window that runs past now - "Today" does,
 * every day - ends in buckets whose value is null because they have not
 * happened. Reading those as the current figure would print a flat zero beside
 * a chart that stops halfway across.
 */
function lastReading(series) {
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i]?.value != null) return series[i].value
  }
  return null
}

const FLEET_METRICS = [
  { title: 'CPU Used %', dataKey: 'cpu', seriesKey: 'cpuSeries' },
  { title: 'Memory Used %', dataKey: 'mem', seriesKey: 'memSeries' },
  { title: 'Disk Used %', dataKey: 'disk', seriesKey: 'diskSeries' },
]

/**
 * A fleet's CPU, memory and disk (every host, or every node) as three cards in
 * a row, a line per host on each, with no legend: the tooltip names the lines.
 *
 * A host keeps its colour on all three cards (it is keyed on the host's place
 * in the data's own order). Each card lists its hosts busiest first by the
 * window's mean, the order the tables sort by, and keeps a series budget of
 * its own, as the legend charts did: it draws the busiest its width can make
 * legible and offers the rest under the plot ("Show 20 more · Show all"). Its
 * tooltip lists the busiest TOOLTIP_ROWS of what is drawn, keeps the one under
 * the pointer, and counts the rest.
 *
 * `rowsAt(w)` is where `rows` came from, for a card's Compare. The earlier copy
 * lists the hosts in the page's order rather than re-ranking them by its own
 * means: re-ranked, the hosts at the edge of the budget trade places (an hour
 * back on CPU, a day back on disk), and the two charts would draw different
 * hosts under one title.
 */
function FleetCards({ rows, rowsAt, nameKey, noun }) {
  const cards = useMemo(() => FLEET_METRICS.map(m => {
    const order = busiestFirst(rows, nameKey, m.dataKey)
    return {
      ...m,
      series: fleetLines(rows, nameKey, m.seriesKey, order),
      forWindow: w => ({ series: fleetLines(rowsAt(w), nameKey, m.seriesKey, order) }),
    }
  }), [rows, rowsAt, nameKey])
  return (
    <div className="infra-card-grid is-fleet">
      {cards.map(c => (
        <InfraCard
          key={c.dataKey}
          title={c.title}
          span="third"
          legend={false}
          tooltipLimit={TOOLTIP_ROWS}
          budgetNoun={noun}
          fmt={fmtPctTick}
          tipFmt={fmtPct2}
          series={c.series}
          forWindow={c.forWindow}
        />
      ))}
    </div>
  )
}

// A fleet's names, busiest first by the window's mean of `dataKey`. Ties keep
// the data's own order.
const busiestFirst = (rows, nameKey, dataKey) => rows
  .map((r, i) => i)
  .sort((a, b) => rows[b][dataKey] - rows[a][dataKey])
  .map(i => rows[i][nameKey])

// A fleet card's lines over `rows`, in `order`. A host's colour is keyed on its
// place in the data, which every window lists in one order, so a host keeps
// its colour on all three cards and in both charts of a Compare.
function fleetLines(rows, nameKey, seriesKey, order) {
  const at = new Map(rows.map((r, i) => [r[nameKey], i]))
  return order.filter(name => at.has(name)).map(name => {
    const i = at.get(name)
    return { key: name, label: name, color: infraColor(i), rows: rows[i][seriesKey] }
  })
}

/**
 * A host's CPU or memory over the window, beside the processes that use the
 * most of it: the service page's Latency Drilldown frame — a panel head that
 * names the chart and carries its Expand and ⋮ menu, the chart, and a
 * searchable column beside it.
 *
 * The column is a ranking rather than a legend. The agent reports a process's
 * share as one figure, not as a series, so there is no line for a row to name:
 * the rows carry no swatch, and pressing one isolates nothing. The host's own
 * reading is the one line, in the brand blue the service page draws every
 * single-series chart in.
 *
 * `tabs` are production's other views of the CPU card. Only the first has data
 * in this prototype; the rest are stubbed the way the sidebar stubs a page that
 * is not built yet — dimmed, inert, and saying so on hover.
 *
 * `forWindow(w)` is `{ series }` over another window, as a CardChart's is:
 * what the panel's Compare draws. Its Expand and Compare draw the chart with
 * its column, the panel under the tab that is showing, which is always the
 * first. The tabs stay on the page: in the modal there is nothing to switch to.
 */
function ProcessChartPanel({ title, series, forWindow, metric, tabs }) {
  const { win, setTimeRange, syncId } = useContext(InfraTime)
  // The panel over any window: its own series for the page's window, the
  // caller's derivation for any other, each worked out once per build.
  const view = useMemo(() => {
    const other = new WeakMap()
    const at = w => {
      if (w === win) return series
      if (!other.has(w)) other.set(w, forWindow?.(w)?.series ?? [])
      return other.get(w)
    }
    return {
      win,
      comparable: typeof forWindow === 'function',
      render: w => <ProcessChart series={at(w)} metric={metric} win={w} onFocus={setTimeRange} syncId={syncId} />,
    }
  }, [win, series, forWindow, metric, setTimeRange, syncId])
  return (
    <div className="panel">
      <div className="panel-head is-divided">
        <div className="panel-head-left">
          {tabs ? (
            <div className="seg-toggle" role="tablist" aria-label={`${title} views`}>
              {tabs.map((t, i) => (i === 0
                ? <div key={t} role="tab" aria-selected="true" className="seg active">{t}</div>
                : <div key={t} role="tab" aria-selected="false" aria-disabled="true" className="seg is-stub" title={`${t} - not part of this prototype yet`}>{t}</div>
              ))}
            </div>
          ) : title}
        </div>
        <ChartActions title={title} view={view} />
      </div>
      <ProcessChart series={series} metric={metric} win={win} onFocus={setTimeRange} syncId={syncId} />
    </div>
  )
}

/**
 * Everything under the panel's head: the chart, and the processes beside it.
 * The panel draws it over the page's window, and its Expand and Compare draw
 * it again in the modal, over whichever window they show. Each copy keeps its
 * own search.
 */
function ProcessChart({ series, metric, win, onFocus, syncId }) {
  const [search, setSearch] = useState('')
  const data = useMemo(() => withX(series, win), [series, win])
  const ranked = useMemo(() => [...HOST_PROCESSES].sort((a, b) => b[metric] - a[metric]), [metric])
  const q = search.trim().toLowerCase()
  const shown = q ? ranked.filter(p => p.name.toLowerCase().includes(q)) : ranked
  return (
    <div className="drill2">
      <div className="drill2-chart">
        <TimeChart win={win} onFocus={onFocus} height={260}>
          {(axis, focus) => (
            <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} syncId={syncId} syncMethod="value" {...focus.chartProps}>
              <CartesianGrid {...GRID_PROPS} />
              <XAxis {...axis.props} />
              <YAxis {...valueAxisProps({ format: fmtPct1, maxValue: maxOf(data, 'value') })} />
              <Tooltip content={p => <SvcTooltip {...p} color={RESOURCE_COLORS.used} unit="" formatVal={fmtPct1} nowMs={win.end * 1000} suppressed={!focus.hovered} />} {...NO_ANIM} />
              <Line {...LINE_PROPS} dataKey="value" stroke={RESOURCE_COLORS.used} strokeWidth={1.6} dot={false} activeDot={{ r: 3, strokeWidth: 0 }} />
              {focus.overlay}
            </LineChart>
          )}
        </TimeChart>
      </div>
      <div className="drill2-legend is-scroll">
        <div className="drill2-legend-hdr">Top processes</div>
        <div className="drill2-search">
          <SearchGlyph />
          <input
            type="search"
            aria-label="Search processes"
            placeholder="Search processes…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        {shown.map(p => (
          <div key={p.name} className="drill2-item is-static">
            <span className="drill2-row">
              <span className="drill2-label">{p.name}</span>
              <span className="drill2-val">{p[metric].toFixed(2)}<span className="drill2-unit">%</span></span>
            </span>
          </div>
        ))}
        {shown.length === 0 && (
          <div className="drill2-empty">No processes match "{search.trim()}"</div>
        )}
      </div>
    </div>
  )
}

// A host's page. The strip above its charts is the service page's Endpoint
// strip, sliding away and back with `reveal`, and holds the page's one choice:
// which host (the breadcrumb only names it).
function HostDetail({ host, hosts, onSelectHost, reveal }) {
  const card = rowCard(host, named(hostsAt, 'host', host.host))
  return (
    <div className="infra-host-detail">
      <div className={`endpoint-strip is-sticky${revealClass(reveal)}`}>
        <FilterSelect
          className="is-endpoint"
          label="Host"
          value={host.host}
          options={hosts.map(h => h.host)}
          onSelect={onSelectHost}
        />
      </div>
      <ProcessChartPanel title="CPU Used %" {...card(h => ({ series: h.cpuSeries }))} metric="cpu" tabs={['CPU Used %', 'CPU State %', 'Load Average']} />
      <ProcessChartPanel title="Memory Used %" {...card(h => ({ series: h.memSeries }))} metric="mem" />

      <div className="infra-card-grid">
        <InfraCard title="Disk Used %" span="third" fmt={fmtPct1} {...card(h => ({ value: fmtPct1(h.disk), series: one(h.host, h.diskSeries) }))} />
        <InfraCard title="Network Traffic (bytes/s)" span="third" area fmt={fmtBytes} {...card(h => ({ series: netSeries(h) }))} />
        <InfraCard title="Disk I/O Utilization %" span="third" fmt={fmtPct1} {...card(h => ({ value: fmtPct1(lastReading(h.diskIoSeries) ?? 0), series: one(h.host, h.diskIoSeries) }))} />
      </div>
    </div>
  )
}

/**
 * The hosts table under the fleet charts, with the multi-column table search
 * the pod tables use (TableQuerySearch over HOST_FIELDS): a bare word matches
 * the host or its service, `host:` and `service:` narrow to one. A query that
 * does not parse yet filters nothing, so the list does not empty itself while
 * an operator is half typed.
 */
function HostTable({ hosts, onSelect }) {
  const [query, setQuery] = useState('')
  const { node, ok } = parsePodQuery(query, HOST_FIELDS)
  const shown = useMemo(() => (ok ? hosts.filter(h => matchesPod(node, h, HOST_FIELDS)) : hosts), [hosts, node, ok])
  const hits = useMemo(() => (ok ? highlightsFor(node, HOST_FIELDS) : { host: [], service: [] }), [node, ok])
  const columns = useMemo(() => HOST_COLUMNS.map(c => (
    c.key === 'host' ? { ...c, render: h => highlightTerms(h.host, hits.host, 'svc-hit') }
      : c.key === 'service' ? { ...c, render: h => (h.service ? highlightTerms(h.service, hits.service, 'svc-hit') : c.render(h)) }
        : c
  )), [hits])
  return (
    <div className="panel">
      <div className="panel-head is-stacked">
        <div className="panel-head-row">
          <div className="panel-head-left">Summary</div>
          <CardMenu kind="table" title="Summary" columns={metricLabels(HOST_COLUMNS)} />
        </div>
        <TableQuerySearch onApply={setQuery} fields={HOST_FIELDS} status={<SearchCount active={!!query.trim()} shown={shown.length} total={hosts.length} noun="hosts" />} />
      </div>
      <SortableTable
        columns={columns}
        rows={shown.map(withNetRates)}
        rowKey={h => h.host}
        defaultSort="cpu"
        onRowClick={h => onSelect(h.host)}
        empty={`No data matches “${query.trim()}”.`}
      />
    </div>
  )
}

/* ============ Kubernetes: Events ============ */

// Kubernetes events are log records, so the panel queries them with the Logs
// bar itself: the chip builder, history, Run, the pipe pills and the generated
// query, plus a hand-off that opens the same query on the Logs page. It opens
// on everything but routine events, as production does. The builder has no
// NOT, so production's `NOT object.type:="Normal"` is the `!=` chip here.
const EVENTS_DEFAULT_CHIPS = [{ field: 'object.type', op: 'neq', value: 'Normal' }]
const EVENT_AGG_FIELDS = FIELD_CATALOG.map(f => f.field)
const EVENT_NUMERIC_FIELDS = new Set(FIELD_CATALOG.filter(f => f.type === 'keyword').map(f => f.field))
const DAY_SEC = 86400

function K8sEvents({ onOpenLink }) {
  const { win } = useContext(InfraTime)
  const [chips, setChips] = useState(EVENTS_DEFAULT_CHIPS)
  const [pipes, setPipes] = useState([])
  // What the table reflects. Seeded with the default so the panel auto-runs.
  const [applied, setApplied] = useState({ chips: EVENTS_DEFAULT_CHIPS, pipes: [] })
  const [blocked, setBlocked] = useState(null)
  const [recents, setRecents] = useState([])
  const [history, setHistory] = useState([])
  const [historyOpen, setHistoryOpen] = useState(false)

  const query = composeQuery(chipsToString(chips), withImpliedCount(pipes))
  const dirty = chipsToString(chips) !== chipsToString(applied.chips)
    || serializePipes(withImpliedCount(pipes)) !== serializePipes(withImpliedCount(applied.pipes))
  const plotting = applied.pipes.some(p => p.kind === 'stats')
  const days = Math.round(win.spanSec / DAY_SEC)

  const run = useCallback(() => {
    setApplied({ chips, pipes })
    if (chips.length) {
      const key = chipsToString(chips)
      setRecents(prev => [chips, ...prev.filter(r => chipsToString(r) !== key)].slice(0, 5))
    }
    if (query) {
      setHistory(prev => [
        { id: `${Date.now()}`, query, time: new Date(BASE_TIME), results: 0 },
        ...prev.filter(h => h.query !== query),
      ].slice(0, 20))
    }
  }, [chips, pipes, query])

  // A history entry is a whole query: its conditions back as chips, its pipe
  // section back on the pills, and it runs.
  const applyHistory = useCallback((q) => {
    const { conditions, pipes: stages } = splitQuery(q)
    const parsed = tryParseConditions(conditions)
    if (!parsed.ok) return
    const pipeRes = parsePipes(stages)
    const nextPipes = pipeRes.ok ? pipeRes.pipes : []
    setChips(parsed.chips)
    setPipes(nextPipes)
    setApplied({ chips: parsed.chips, pipes: nextPipes })
    setHistoryOpen(false)
  }, [])

  return (
    <div className="k8s-events">
      <div className="k8s-events-head">Events</div>
      <div className="logs-query-bar">
        <QueryBuilder
          chips={chips}
          setChips={setChips}
          recents={recents}
          onRun={run}
          onBlockedChange={setBlocked}
          onCopyQuery={query ? () => { try { navigator.clipboard.writeText(query)?.catch(() => {}) } catch (_) {} } : null}
        />
        <button className="hbtn small icon-only" title="Query history" aria-label="Query history" onClick={() => setHistoryOpen(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>
        </button>
        <button
          className={`hbtn primary run-btn${dirty && !blocked ? ' is-dirty' : ''}`}
          title={blocked || (dirty ? 'Run query — the bar has changes the results do not show yet' : 'Run query')}
          aria-label="Run query"
          disabled={!!blocked}
          onClick={run}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 01-4 4H4"/></svg>
          Run
        </button>
        <button
          className="hbtn"
          title="Open this query on the Logs page"
          onClick={() => onOpenLink?.({ view: 'logs', chips, pipes })}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>
          Search in Logs
        </button>
      </div>
      <div className="k8s-events-pipes">
        <PipeToolbar
          pipes={pipes}
          setPipes={setPipes}
          fieldCatalog={FIELD_CATALOG}
          aggAllFields={EVENT_AGG_FIELDS}
          aggNumericFields={EVENT_NUMERIC_FIELDS}
        />
      </div>
      <div className="logs-query-preview">
        <span className="qb-preview-label">Generated Query</span>
        <code className="qb-preview-code">{query || '*'}</code>
      </div>
      <div className="k8s-events-notes">
        {!plotting && <p>Need to plot? Use Group by and an Aggregation.</p>}
        {days >= 1 && <p>Reading {days} {days === 1 ? 'day' : 'days'}. If this is slow, a shorter time range or another filter is the quickest win.</p>}
      </div>
      <SortableTable columns={EVENT_COLUMNS} rows={[]} rowKey={e => e.id} sortable={false} empty="No abnormal events in the selected time range" />
      {historyOpen && (
        <QueryHistoryDrawer history={history} subject="events panel" onClose={() => setHistoryOpen(false)} onApply={applyHistory} />
      )}
    </div>
  )
}

/* ============ Kubernetes: Cluster ============ */

// CPU or memory allocation. Total, request and limit are what the cluster was
// configured for, so they are dashed (LIMIT_DASH), as the Runtime tab dashes a
// JVM's limit; `used` is the one reading. Colours are keyed on the role, as on
// the Runtime tab's heap charts — a request is what is committed to a pod.
const ALLOC_ROLES = {
  total: { label: 'total', color: RESOURCE_COLORS.alt, dash: LIMIT_DASH },
  request: { label: 'request', color: RESOURCE_COLORS.committed, dash: LIMIT_DASH },
  limit: { label: 'limit', color: RESOURCE_COLORS.limit, dash: LIMIT_DASH },
  used: { label: 'used', color: RESOURCE_COLORS.used },
}

// In draw order, which is also the legend's and the tooltip's. The two charts
// differ on purpose: the memory chart puts `used` under its ceilings and the
// CPU one does not.
const allocSeries = (alloc, order) => order.map(key => ({ key, ...ALLOC_ROLES[key], rows: alloc[key] }))
const CPU_ALLOC_ORDER = ['total', 'request', 'limit', 'used']
const MEM_ALLOC_ORDER = ['total', 'used', 'limit', 'request']

// Ready and not ready, stacked into every container the scope runs. Flat by
// definition in this cluster, and it still gets the ladder and the drag: an
// axis that changes shape depending on whether a chart happens to be
// interesting is an axis a reader cannot trust, and a flat stretch is exactly
// where someone zooms in to check.
const containerSeries = c => [
  { key: 'ready', label: 'ready', color: RESOURCE_COLORS.used, rows: c.ready },
  { key: 'notReady', label: 'not ready', color: RESOURCE_COLORS.alt, rows: c.notReady },
]

// One view, two scopes. With a namespace it is the namespace overview that a
// k8s.namespace.name link opens; without one it is the cluster. They share the
// charts and the stat grid because they answer the same question at different
// altitudes - the only real difference is that a node is not namespaced, so the
// node counts drop out when a namespace is selected.
function K8sClusterView({ namespace, setNamespace, onOpenLink }) {
  const { win } = useContext(InfraTime)
  const detail = useMemo(() => (namespace ? k8sNamespaceDetailForWindow(win, namespace) : null), [win, namespace])
  const s = detail ?? k8sClusterSummary
  const cards = [
    ...(detail ? [] : [['Nodes Total', s.nodesTotal], ['Nodes Ready', s.nodesReady]]),
    ['Pods Total', s.podsTotal], ['Pods Pending', s.podsPending], ['Pods Failed', s.podsFailed], ['Containers Ready', s.containersReady],
    ['DaemonSets Total', s.daemonSetsTotal], ['DaemonSets Unhealthy', s.daemonSetsUnhealthy],
    ['Deployments Total', s.deploymentsTotal], ['Deployments Unhealthy', s.deploymentsUnhealthy],
    ['HPAs Total', s.hpasTotal],
    ['StatefulSets Total', s.statefulSetsTotal], ['StatefulSets Unhealthy', s.statefulSetsUnhealthy],
    ['ReplicaSets Total', s.replicaSetsTotal], ['ReplicaSets Unhealthy', s.replicaSetsUnhealthy],
    ['Repl. Controllers Total', s.replControllersTotal], ['Repl. Controllers Unhealthy', s.replControllersUnhealthy],
  ]

  // Cluster-wide in either scope: a namespace narrows the stats and the table,
  // not these.
  const card = windowCard(win)

  return (
    <>
      {detail && (
        <div className="infra-drill-head">
          <button className="infra-back" onClick={() => setNamespace(null)} aria-label="Back to cluster">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
          </button>
          <div className="k8s-selector">
            <span className="k8s-selector-lbl">Namespace</span>
            <span className="k8s-selector-val">{namespace}</span>
          </div>
        </div>
      )}
      <div className="infra-card-grid">
        <InfraCard title="CPU Allocation (cores)" span="third" fmt={fmtCompact} tipFmt={fmtCores2} {...card(w => ({ series: allocSeries(allocAt(w).cpu, CPU_ALLOC_ORDER) }))} />
        <InfraCard title="Memory Allocation (bytes)" span="third" fmt={fmtBytes} {...card(w => ({ series: allocSeries(allocAt(w).mem, MEM_ALLOC_ORDER) }))} />
        <InfraCard title="Containers" span="third" area allowDecimals={false} fmt={fmtCount} {...card(w => ({ series: containerSeries(containersAt(w)) }))} />
      </div>

      <div className="k8s-stat-grid">
        {cards.map(([lbl, val]) => {
          const isUnhealthy = lbl.includes('Unhealthy') && val > 0
          const isZeroNeutral = val === 0 && !lbl.includes('Ready') && !lbl.includes('Total')
          return (
            <div key={lbl} className="k8s-stat-card">
              <div className="k8s-stat-head">
                <div className="k8s-stat-lbl">{lbl}</div>
                <CardMenu kind="metric" title={lbl} />
              </div>
              <ScoreFigure className={`k8s-stat-val${isUnhealthy ? ' unhealthy' : isZeroNeutral ? ' zero' : ''}`} value={val} />
            </div>
          )
        })}
      </div>

      {detail ? (
        <div className="panel">
          <div className="panel-head">
            <div className="panel-head-left">Pods</div>
            <CardMenu kind="table" title="Pods" columns={metricLabels(NAMESPACE_POD_COLUMNS)} />
          </div>
          <SortableTable columns={NAMESPACE_POD_COLUMNS} rows={detail.pods} rowKey={p => p.name} />
        </div>
      ) : (
        <div className="panel">
          <div className="panel-head">
            <div className="panel-head-left">Summary</div>
            <CardMenu kind="table" title="Summary" columns={metricLabels(NAMESPACE_COLUMNS)} />
          </div>
          <SortableTable columns={NAMESPACE_COLUMNS} rows={k8sNamespaceSummary} rowKey={n => n.namespace} onRowClick={n => setNamespace(n.namespace)} />
        </div>
      )}

      <K8sEvents onOpenLink={onOpenLink} />
    </>
  )
}

/* ============ Kubernetes: Deployment ============ */

function K8sDeploymentView() {
  const { win } = useContext(InfraTime)
  const card = windowCard(win)
  return (
    <>
      <div className="infra-card-grid">
        <InfraCard title="Pods Desired but not Available" span="full" allowDecimals={false} fmt={fmtCount} {...card(w => ({ series: one('not available', containersAt(w).notReady) }))} />
      </div>
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-left">Summary</div>
          <CardMenu kind="table" title="Summary" columns={metricLabels(DEPLOYMENT_COLUMNS)} />
        </div>
        <SortableTable columns={DEPLOYMENT_COLUMNS} rows={k8sDeploymentSummary} rowKey={n => n.namespace} />
      </div>
    </>
  )
}

/* ============ Kubernetes: Node → Pod drill-in ============ */

// `pods` are the ones this pod could be swapped for: the node's, when it was
// reached through a node, or every pod. The strip is the service page's
// Endpoint strip, sliding away and back with `reveal`, and holds the page's
// two choices: the namespace, then a pod in it (the breadcrumb only names the
// page). A pod lives in exactly one namespace, so picking another opens the
// first of those pods that lives there.
//
// A row of the Containers table picks that container, and the page below it
// turns to the container (K8sContainerDetail) until Clear Container on the
// table's head, or another pod, puts it back.
function K8sPodDetail({ pod, pods, onSelectPod, reveal }) {
  const namespaces = useMemo(() => [...new Set(pods.map(p => p.namespace))].sort(), [pods])
  const inNamespace = useMemo(
    () => pods.filter(p => p.namespace === pod.namespace).map(p => p.name),
    [pods, pod.namespace],
  )
  const pickNamespace = ns => {
    const first = ns !== pod.namespace && pods.find(p => p.namespace === ns)
    if (first) onSelectPod(first.name)
  }
  // Held with the pod it was picked on, so a pod switched in the strip opens
  // with no container picked rather than with a name it does not run.
  const [picked, setPicked] = useState({ pod: pod.name, container: null })
  const container = picked.pod === pod.name ? picked.container : null
  const pickContainer = name => setPicked({ pod: pod.name, container: name })
  const card = rowCard(pod, named(podsAt, 'name', pod.name))

  return (
    <div>
      <div className={`endpoint-strip is-sticky${revealClass(reveal)}`}>
        <FilterSelect
          className="is-endpoint"
          label="Namespace"
          value={pod.namespace}
          options={namespaces}
          onSelect={pickNamespace}
        />
        <FilterSelect
          className="is-endpoint"
          label="Pod"
          value={pod.name}
          options={inNamespace}
          onSelect={onSelectPod}
        />
      </div>

      <div className="k8s-containers-table">
        {/* Clear Container sits on the table it undoes the pick in, as the
            service page's Clear Endpoint sits on its endpoint list. */}
        <div className="k8s-containers-head">
          <span>Containers</span>
          {container && (
            <button type="button" className="split-ep-clear" onClick={() => pickContainer(null)}>Clear Container</button>
          )}
        </div>
        <SortableTable
          columns={CONTAINER_COLUMNS}
          rows={[pod]}
          rowKey={p => p.containerName}
          sortable={false}
          onRowClick={p => pickContainer(p.containerName)}
          selectedKey={container}
        />
      </div>

      {container ? <K8sContainerDetail pod={pod} container={container} /> : (
        <div className="infra-card-grid">
          <InfraCard title="CPU Used (cores)" fmt={fmtCoresTick} tipFmt={fmtCores3} {...card(p => ({ series: one(p.name, p.cpuSeries) }))} />
          <InfraCard title="Memory Used (bytes)" fmt={fmtBytes} {...card(p => ({ series: one(p.name, p.memSeries) }))} />
          <InfraCard title="Disk Used %" span="third" fmt={fmtPct1} {...card(p => ({ series: one(p.name, p.diskSeries) }))} />
          <InfraCard title="Container Restarts" span="third" allowDecimals={false} fmt={fmtCount} {...card(p => ({ series: one(p.name, p.restartsSeries) }))} />
          <InfraCard title="Network Traffic (bytes/s)" span="third" area fmt={fmtBytes} {...card(p => ({ series: netSeries(p) }))} />
        </div>
      )}
    </div>
  )
}

const PROCESS_COLUMNS = [
  { key: 'pid', label: 'Process ID', align: 'left' },
  { key: 'ppid', label: 'Parent PID', align: 'left' },
  { key: 'command', label: 'Command', align: 'left', mono: true },
  { key: 'host', label: 'Host', align: 'left', mono: true },
  { key: 'cpuUsed', label: 'CPU Used (cores)' },
  { key: 'memUsed', label: 'Memory Used (bytes)', render: p => fmtBytes(p.memUsed) },
]
const PROCESS_FIELDS = [{ name: 'command', key: 'command' }]

// The detail charts' two lines: the pod's total, then the container's own.
const CONTAINER_COLORS = [RESOURCE_COLORS.used, RESOURCE_COLORS.committed]

// A legend chart's rows from [name, legend figure, series] triples, split into
// the index-aligned lists LegendLineChart takes.
const legendRows = rows => ({
  eps: rows.map(([name, value]) => ({ name, value })),
  epSeries: rows.map(([name, , series]) => ({ name, series })),
})
// A legend chart with nothing to draw. Its forWindow is laid over the page's
// props, so an empty one has to say so rather than leave the page's rows.
const NO_LEGEND_ROWS = legendRows([])

/**
 * A pod's page with one of its containers picked, as production draws it: the
 * container's processes, then its CPU, memory and disk as full-width charts
 * with a legend beside each (the service page's RED chart, LegendLineChart),
 * then its restarts and traffic as cards.
 *
 * The agent reports no processes for a container in this prototype, so the
 * table says so, as production's did for the container it was captured on;
 * its search has nothing to narrow. A pod here runs one container, so the
 * container's readings are the pod's: CPU and memory carry the one Total line,
 * and disk the Total and the container's line, which coincide.
 */
function K8sContainerDetail({ pod, container }) {
  const { win, setTimeRange, syncId } = useContext(InfraTime)
  // Each chart's rows as a function of the pod's row, so a chart's Compare
  // reads the earlier window's copy of the pod the same way. The container
  // is the one picked, by name, in both.
  const podIn = named(podsAt, 'name', pod.name)
  const card = rowCard(pod, podIn)
  const legendCard = rowCard(pod, podIn, NO_LEGEND_ROWS)
  const charts = [
    { title: 'CPU Used (cores)', fmtFn: fmtCompact, axisFormat: fmtCoresTick, rows: p => [['Total', p.cpuUsed, p.cpuSeries]] },
    { title: 'Memory Used (bytes)', fmtFn: fmtBytes, axisFormat: fmtBytes, rows: p => [['Total', p.memUsed, p.memSeries]] },
    {
      title: 'Disk Used %', fmtFn: fmtPct2, axisFormat: fmtPctTick, yTop: 100,
      rows: p => [['Total', p.disk, p.diskSeries], [container, p.disk, p.diskSeries]],
    },
  ]
  return (
    <>
      <div className="panel">
        <div className="panel-head is-stacked">
          <div className="panel-head-row">
            <span>Processes</span>
            <CardMenu kind="list" title="Processes" />
          </div>
          <TableQuerySearch onApply={() => {}} fields={PROCESS_FIELDS} />
        </div>
        <SortableTable columns={PROCESS_COLUMNS} rows={[]} rowKey={p => p.pid} empty="No data" />
      </div>
      <div className="panel">
        {charts.map(c => (
          <LegendLineChart
            key={c.title}
            title={c.title}
            {...legendCard(p => legendRows(c.rows(p)))}
            dataKey="value"
            labelKey="name"
            fmtFn={c.fmtFn}
            axisFormat={c.axisFormat}
            yTop={c.yTop}
            colorFor={i => CONTAINER_COLORS[i]}
            noun="series"
            syncId={syncId}
            win={win}
            onFocus={setTimeRange}
          />
        ))}
      </div>
      <div className="infra-card-grid">
        <InfraCard title="Container Restarts" allowDecimals={false} fmt={fmtCount} {...card(p => ({ series: one(container, p.restartsSeries) }))} />
        <InfraCard title="Network Traffic (bytes/s)" area fmt={fmtBytes} {...card(p => ({ series: netSeries(p) }))} />
      </div>
    </>
  )
}

// A node's page. Its strip, like a pod's, holds the page's one choice: which
// node (the breadcrumb only names it).
function K8sNodeDetail({ node, nodes, pods, onSelectNode, onSelectPod, reveal }) {
  const [podQuery, setPodQuery] = useState('')

  const onNode = useMemo(() => pods.filter(p => p.node === node.name), [pods, node.name])

  // A query that does not parse filters nothing: the row list should not empty
  // itself while someone is halfway through typing an operator.
  const { node: queryNode, ok } = parsePodQuery(podQuery)
  const shown = useMemo(
    () => (ok ? onNode.filter(p => matchesPod(queryNode, p)) : onNode),
    [onNode, queryNode, ok],
  )
  const hits = useMemo(() => (ok ? highlightsFor(queryNode) : { pod: [], namespace: [] }), [queryNode, ok])
  const tagHits = useMemo(() => (ok ? tagHighlightsFor(queryNode) : {}), [queryNode, ok])
  const card = rowCard(node, named(nodesAt, 'name', node.name))

  return (
    <div>
      <div className={`endpoint-strip is-sticky${revealClass(reveal)}`}>
        <FilterSelect
          className="is-endpoint"
          label="Node"
          value={node.name}
          options={nodes.map(n => n.name)}
          onSelect={onSelectNode}
        />
      </div>
      <div className="infra-card-grid">
        <InfraCard title="CPU Used %" span="third" fmt={fmtPct1} {...card(n => ({ value: fmtPct1(n.cpu), series: one(n.name, n.cpuSeries) }))} />
        <InfraCard title="Memory Used %" span="third" fmt={fmtPct1} {...card(n => ({ value: fmtPct1(n.mem), series: one(n.name, n.memSeries) }))} />
        <InfraCard title="Disk Used %" span="third" fmt={fmtPct1} {...card(n => ({ value: fmtPct1(n.disk), series: one(n.name, n.diskSeries) }))} />
        <InfraCard title="Network Traffic (bytes/s)" span="full" area fmt={fmtBytes} {...card(n => ({ series: netSeries(n) }))} />
      </div>

      <div className="panel">
        <div className="panel-head is-stacked">
          <div className="panel-head-row">
            <span>Pods</span>
          </div>
          <TableQuerySearch onApply={setPodQuery} fields={POD_FIELDS} status={<SearchCount active={!!podQuery.trim()} shown={shown.length} total={onNode.length} noun="pods" />} />
        </div>
        <SortableTable
          columns={NODE_POD_COLUMNS.map(c => (c.key === 'name' ? { ...c, render: p => <PodName pod={p} hits={hits} tagHits={tagHits} /> } : c))}
          rows={shown.map(p => ({ ...p, memRemaining: p.memRequest ? p.memRequest - p.memUsed : null }))}
          rowKey={p => p.name}
          onRowClick={p => onSelectPod(p.name)}
          empty={`No data matches “${podQuery.trim()}”.`}
        />
      </div>
    </div>
  )
}

function K8sNodeView({ nodes, pods, selectedNode, setSelectedNode, selectedPod, setSelectedPod, reveal }) {
  if (selectedPod) {
    const onNode = selectedNode ? pods.filter(p => p.node === selectedNode.name) : pods
    return <K8sPodDetail pod={selectedPod} pods={onNode} onSelectPod={setSelectedPod} reveal={reveal} />
  }
  if (selectedNode) {
    return <K8sNodeDetail node={selectedNode} nodes={nodes} pods={pods} onSelectNode={setSelectedNode} onSelectPod={setSelectedPod} reveal={reveal} />
  }
  return (
    <>
      <FleetCards rows={nodes} rowsAt={nodesAt} nameKey="name" noun="nodes" />
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-left">Summary</div>
          <CardMenu kind="table" title="Summary" columns={metricLabels(NODE_COLUMNS)} />
        </div>
        <SortableTable columns={NODE_COLUMNS} rows={nodes.map(withNetRates)} rowKey={n => n.name} onRowClick={n => setSelectedNode(n.name)} />
      </div>
    </>
  )
}

// The Pod page's Filter: the kinds of workload a pod can be listed under, in
// production's order and spelling. A kind with none in the namespace still
// shows, and filters the page to nothing, as production's does.
const POD_KINDS = ['CronJob', 'Daemonset', 'Deployment', 'HPA', 'Job', 'Replicaset', 'Statefulset']

// The Pod list's scope, in two steps: a namespace's pods, then those the Filter
// keeps (a kind, then one workload of it; '' is ALL).
const inNamespaceOf = (pods, namespace) => pods.filter(p => p.namespace === namespace)
const scopedBy = (inNamespace, kind, workload) => (
  kind ? inNamespace.filter(p => p.owners?.[kind] && (!workload || p.owners[kind] === workload)) : inNamespace
)

/**
 * What the Pod list's four cards draw of the pods in scope.
 *
 * A line per pod on three of them. A pod keeps its colour while the Filter
 * narrows the page (it is keyed on the pod's place in the namespace), and the
 * tooltip names every line, so the cards carry no legend. A pod with no memory
 * limit has nothing remaining to draw, and no Memory Remaining line.
 *
 * The fourth is production's Pods chart: how many of the pods shown reported
 * in each bucket. A bucket none of them has reached yet (past now) stays empty.
 */
function podListLines(inNamespace, scoped) {
  const perPod = key => scoped.filter(p => p[key]).map(p => ({
    key: p.name, label: p.name, color: infraColor(inNamespace.indexOf(p)), rows: p[key],
  }))
  const reporting = (scoped[0]?.cpuSeries ?? []).map((pt, i) => {
    const n = scoped.filter(p => p.cpuSeries[i]?.value != null).length
    return { ...pt, value: n || null }
  })
  return { cpu: perPod('cpuSeries'), mem: perPod('memRemainingSeries'), disk: perPod('diskSeries'), pods: one('pods', reporting) }
}

function K8sPodListView({ pods, selectedPod, setSelectedPod, reveal }) {
  const [query, setQuery] = useState('')
  // The list opens on the choice of namespace, as PVC's does. An open pod
  // decides it (a link straight to one, or a namespace switched on its page),
  // so the way back from a pod lands on that pod's namespace.
  const [namespace, setNamespace] = useState(() => selectedPod?.namespace ?? null)
  if (selectedPod && selectedPod.namespace !== namespace) setNamespace(selectedPod.namespace)
  // The Filter: a kind, then, once one is picked, a workload of that kind. ''
  // is ALL. Both clear with a new namespace, which has workloads of its own.
  const [kind, setKind] = useState('')
  const [workload, setWorkload] = useState('')
  const pickNamespace = ns => { setNamespace(ns); setKind(''); setWorkload('') }

  const inNamespace = useMemo(() => inNamespaceOf(pods, namespace), [pods, namespace])
  const workloads = useMemo(
    () => (kind ? [...new Set(inNamespace.map(p => p.owners?.[kind]).filter(Boolean))].sort() : []),
    [inNamespace, kind],
  )
  // What the charts and the table both show: the namespace, narrowed by the
  // Filter.
  const scoped = useMemo(() => scopedBy(inNamespace, kind, workload), [inNamespace, kind, workload])
  const { node: queryNode, ok } = parsePodQuery(query, POD_NODE_FIELDS)
  const shown = useMemo(
    () => (ok ? scoped.filter(p => matchesPod(queryNode, p, POD_NODE_FIELDS)) : scoped),
    [scoped, queryNode, ok],
  )
  const hits = useMemo(
    () => (ok ? highlightsFor(queryNode, POD_NODE_FIELDS) : { pod: [], namespace: [], node: [] }),
    [queryNode, ok],
  )
  const tagHits = useMemo(() => (ok ? tagHighlightsFor(queryNode, POD_NODE_FIELDS) : {}), [queryNode, ok])

  const lines = useMemo(() => podListLines(inNamespace, scoped), [inNamespace, scoped])
  // Each card over another window, for its Compare: the same namespace and
  // Filter over that window's pods, by the same two steps.
  const linesFor = useMemo(() => {
    const at = perWindow(w => {
      const inNs = inNamespaceOf(podsAt(w), namespace)
      return podListLines(inNs, scopedBy(inNs, kind, workload))
    })
    const card = key => w => ({ series: at(w)[key] })
    return { cpu: card('cpu'), mem: card('mem'), disk: card('disk'), pods: card('pods') }
  }, [namespace, kind, workload])

  if (selectedPod) return <K8sPodDetail pod={selectedPod} pods={pods} onSelectPod={setSelectedPod} reveal={reveal} />
  if (!namespace) return <NamespacePicker onPick={pickNamespace} />
  return (
    <div>
      <div className={`endpoint-strip is-sticky${revealClass(reveal)}`}>
        <FilterSelect className="is-endpoint" label="Namespace" value={namespace} options={K8S_NAMESPACES} onSelect={pickNamespace} />
        <FilterSelect
          className="is-endpoint"
          label="Filter"
          value={kind}
          options={POD_KINDS}
          placeholder="Select kind"
          clearLabel="ALL"
          onSelect={k => { setKind(k); setWorkload('') }}
        />
        {kind && (
          <FilterSelect
            className="is-endpoint"
            label={kind}
            value={workload}
            options={workloads}
            placeholder="ALL"
            clearLabel="ALL"
            onSelect={setWorkload}
          />
        )}
      </div>
      <div className="infra-card-grid">
        <InfraCard title="CPU Used (cores)" legend={false} fmt={fmtCoresTick} tipFmt={fmtCompact} series={lines.cpu} forWindow={linesFor.cpu} />
        <InfraCard title="Memory Remaining (bytes)" legend={false} fmt={fmtBytes} series={lines.mem} forWindow={linesFor.mem} />
        <InfraCard title="Disk Used %" legend={false} fmt={fmtPct1} series={lines.disk} forWindow={linesFor.disk} />
        <InfraCard title="Pods" allowDecimals={false} fmt={fmtCount} series={lines.pods} forWindow={linesFor.pods} />
      </div>
      <div className="panel">
        <div className="panel-head is-stacked">
          <div className="panel-head-row">
            <div className="panel-head-left">Summary</div>
            <CardMenu kind="table" title="Summary" columns={metricLabels(NODE_POD_COLUMNS)} />
          </div>
          <TableQuerySearch onApply={setQuery} fields={POD_NODE_FIELDS} status={<SearchCount active={!!query.trim()} shown={shown.length} total={scoped.length} noun="pods" />} />
        </div>
        <SortableTable
          columns={[
            { key: 'name', label: 'Pod', align: 'left', mono: true, clip: 300, title: p => p.name, render: p => <PodName pod={p} hits={hits} tagHits={tagHits} /> },
            { key: 'cpuUsed', label: 'CPU Used (cores)' },
            { key: 'memUsed', label: 'Memory Used (bytes)', render: p => fmtBytes(p.memUsed) },
            // No memory limit, nothing remaining: a dash, and last whichever
            // way the column sorts.
            { key: 'memRemaining', label: 'Memory Remaining (bytes)', render: p => (p.memRemaining == null ? '-' : fmtBytes(p.memRemaining)) },
            { key: 'disk', label: 'Disk Used (%)', render: p => <CellBar fill={p.disk}>{p.disk.toFixed(2)}</CellBar> },
            { key: 'netIn', label: 'Network In (bytes/s)', render: p => p.netIn.toFixed(2) },
            { key: 'netOut', label: 'Network Out (bytes/s)', render: p => p.netOut.toFixed(2) },
            // Every pod here runs the one container its page lists.
            { key: 'containers', label: 'Containers', sortable: false, render: () => 1 },
          ]}
          rows={shown}
          rowKey={p => p.name}
          onRowClick={p => setSelectedPod(p.name)}
          empty={query.trim() ? `No data matches “${query.trim()}”.` : `No ${kind ? `${kind} ` : ''}pods in "${namespace}"`}
        />
      </div>
    </div>
  )
}

/* ============ Kubernetes: namespace-gated resources (PVC-style) ============ */

// A namespace-scoped Kubernetes list opens on the choice of namespace: this
// card until one is picked, then NamespaceChip over the list, naming it with
// the way back to this choice. The PVC and Pod lists both work this way.
function NamespacePicker({ onPick }) {
  const [search, setSearch] = useState('')
  const filtered = K8S_NAMESPACES.filter(n => n.toLowerCase().includes(search.toLowerCase()))

  return (
    <div className="infra-namespace-select">
      <div className="infra-namespace-select-title">Select Namespace</div>
      <div className="infra-namespace-search">
        <input placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      {filtered.map(n => (
        <label key={n} className="infra-namespace-opt" onClick={() => onPick(n)}>
          <input type="radio" readOnly checked={false} />
          {n}
        </label>
      ))}
    </div>
  )
}

function NamespaceChip({ namespace, onBack }) {
  return (
    <div className="k8s-selector-row">
      <button type="button" className="infra-back" onClick={onBack} aria-label="Choose another namespace" title="Choose another namespace">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
      </button>
      <div className="k8s-selector"><span className="k8s-selector-lbl">Namespace</span><span className="k8s-selector-val">{namespace}</span></div>
    </div>
  )
}

function K8sNamespaceGateView({ resourceLabel }) {
  const [namespace, setNamespace] = useState(null)

  if (!namespace) return <NamespacePicker onPick={setNamespace} />
  return (
    <div>
      <NamespaceChip namespace={namespace} onBack={() => setNamespace(null)} />
      <div className="infra-empty-table">
        <SortableTable columns={emptyColumns([resourceLabel, 'Used', 'Capacity'])} rows={[]} rowKey={r => r.name} sortable={false} empty={`No ${resourceLabel.toLowerCase()} resources in "${namespace}"`} />
      </div>
    </div>
  )
}

/* ============ Generic empty state (AWS / GCP sub-services, disconnected KBs resources) ============ */

/**
 * The flat line a source with no integration draws, in the same card as every
 * other chart on the page. It is still the window's own axis - "no data" over
 * the last seven days has to say seven days - but it carries no Tooltip, so it
 * is the one chart on the page that cannot be brushed, and it leaves out the
 * drag's handlers and crosshair rather than offer a gesture that cannot finish.
 * It carries no ⋮ menu either, and no Expand: there is nothing in it to alert
 * on, compare, explore or look at closer.
 */
function NoDataChart({ title }) {
  const { win } = useContext(InfraTime)
  const data = useMemo(
    () => withX(win.buckets.map(b => ({ t: b.t, label: b.label, exactTime: b.exactTime, value: 0 })), win),
    [win],
  )
  return (
    <div className="runtime-chart-card rt-third">
      <div className="clbl"><span className="clbl-text">{title}</span></div>
      <TimeChart className="chart-host" win={win}>
        {axis => (
          <LineChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis {...axis.props} />
            <YAxis {...valueAxisProps({ domain: [0, 1], maxValue: 1 })} />
            <Line {...LINE_PROPS} dataKey="value" stroke="var(--text-muted)" strokeWidth={1} dot={false} />
          </LineChart>
        )}
      </TimeChart>
    </div>
  )
}

function InfraEmptyView({ columns }) {
  return (
    <>
      <div className="infra-card-grid">
        {['Requests per Minute', 'Errors', 'Latency'].map(t => <NoDataChart key={t} title={t} />)}
      </div>
      <div className="infra-empty-table">
        <SortableTable columns={emptyColumns(columns)} rows={[]} rowKey={r => r.name} sortable={false} empty="No data" />
      </div>
    </>
  )
}

/* ============ MySQL / Redis dedicated dashboards ============ */

// The figure beside most of these cards' titles is the summary's reading, the
// one the table under them prints, not the window's: it stays put while the
// range moves. So it is the card's own prop and not part of what the card
// draws per window, and a Compare prints none beside its earlier chart rather
// than today's figure over another day's line. A figure read off the window
// (Redis's evictions) goes with it.
function MySQLView() {
  const { win } = useContext(InfraTime)
  const card = windowCard(win)
  const s = mysqlSummary
  return (
    <>
      <div className="infra-card-grid">
        <InfraCard title="Operations per Minute" value={s.opsPerMin} span="third" allowDecimals={false} fmt={fmtCount} {...card(w => ({ series: one(s.host, mysqlAt(w).opsPerMin) }))} />
        <InfraCard title="Connection Errors per Minute" value={s.connErrPerMin} span="third" allowDecimals={false} fmt={fmtCount} {...card(w => ({ series: one(s.host, mysqlAt(w).connErrors) }))} />
        <InfraCard title="Slow Queries per Minute" value={s.slowQueriesPerMin} span="third" allowDecimals={false} fmt={fmtCount} {...card(w => ({ series: one(s.host, mysqlAt(w).slowQueries) }))} />
      </div>
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-left">Summary</div>
          <CardMenu kind="table" title="Summary" columns={metricLabels(MYSQL_COLUMNS)} />
        </div>
        <SortableTable columns={MYSQL_COLUMNS} rows={[s]} rowKey={r => r.host} sortable={false} />
      </div>
    </>
  )
}

function RedisView() {
  const { win } = useContext(InfraTime)
  const card = windowCard(win)
  const s = redisSummary
  return (
    <>
      <div className="infra-card-grid">
        <InfraCard title="Memory Used (bytes)" value={fmtBytes(s.memUsedBytes)} span="third" fmt={fmtBytes} {...card(w => ({ series: one(s.host, redisAt(w).memUsed) }))} />
        <InfraCard title="Commands per Minute" value={s.cmdPerMin} span="third" allowDecimals={false} fmt={fmtCount} {...card(w => ({ series: one(s.host, redisAt(w).cmdPerMin) }))} />
        <InfraCard title="Evictions per Minute" span="third" allowDecimals={false} fmt={fmtCount} {...card(w => {
          const evictions = redisAt(w).evictionsPerMin
          return { value: lastReading(evictions), series: one(s.host, evictions) }
        })} />
      </div>
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-left">Summary</div>
          <CardMenu kind="table" title="Summary" columns={metricLabels(REDIS_COLUMNS)} />
        </div>
        <SortableTable columns={REDIS_COLUMNS} rows={[s]} rowKey={r => r.host} sortable={false} />
      </div>
    </>
  )
}

/* ============ Root dispatcher ============ */

const K8S_EMPTY_COLUMNS = {
  'k8s-cronjob': ['CronJob', 'Namespace', 'Last Schedule', 'Active'],
  'k8s-daemonset': ['DaemonSet', 'Namespace', 'Desired', 'Ready'],
  'k8s-hpa': ['HPA', 'Namespace', 'Min', 'Max', 'Current'],
  'k8s-ingress-controller-nginx': ['Ingress', 'Namespace', 'Requests / min', 'Errors / min'],
  'k8s-job': ['Job', 'Namespace', 'Completions', 'Duration'],
  'k8s-replicaset': ['ReplicaSet', 'Namespace', 'Desired', 'Available'],
  'k8s-statefulset': ['StatefulSet', 'Namespace', 'Desired', 'Ready'],
}

export default function InfraView({ goHome, source, resource, pg, selectedHost, setSelectedHost, timeRange, setTimeRange, settingsOpen, setSettingsOpen, setToast, onOpenLink, onOpenTrace }) {
  const win = useMemo(() => resolveWindow(timeRange), [timeRange])

  // Every row on this page is "what the selected window held", so the lists are
  // rebuilt from the window rather than read off the module's reference hour.
  const hosts = useMemo(() => hostsAt(win), [win])
  const nodes = useMemo(() => nodesAt(win), [win])
  const pods = useMemo(() => podsAt(win), [win])

  // Seeded from the incoming link, so /infra?tab=k8s-cluster&section=kube-system
  // arrives already scoped. App remounts on a resource change, so this only has
  // to be right at mount.
  //
  // A selection is held as a NAME and resolved against the current lists, not
  // kept as the row object. The rows are rebuilt whenever the range changes, so
  // a stored object would go on showing the window it was selected in while
  // every chart around it moved - and a link that arrives naming a node would
  // seed a bare string where a row was expected.
  const [k8sNodeName, setK8sNodeName] = useState(() => (source === 'k8s-node' ? resource ?? null : null))
  const [k8sNamespace, setK8sNamespace] = useState(() => (source === 'k8s-cluster' ? resource ?? null : null))
  const [k8sPodName, setK8sPodName] = useState(() => (source === 'k8s-pod' ? resource ?? null : null))

  const k8sNode = useMemo(() => nodes.find(n => n.name === k8sNodeName) ?? null, [nodes, k8sNodeName])
  const k8sPod = useMemo(() => pods.find(p => p.name === k8sPodName) ?? null, [pods, k8sPodName])

  const host = selectedHost ? hosts.find(h => h.host === selectedHost) : null
  const meta = INFRA_SOURCE_INDEX[source]
  const sourceLabel = meta?.label || 'Host'
  const crumbParent = meta?.parent

  // One syncId per view, so hovering any chart puts the crosshair on every
  // other chart beside it at the same instant - the three host charts read as
  // one reading rather than three.
  //
  // Built from everything that decides which body is rendered, not from the
  // source alone: this page drills in place, so the cluster and the namespace
  // inside it, or a node and one of its pods, are different views at the same
  // source. A drill-in gets its own id and cannot sync against the charts of
  // the view it replaced.
  const syncId = useMemo(
    () => ['infra', source, host?.host, k8sNamespace, k8sNodeName, k8sPodName].filter(Boolean).join('~'),
    [source, host, k8sNamespace, k8sNodeName, k8sPodName],
  )
  const time = useMemo(() => ({ win, setTimeRange, syncId }), [win, setTimeRange, syncId])

  // The strip slides away and back as the body scrolls, as the service page's
  // Endpoint strip does. Only a host's, a node's or a pod's page and the Pod
  // list have the strip, so only theirs is followed: every reveal re-renders
  // this page, and the fleet views elsewhere draw dozens of series.
  const { reveal: stripReveal, onScroll: onStripScroll } = useScrollReveal(syncId)
  const hasStrip = Boolean(host || k8sNode || k8sPod) || source === 'k8s-pod'

  // The chart cards carry the service page's ⋮ menu, and offer what it offers.
  // A chart's Compare never reaches here: its corner opens the comparison
  // itself (ChartActions). Of the rest, only a host's CPU alert is wired to
  // this page; for every other item the menu says so rather than doing
  // nothing, as the service page's does for its own gaps.
  const onCardAction = useCallback((action, title) => {
    // A host's CPU chart can be alerted on: Explore's metrics store carries
    // the same CPU per host (docs/alerts/DESIGN.md D13). Other charts wait for
    // their metrics to reach the store.
    if (/^Create Alert\b/.test(String(action ?? '')) && host && title === 'CPU Used %') {
      onOpenLink?.({ view: 'alertEditor', ...alertPayloadForHostCpu(host.host) })
      return
    }
    setToast?.(`${action} · ${title} - that screen is not part of this prototype yet.`)
  }, [setToast, onOpenLink, host])

  let body
  if (host) {
    body = <HostDetail host={host} hosts={hosts} onSelectHost={setSelectedHost} reveal={stripReveal} />
  } else if (source === 'host') {
    body = (
      <>
        <FleetCards rows={hosts} rowsAt={hostsAt} nameKey="host" noun="hosts" />

        <HostTable hosts={hosts} onSelect={setSelectedHost} />
      </>
    )
  } else if (source === 'mysql') {
    body = <MySQLView />
  } else if (source === 'redis') {
    body = <RedisView />
  } else if (source === 'k8s-cluster') {
    body = <K8sClusterView namespace={k8sNamespace} setNamespace={setK8sNamespace} onOpenLink={onOpenLink} />
  } else if (source === 'k8s-node') {
    body = <K8sNodeView nodes={nodes} pods={pods} selectedNode={k8sNode} setSelectedNode={setK8sNodeName} selectedPod={k8sPod} setSelectedPod={setK8sPodName} reveal={stripReveal} />
  } else if (source === 'k8s-pod') {
    body = <K8sPodListView pods={pods} selectedPod={k8sPod} setSelectedPod={setK8sPodName} reveal={stripReveal} />
  } else if (source === 'k8s-deployment') {
    body = <K8sDeploymentView />
  } else if (source === 'k8s-pvc') {
    body = <K8sNamespaceGateView resourceLabel="PVC" />
  } else if (K8S_EMPTY_COLUMNS[source]) {
    body = <InfraEmptyView label={sourceLabel} columns={K8S_EMPTY_COLUMNS[source]} />
  } else if (source.startsWith('aws-')) {
    body = <InfraEmptyView label={sourceLabel} columns={[sourceLabel.includes('EC2') ? 'Instance' : 'Resource', 'Requests / min', 'Errors / min', 'Latency']} />
  } else if (source.startsWith('gcp-')) {
    body = <InfraEmptyView label={sourceLabel} columns={['Resource', 'Requests / min', 'Errors / min', 'Latency']} />
  } else {
    body = (
      <div className="panel">
        <div className="placeholder">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20"><rect x="3" y="4" width="18" height="6" rx="1" /><rect x="3" y="14" width="18" height="6" rx="1" /></svg>
          <div>{sourceLabel} - connect an integration to start ingesting metrics.</div>
        </div>
      </div>
    )
  }

  if (source === 'postgres') {
    return (
      <Suspense fallback={<div className="svc-main infra-main" aria-busy="true" />}>
        <PostgresView
          goHome={goHome}
          pg={pg}
          timeRange={timeRange}
          setTimeRange={setTimeRange}
          settingsOpen={settingsOpen}
          setSettingsOpen={setSettingsOpen}
          setToast={setToast}
          onOpenLink={onOpenLink}
          onOpenTrace={onOpenTrace}
        />
      </Suspense>
    )
  }

  return (
    <CardActionContext.Provider value={onCardAction}>
      <InfraTime.Provider value={time}>
        <PageBar
          timeRange={timeRange}
          setTimeRange={setTimeRange}
          showSettings
          settingsOpen={settingsOpen}
          setSettingsOpen={setSettingsOpen}
        >
          <a onClick={goHome}>CubeAPM</a>
          <span className="sep">/</span>
          {/* Infrastructure has no landing page of its own, so its crumb names
              the section without linking anywhere. The same goes for the group
              a source sits in (Kubernetes). */}
          {host ? (
            <>
              <span className="crumb-static">Infrastructure</span>
              <span className="sep">/</span>
              <a onClick={() => setSelectedHost(null)}>{sourceLabel}</a>
              <span className="sep">/</span>
              {/* The host is only named here: the strip under the bar picks another. */}
              <span className="current mono">{host.host}</span>
            </>
          ) : source === 'k8s-node' ? (
            <>
              <span className="crumb-static">Infrastructure</span>
              <span className="sep">/</span>
              <span className="crumb-static">{crumbParent}</span>
              <span className="sep">/</span>
              {k8sNode ? (
                <a onClick={() => { setK8sNodeName(null); setK8sPodName(null) }}>{sourceLabel}</a>
              ) : (
                <span className="current">{sourceLabel}</span>
              )}
              {/* The node is only named here: the strip on its page picks
                  another. Under one of its pods it is the way back to it, a
                  link like the crumbs before it. */}
              {k8sNode && (
                <>
                  <span className="sep">/</span>
                  {k8sPod ? (
                    <a onClick={() => setK8sPodName(null)}>{k8sNode.name}</a>
                  ) : (
                    <span className="current mono">{k8sNode.name}</span>
                  )}
                </>
              )}
              {/* Which pod is the strip's to choose, beside its namespace. */}
              {k8sPod && (
                <>
                  <span className="sep">/</span>
                  <span className="current">Pod details</span>
                </>
              )}
            </>
          ) : source === 'k8s-pod' ? (
            <>
              <span className="crumb-static">Infrastructure</span>
              <span className="sep">/</span>
              <span className="crumb-static">{crumbParent}</span>
              <span className="sep">/</span>
              {k8sPod ? (
                <a onClick={() => setK8sPodName(null)}>{sourceLabel}</a>
              ) : (
                <span className="current">{sourceLabel}</span>
              )}
              {k8sPod && (
                <>
                  <span className="sep">/</span>
                  <span className="current">Pod details</span>
                </>
              )}
            </>
          ) : (
            <>
              <span className="crumb-static">Infrastructure</span>
              {crumbParent && (
                <>
                  <span className="sep">/</span>
                  <span className="crumb-static">{crumbParent}</span>
                </>
              )}
              <span className="sep">/</span>
              <span className="current">{sourceLabel}</span>
            </>
          )}
        </PageBar>
        <div className="svc-main infra-main" onScroll={hasStrip ? onStripScroll : undefined}>
          {body}
        </div>
      </InfraTime.Provider>
    </CardActionContext.Provider>
  )
}
