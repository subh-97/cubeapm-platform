import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import ChartExpandButton from '@/components/charts/ChartExpandButton'
import ChartTooltip from '@/components/charts/ChartTooltip'
import { fmtCount, GRID_PROPS, maxOf, NO_ANIM, valueAxisProps } from '@/components/charts/chartDefaults'
import { rowInstant, TimeChart } from '@/components/charts/TimeChart'
import { useSeriesHover } from '@/components/charts/useTimeFocus'
import ShareBar from './ShareBar'
import { count, reasonMeta, reasonsIn, share } from './samplingText'

const TITLE = 'Traces kept, by reason'

/**
 * How little of what was seen is kept, and what it is kept for. The strip is to
 * scale. The chart under it draws the kept alone, on an axis of their own: at
 * the strip's scale four bands would share its bottom twentieth, and a second
 * axis for what was seen would set two scales against each other. What was seen
 * and dropped in a bucket is in its tooltip. Bars, as Traces and Errors draw a
 * count: the newest bucket is seldom a whole one, and a short last bar reads as
 * unfinished where an area falls off a cliff.
 */
export default function KeptPanel({ result, win, onFocus }) {
  const view = useMemo(() => ({
    win,
    render: w => <KeptChart result={result} win={w} onFocus={onFocus} />,
  }), [result, win, onFocus])
  return (
    <section className="panel smp-kept" aria-label={TITLE}>
      <div className="panel-head">
        <div className="panel-head-left">{TITLE}</div>
        <div className="panel-head-right"><ChartExpandButton title={TITLE} view={view} className="card-expand-btn" /></div>
      </div>
      <div className="smp-strip">
        <div className="smp-strip-figs">
          <span><b>{count(result.kept)}</b> kept{result.seen > 0 && ` (${share(result.kept, result.seen)})`}</span>
          <span><b>{count(result.dropped)}</b> dropped</span>
        </div>
        <ShareBar result={result} />
      </div>
      <KeptChart result={result} win={win} onFocus={onFocus} />
    </section>
  )
}

function KeptTooltip({ active, payload, reasons, nowMs, hoverKey, suppressed }) {
  const row = payload?.[0]?.payload
  if (!active || row?.seen == null) return null
  return (
    <ChartTooltip
      tMs={rowInstant(payload[0])}
      nowMs={nowMs}
      hoverKey={hoverKey}
      suppressed={suppressed}
      items={[
        ...reasons.map(r => ({ key: r, label: reasonMeta(r).label, value: count(row[r]), color: reasonMeta(r).color })),
        { key: 'dropped', label: 'Dropped', value: count(row.dropped), color: reasonMeta('dropped').color },
      ]}
      footer={{ label: 'Kept', value: `${count(row.kept)} of ${count(row.seen)}` }}
    />
  )
}

function KeptChart({ result, win, onFocus }) {
  const [hoverKey, hoverProps] = useSeriesHover()
  const reasons = reasonsIn(result)
  // From the axis up: the steady ones first, so that what an incident adds
  // stands on them and not under them.
  const stack = useMemo(() => [...reasons].reverse(), [reasons])
  const dim = key => (hoverKey == null || hoverKey === key ? 1 : 0.25)
  return (
    <>
      <TimeChart className="smp-plot" win={win} onFocus={onFocus} kind="category">
        {(axis, focus) => (
          <BarChart data={result.series} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} {...focus.chartProps}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis {...axis.props} />
            <YAxis {...valueAxisProps({ maxValue: maxOf(result.series, ['kept']), format: fmtCount, allowDecimals: false })} />
            <Tooltip content={p => <KeptTooltip {...p} reasons={reasons} nowMs={win.end * 1000} hoverKey={hoverKey} suppressed={!focus.hovered} />} cursor={{ fill: 'var(--overlay-hover)' }} {...NO_ANIM} />
            {stack.map(r => (
              <Bar key={r} dataKey={r} name={reasonMeta(r).label} stackId="kept"
                fill={reasonMeta(r).color} fillOpacity={0.85 * dim(r)} {...NO_ANIM} {...hoverProps(r)} />
            ))}
            {focus.overlay}
          </BarChart>
        )}
      </TimeChart>
      <ul className="smp-legend">
        {reasons.map(r => (
          <li key={r} title={reasonMeta(r).hint} {...hoverProps(r)}>
            <span className="smp-swatch" style={{ background: reasonMeta(r).color }} />
            {reasonMeta(r).label}
            <b>{count(result.reasons[r])}</b>
          </li>
        ))}
      </ul>
    </>
  )
}
