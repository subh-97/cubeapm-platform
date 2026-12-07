import { Fragment, useMemo, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts'
import CardMenu from '@/components/CardMenu'
import SearchGlyph from '@/components/shared/SearchGlyph'
import SearchCount from '@/components/shared/SearchCount'
import ChartActions from '@/components/charts/ChartActions'
import ChartTooltip from '@/components/charts/ChartTooltip'
import MiniChart from '@/components/charts/MiniChart'
import SeriesBudgetFooter from '@/components/charts/SeriesBudgetFooter'
import { TimeChart, rowInstant } from '@/components/charts/TimeChart'
import { useSeriesBudget } from '@/components/charts/useSeriesBudget'
import { fixesAxis, TOOLTIP_ROWS } from '@/components/charts/seriesBudget'
import { GRID_PROPS, NO_ANIM, LINE_PROPS, valueAxisProps, maxOf, niceAxis, formatDecimals } from '@/components/charts/chartDefaults'
import { withX } from '@/components/charts/timeAxis'
import { useSortedRows } from '@/hooks/useSortedRows'
import { useRevealRows } from '@/hooks/useRevealRows'
import { statusForErrorRate } from '@/utils/status'

// The service page's split (its External and DB tabs), shared with Query
// Insights' Top Queries (docs/query-insights/DESIGN.md D4): a list beside three
// chart cards, where picking a row turns every chart into that row's and the
// legend under them into the row's callers. Moved here from ServiceOverview
// unchanged; the list's columns, row identity, search and head are props whose
// defaults are the endpoint list the service page has always drawn.

/* ============ The charts ============ */

// Multi-line chart used by the External and DB tabs when nothing is selected:
// one line per endpoint, series identity carried by colour. Shares the time
// cursor with the rest of the page via syncId. hoverKey is lifted so that
// hovering a line here or a swatch in the shared legend dims the same series
// across every chart in the group.
//
// The tab owns the series budget, because its three charts and one legend have
// to agree on what is drawn: it passes the full list plus `drawCount`, and
// `onWidth` to hear how wide the plot is. With every series in hand, the axis
// can span all of them while the budget is holding some back (`fixAxis`).
export function MultiLineChart({ seriesList, drawCount = seriesList.length, fixAxis = false, onWidth, unit = '', formatVal, height = 182, syncId, hoverKey, setHoverKey, win, onFocus }) {
  const data = useMemo(() => {
    const base = seriesList[0]?.data || []
    return withX(base.map((p, i) => {
      const row = { t: p.t, label: p.label, exactTime: p.exactTime }
      seriesList.forEach(s => { row[s.key] = s.data[i]?.value })
      return row
    }), win)
  }, [seriesList, win])
  const drawn = seriesList.slice(0, drawCount)
  const allMax = useMemo(() => maxOf(data, seriesList.map(s => s.key)), [data, seriesList])
  const y = useMemo(() => (
    fixAxis ? niceAxis(allMax, 4, { decimals: formatVal ? formatDecimals(formatVal) : Infinity }) : null
  ), [fixAxis, allMax, formatVal])
  const opacityFor = key => (hoverKey == null || hoverKey === key ? 1 : 0.18)
  return (
    <TimeChart win={win} onFocus={onFocus} height={height} onWidth={onWidth}>
      {(axis, focus) => (
        <LineChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} syncId={syncId} syncMethod="value" {...focus.chartProps}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis {...axis.props} />
          <YAxis {...valueAxisProps({ maxValue: y?.top ?? maxOf(data, drawn.map(s => s.key)), format: formatVal, domain: y ? [0, y.top] : undefined })} ticks={y?.ticks} />
          <Tooltip content={p => <MultiSeriesTooltip {...p} seriesList={seriesList} unit={unit} formatVal={formatVal} hoverKey={hoverKey} nowMs={win.end * 1000} suppressed={!focus.hovered} />} {...NO_ANIM} />
          {drawn.map(s => (
            <Line key={s.key} {...LINE_PROPS} dataKey={s.key} stroke={s.color}
              strokeWidth={1.5} strokeOpacity={opacityFor(s.key)}
              dot={false} activeDot={{ r: 3, strokeWidth: 0 }}
              onMouseEnter={() => setHoverKey?.(s.key)}
              onMouseLeave={() => setHoverKey?.(null)} />
          ))}
          {focus.overlay}
        </LineChart>
      )}
    </TimeChart>
  )
}

