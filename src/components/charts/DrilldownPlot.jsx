import { useMemo, useState } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine } from 'recharts'
import { TimeChart, rowInstant } from '@/components/charts/TimeChart'
import ChartTooltip from '@/components/charts/ChartTooltip'
import { shadedIntervals, nowLine } from '@/components/charts/chartOverlays'
import { GRID_PROPS, NO_ANIM, AREA_PROPS, LIMIT_DASH, loneDot, loneStackDot, valueAxisProps, maxOf } from '@/components/charts/chartDefaults'
import { withX } from '@/components/charts/timeAxis'
import { RESOURCE_COLORS } from '@/utils/chartPalette'
import SearchGlyph from '@/components/shared/SearchGlyph'

// The service Detail tab's Latency Drilldown frame (`.drill2`), shared: a
// stacked area of layers on the left and, on the right, a legend that searches,
// lists each layer with its figure, isolates one on click and dims the rest on
// hover, with a dashed Total over the stack. The service page draws its
// upstreams in it; Query Insights draws database load by wait type, query or
// any other slice (docs/query-insights/DESIGN.md D3). One frame, so the two
// read alike.
//
// The search and the isolated layer belong to the caller (`search`,
// `selected`), because Expand and Compare draw this plot again in the modal and
// must open on what the card shows. The hover is each copy's own.

function DrilldownTooltip({ active, payload, nowMs, hoverKey, colors, labels, format, suppressed }) {
  if (!active || !payload?.length) return null
  // No footer: the Total series is already a row here, and a footer summing the
  // payload counted it a second time on top of the layers it is the sum of.
  const items = [...payload].reverse().map(p => ({
    key: p.dataKey,
    label: labels?.[p.dataKey] ?? p.dataKey,
    value: format(p.value),
    color: colors?.[p.dataKey] ?? p.fill,
  }))
  return (
    <ChartTooltip
      tMs={rowInstant(payload[0])}
      nowMs={nowMs ?? Date.now()}
      items={items}
      hoverKey={hoverKey}
      suppressed={suppressed}
    />
  )
}

/**
 * @param {object} props
 * @param {{key:string,label:string,color:string,value:number,mono?:boolean}[]} props.layers
 *        the legend's rows, in order; `value` is the figure the row shows
 * @param {{key:string,series:{t:number,value:number|null}[]}[]} props.layerSeries
 *        `t` in seconds; nothing is drawn from the window's `nowSec` on
 * @param {{label:string,value:number,series?:{value:number|null}[]}} [props.total]
 *        the dashed line over the stack, and the legend's last row
 * @param {(v:number) => import('react').ReactNode} props.renderValue the legend figure
 * @param {(v:number) => import('react').ReactNode} [props.renderTotal] the Total row's, if not the same
 * @param {(v:number) => string} props.tooltipFormat
 * @param {(v:number) => string} [props.axisFormat]
 * @param {boolean} [props.allowDecimals] false for a count, whose axis then ticks
 *        at whole numbers only (true)
 * @param {number} [props.maxValue] the axis top when nothing is isolated
 * @param {{value:number,label:string}} [props.ceiling] a dashed limit (vCPUs)
 * @param {{x1:number,x2:number|null,tone:string}[]} [props.intervals] shaded stretches
 * @param {{ms:number,label:string}} [props.marker] a moment marked on the plot
 * @param {(ms:number) => void} [props.onPick] a click on the plot picks a moment
 * @param {string} props.searchNoun 'upstreams', 'wait types', …
 * @param {(key:string) => void} [props.onOpenLayer] the row's open button
 * @param {(key:string) => string} [props.openLayerTitle]
 * @param {(key:string) => import('react').ReactNode} [props.rowExtra] after a row's figure
 * @param {string} [props.legendHead] a heading over the legend
 * @param {number} [props.height] the plot's height (260, the panel's; a chart
 *        card's is 200)
 */