function MultiSeriesTooltip({ active, payload, seriesList, unit, formatVal, hoverKey, nowMs, suppressed }) {
  if (!active || !payload?.length) return null
  const byKey = Object.fromEntries(seriesList.map(s => [s.key, s]))
  // Every line stays listed and the pointed-at one is emphasised. Filtering down
  // to the hovered series threw away the comparison the reader hovered FOR —
  // one number on its own says nothing about whether it is the high line.
  const items = payload.flatMap(p => {
    const s = byKey[p.dataKey]
    if (!s) return []
    const val = formatVal ? formatVal(p.value) : (p.value != null ? String(Math.round(p.value * 100) / 100) : '')
    const short = s.label.length > 28 ? s.label.slice(0, 26) + '…' : s.label
    return [{ key: p.dataKey, label: short, value: `${val}${unit}`, color: s.color }]
  })
  if (!items.length) return null
  return (
    <ChartTooltip
      tMs={rowInstant(payload[0])}
      nowMs={nowMs ?? Date.now()}
      items={items}
      hoverKey={hoverKey}
      suppressed={suppressed}
      limit={TOOLTIP_ROWS}
    />
  )
}

/**
 * One chart card beside the split's list.
 *
 * On the page it is one of the tab's three: the selected row's area, or a
 * line per row drawn under the tab's one budget and hover (`group`), whose
 * legend sits under all three cards. Its Expand and Compare draw it alone,
 * over any window `at` holds, so there it keeps a budget, a hover and a
 * legend of its own (SplitLinesChart): the page's are shared by three cards,
 * and none of them is in the modal.
 *
 * The selected row's area is named on the page by the highlighted row of the
 * list beside it, which is not in the modal either, so there it carries the
 * row's name under it, as the Detail tab's p90 view does (LatencyP90Plot).
 * Without it a Compare of one operation's Error % reads like any other's.
 *
 * `nameOf(row)` is the key a row's series is filed under in `rowSeries` and
 * the name shown under it (an endpoint by default).
 */
export function SplitChartCard({ chart, ep, at, group, noun, syncId, win, onFocus, nameOf = e => e.endpoint }) {
  const { title, metric, color, unit, formatVal } = chart
  // The selected row by name, so an earlier window's chart is the same row's.
  const single = (w, rowSeries) => (
    <MiniChart syncId={syncId} win={w} onFocus={onFocus} series={(rowSeries.get(nameOf(ep)) ?? {})[metric] ?? []} color={color} unit={unit} formatVal={formatVal} />
  )
  const view = {
    win,
    render: w => {
      const d = at(w)
      return ep
        ? (
          <>
            {single(w, d.rowSeries)}
            <div className="drill2-single-legend">
              <span className="drill2-swatch" style={{ background: color }} />
              <span className="mono">{nameOf(ep)}</span>
            </div>
          </>
        )
        : <SplitLinesChart lines={d.multi[metric]} noun={noun} unit={unit} formatVal={formatVal} syncId={syncId} win={w} onFocus={onFocus} />
    },
  }
  const own = at(win)
  return (
    <div className="split-chart-card">
      <div className="clbl"><span className="clbl-text">{title}</span><ChartActions title={title} view={view} /></div>
      <div className="chart-host">
        {ep
          ? single(win, own.rowSeries)
          : <MultiLineChart {...group} syncId={syncId} win={win} onFocus={onFocus} seriesList={own.multi[metric]} unit={unit} formatVal={formatVal} />}
      </div>
    </div>
  )
}

// A tab's line chart alone, in its card's modal: a budget sized by the modal's
// own plot (the page's, handed a wider width, would change the cap on the
// page), a hover that dims only its own lines, and a legend of the lines it
// draws, since the page's legend under the three cards is not in the modal.
export function SplitLinesChart({ lines, noun, unit, formatVal, syncId, win, onFocus }) {
  const [hoverKey, setHoverKey] = useState(null)
  const [plotWidth, setPlotWidth] = useState(0)
  const budget = useSeriesBudget(lines.length, plotWidth)
  return (
    <>
      <MultiLineChart
        seriesList={lines}
        drawCount={budget.count}
        fixAxis={fixesAxis(budget.status)}
        onWidth={setPlotWidth}
        unit={unit}
        formatVal={formatVal}
        hoverKey={hoverKey}
        setHoverKey={setHoverKey}
        syncId={syncId}
        win={win}
        onFocus={onFocus}
      />
      <SplitChartLegend lines={lines.slice(0, budget.count)} hoverKey={hoverKey} setHoverKey={setHoverKey} />
      <SeriesBudgetFooter budget={budget} noun={noun} />
    </>
  )
}