export default function DrilldownPlot({
  layers, layerSeries, total, renderValue, renderTotal, tooltipFormat, axisFormat, allowDecimals = true, maxValue,
  ceiling, intervals, marker, onPick, search, setSearch, selected, setSelected,
  searchNoun = 'layers', onOpenLayer, openLayerTitle, rowExtra, legendHead, height = 260, syncId, win, onFocus,
}) {
  const q = (search ?? '').trim().toLowerCase()
  const shown = q ? layers.filter(l => l.label.toLowerCase().includes(q)) : layers
  const chartLayers = selected && shown.some(l => l.key === selected)
    ? shown.filter(l => l.key === selected)
    : shown

  // The composite row keeps each source point's `t`, which `withX` turns into
  // the instant the row plots at. Without it the stack would have a time axis
  // and nothing to hang on it.
  const data = useMemo(() => {
    const base = layerSeries[0]?.series ?? total?.series ?? []
    return withX(base.map((pt, i) => {
      const entry = { t: pt.t, label: pt.label, exactTime: pt.exactTime }
      // A layer with no reading adds nothing to the stack; after now there is
      // no stack yet, and a zero would draw one that fell.
      const none = pt.t >= win.nowSec ? null : 0
      layerSeries.forEach((layer) => {
        entry[layer.key] = layer.series[i]?.value ?? none
      })
      if (total) entry.Total = total.series?.[i]?.value ?? null
      return entry
    }), win)
  }, [layerSeries, total, win])

  // Hover-dim: when the pointer is on one legend row, the other rows and the
  // areas they draw fade out, so the one in focus reads as the only series.
  const [hoverKey, setHoverKey] = useState(null)
  const dimOpacityFor = (key) => (hoverKey == null || hoverKey === key ? 1 : 0.22)

  // The swatch colour per stacked key. The Total line draws with no fill, so its
  // tag has to come from here rather than off the payload.
  const drillColors = useMemo(() => ({
    ...Object.fromEntries(chartLayers.map(l => [l.key, l.color])),
    Total: 'var(--text-primary)',
  }), [chartLayers])
  const layerDot = useMemo(() => loneStackDot(chartLayers.map(l => l.key)), [chartLayers])
  const labels = useMemo(() => ({
    ...Object.fromEntries(layers.map(l => [l.key, l.label])),
    ...(total ? { Total: total.label } : null),
  }), [layers, total])

  const top = selected ? maxOf(data, [selected]) : Math.max(maxValue ?? maxOf(data, ['Total', ...chartLayers.map(l => l.key)]), ceiling?.value ?? 0)

  return (
    <div className="drill2">
      <div className="drill2-chart">
        <TimeChart win={win} onFocus={onFocus} onPick={onPick} height={height}>
          {(axis, focus) => (
            <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} syncId={syncId} syncMethod="value" {...focus.chartProps}>
              <CartesianGrid {...GRID_PROPS} />
              <XAxis {...axis.props} />
              <YAxis {...valueAxisProps({ maxValue: top, allowDecimals, ...(axisFormat ? { format: axisFormat } : null) })} />
              <Tooltip content={p => <DrilldownTooltip {...p} nowMs={win.end * 1000} hoverKey={hoverKey} colors={drillColors} labels={labels} format={tooltipFormat} suppressed={!focus.hovered} />} {...NO_ANIM} />
              {shadedIntervals({ intervals: intervals ?? [], keyPrefix: 'drill-shade' })}
              {chartLayers.map(layer => (
                <Area key={layer.key} {...AREA_PROPS} dataKey={layer.key} stackId="stack"
                  stroke={layer.color} fill={layer.color}
                  fillOpacity={0.18 * dimOpacityFor(layer.key)}
                  strokeOpacity={dimOpacityFor(layer.key)}
                  strokeWidth={1.5}
                  dot={layerDot} activeDot={{ r: 3, strokeWidth: 0 }}
                  onMouseEnter={() => setHoverKey(layer.key)}
                  onMouseLeave={() => setHoverKey(null)} />
              ))}
              {/* Not stacked: Total plots at its own figure, inside or on the
                  stack. Dashed and in the text colour so it reads as a measure
                  laid over the layers, not as one more of them. Drawn last so
                  it sits over every layer. */}
              {total && !selected && (
                <Area {...AREA_PROPS} dataKey="Total" stroke="var(--text-primary)" fill="none"
                  strokeOpacity={dimOpacityFor('Total')}
                  strokeWidth={2} strokeDasharray="6 4" dot={loneDot} activeDot={{ r: 3.5, strokeWidth: 0 }}
                  onMouseEnter={() => setHoverKey('Total')}
                  onMouseLeave={() => setHoverKey(null)} />
              )}
              {ceiling && !selected && (
                <ReferenceLine y={ceiling.value} stroke={RESOURCE_COLORS.limit} strokeDasharray={LIMIT_DASH} strokeWidth={1.4}
                  label={{ value: ceiling.label, position: 'insideTopLeft', offset: 4, fill: 'var(--text-muted)', fontSize: 10 }}
                  ifOverflow="extendDomain" />
              )}
              {marker && nowLine({ x: marker.ms, label: marker.label, keyPrefix: 'drill-marker' })}
              {focus.overlay}
            </AreaChart>
          )}
        </TimeChart>
      </div>
      <div className="drill2-legend">
        {legendHead && <div className="drill2-legend-hdr">{legendHead}</div>}
        <div className="drill2-search">
          <SearchGlyph />
          <input
            type="search"
            aria-label={`Search ${searchNoun}`}
            placeholder={`Search ${searchNoun}…`}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        {shown.map(d => {
          const dimmed = selected && selected !== d.key
          return (
            <div
              className={`drill2-item${dimmed ? ' dimmed' : ''}`}
              key={d.key}
              onClick={() => setSelected(s => s === d.key ? null : d.key)}
              onMouseEnter={() => setHoverKey(d.key)}
              onMouseLeave={() => setHoverKey(null)}
            >
              <div className="drill2-row">
                <span className="drill2-swatch" style={{ background: d.color }} />
                {/* The name is the row's button, for the keyboard and a
                    screen reader; the open button beside it is one of its own,
                    which is why the row itself cannot be. Its click is the
                    row's: it bubbles there, the one place the toggle lives. */}
                <button
                  type="button"
                  className={`drill2-label${d.mono ? ' mono' : ''}`}
                  title={d.title}
                  aria-pressed={selected === d.key}
                >
                  {d.label}
                </button>
                <span className="drill2-val">{renderValue(d.value, d)}</span>
                {rowExtra?.(d.key)}
                {onOpenLayer && (
                  <button
                    type="button"
                    className="drill2-go-btn"
                    onClick={e => { e.stopPropagation(); onOpenLayer(d.key) }}
                    title={openLayerTitle?.(d.key) ?? `Open ${d.label}`}
                  >
                    <svg className="drill2-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {shown.length === 0 && (
          <div className="drill2-empty">No {searchNoun.replace(/s$/, '')} matches "{(search ?? '').trim()}"</div>
        )}
        {total && (
          <div
            className="drill2-total"
            onMouseEnter={() => setHoverKey('Total')}
            onMouseLeave={() => setHoverKey(null)}
          >
            <span className="drill2-total-swatch" aria-hidden="true" />
            <span className="drill2-total-lbl">{total.label}</span>
            <span className="drill2-total-val">{(renderTotal ?? renderValue)(total.value, null)}</span>
          </div>
        )}
      </div>
    </div>
  )
}