// The legend under a tab's line charts: a swatch per line drawn, and hovering
// one dims the rest, in the legend and in the charts alike.
export function SplitChartLegend({ lines, hoverKey, setHoverKey }) {
  return (
    <div className="split-chart-legend">
      {lines.map(s => {
        const dim = hoverKey != null && hoverKey !== s.key
        return (
          <span
            key={s.key}
            className={`split-chart-legend-item${dim ? ' dim' : ''}`}
            onMouseEnter={() => setHoverKey(s.key)}
            onMouseLeave={() => setHoverKey(null)}
          >
            <span className="split-chart-legend-swatch" style={{ background: s.color }} />
            <span>{s.label}</span>
          </span>
        )
      })}
    </div>
  )
}

/* ============ The list ============ */

function SortLbl({ sortKey, sort, toggle, children }) {
  const active = sort?.key === sortKey
  const dir = active ? sort.dir : null
  return (
    <span className="split-ep-head-cell" onClick={() => toggle(sortKey)}>
      <span>{children}</span>
      <svg className={`sortable-th-arrow${active ? ' active' : ''}${dir === 'asc' ? ' asc' : ''}`}
        viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M12 8v8M9 13l3 3 3-3" />
      </svg>
    </span>
  )
}

const fmtRpm = rpm => (rpm >= 1000 ? (rpm / 1000).toFixed(1) + 'K' : rpm.toFixed(1))

/**
 * The service page's endpoint columns: Time % (a bar), RPM, Avg, Error % (a
 * bar, its figure in the severity colour). Each column is
 * `{ key, label, sortKey?, cell(row) }`; the first one is the row's name.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const ENDPOINT_COLUMNS = [
  { key: 'endpoint', label: 'Endpoint' },
  {
    key: 'timeConsumedPct', label: 'Time %',
    cell: e => (
      <div className="split-ep-bar">
        <span className="split-ep-cell dim">{e.timeConsumedPct}%</span>
        <span className="track"><span className="fill" style={{ width: `${e.timeConsumedPct}%` }} /></span>
      </div>
    ),
  },
  { key: 'rpm', label: 'RPM', cell: e => <div className="split-ep-cell">{fmtRpm(e.rpm)}</div> },
  { key: 'avg', label: 'Avg', cell: e => <div className="split-ep-cell dim">{e.avg}ms</div> },
  {
    key: 'errPct', label: 'Error %',
    cell: e => {
      const errS = statusForErrorRate(e.errPct)
      return (
        <div className="split-ep-bar">
          <span className={`split-ep-cell ${errS === 'critical' ? 'val-critical' : errS === 'warning' ? 'val-warning' : 'dim'}`}>{e.errPct}%</span>
          <span className="track"><span className="fill" style={{ width: `${Math.min(100, e.errPct * 12)}%` }} /></span>
        </div>
      )
    },
  },
]

/**
 * The list beside the charts. With no column props it is the service page's
 * endpoint list exactly. Query Insights passes its own:
 * - `columns`: the head and each row's cells after the name (see ENDPOINT_COLUMNS);
 * - `nameOf` / `chipOf`: a row's name (searched, shown, its title) and the
 *   small chip before it (the endpoint's kind; a query's database);
 * - `searchNode`: a search of the caller's own in place of the plain one
 *   (Infra's TableQuerySearch), the rows then arriving already filtered;
 * - `headExtra`: buttons in the head beside Clear (Open in Query Detail);
 * - `renderName(row)`: the name cell's content, where one line is not enough
 *   (a query's SQL clamps to two);
 * - `defaultSort`, `noun`, `clearLabel`, `menuColumns`.
 */
export function SplitEndpointList({
  title, endpoints, selectedIdx, onSelect, onClear,
  columns = ENDPOINT_COLUMNS, nameOf = e => e.endpoint, chipOf = e => e.kind,
  searchNode, headExtra, defaultSort = 'timeConsumedPct', noun = 'endpoints', clearLabel = 'Clear Endpoint',
  menuColumns = ['Time %', 'RPM', 'Avg', 'Error %'], nameMono = false, renderName,
}) {
  const [search, setSearch] = useState('')
  const filtered = useMemo(() => (
    !searchNode && search ? endpoints.filter(e => nameOf(e).toLowerCase().includes(search.toLowerCase())) : endpoints
  ), [search, endpoints, searchNode, nameOf])
  const { rows: sorted, sort, toggle } = useSortedRows(filtered, defaultSort, 'desc')
  const hasSelection = selectedIdx != null && endpoints[selectedIdx]
  const selectedName = hasSelection ? nameOf(endpoints[selectedIdx]) : null
  // The picked endpoint stays drawn however far a sort moves it: the charts
  // beside the list are showing it.
  const { rows, sentinel } = useRevealRows(sorted, sorted.findIndex(e => nameOf(e) === selectedName))

  return (
    <div className="panel split-endpoints">
      <div className="panel-head">
        <div className="panel-head-left">{title}</div>
        <div className="panel-head-right">
          {hasSelection && headExtra}
          {hasSelection && onClear && (
            <button type="button" className="split-ep-clear" onClick={onClear}>{clearLabel}</button>
          )}
          <CardMenu kind="table" title={title} columns={menuColumns} />
        </div>
      </div>
      <div className="split-endpoints-search">
        {searchNode ?? (
          <>
            <div className="search-with-icon">
              <SearchGlyph />
              <input placeholder={`Search ${noun}…`} aria-label={`Search ${noun}`} value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <SearchCount active={!!search} shown={filtered.length} total={endpoints.length} noun={noun} />
          </>
        )}
      </div>
      <div className="split-ep-head is-sortable">
        {columns.map(c => <SortLbl key={c.key} sortKey={c.sortKey ?? c.key} sort={sort} toggle={toggle}>{c.label}</SortLbl>)}
      </div>
      {rows.map(e => {
        const isSel = nameOf(e) === selectedName
        const originalIdx = endpoints.indexOf(e)
        return (
          <div key={nameOf(e)} className={`split-ep-row${isSel ? ' selected' : ''}`} onClick={() => onSelect(originalIdx)}>
            <div className="split-ep-ep" title={nameOf(e)}>
              <span className="split-ep-kind">{chipOf(e)}</span>
              {renderName
                ? renderName(e)
                : <span className={nameMono ? 'mono' : undefined} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{nameOf(e)}</span>}
            </div>
            {columns.slice(1).map(c => <Fragment key={c.key}>{c.cell(e)}</Fragment>)}
          </div>
        )
      })}
      {sentinel}
      {rows.length === 0 && (
        <div className="err-empty">{searchNode ? `No ${noun} match the search` : `No ${noun} match "${search}"`}</div>
      )}
    </div>
  )
}

/* ============ The callers under the charts ============ */

// Rows block that sits inside .split-charts below the Error % chart. No panel
// chrome and no title - the preceding "Clear Endpoint" button in the sibling
// list already names the context, so a second header would just repeat it.
// `title` gives it a small heading where the context needs one (Query
// Insights' "Called by"), and `empty` its empty line.
export function EndpointBreakdownRows({ rows, columns = ENDPOINT_COLUMNS, title, empty = 'No endpoints call this external endpoint' }) {
  const { rows: sorted, sort, toggle } = useSortedRows(rows, 'timeConsumedPct', 'desc')
  return (
    <div className="split-breakdown">
      {title && <div className="split-breakdown-title">{title}</div>}
      <div className="split-ep-head is-sortable">
        {columns.map(c => <SortLbl key={c.key} sortKey={c.sortKey ?? c.key} sort={sort} toggle={toggle}>{c.label}</SortLbl>)}
      </div>
      {sorted.map(r => (
        <div key={r.endpoint} className="split-ep-row no-hover">
          <div className="split-ep-ep" title={r.endpoint}>
            <span className="split-ep-kind">{r.kind}</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.endpoint}</span>
          </div>
          {columns.slice(1).map(c => <Fragment key={c.key}>{c.cell(r)}</Fragment>)}
        </div>
      ))}
      {sorted.length === 0 && (
        <div className="err-empty">{empty}</div>
      )}
    </div>
  )
}
