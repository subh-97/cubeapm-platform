import { useMemo } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts'
import { GRID_PROPS, LINE_PROPS, NO_ANIM, loneDot, valueAxisProps } from '@/components/charts/chartDefaults'
import ChartTooltip from '@/components/charts/ChartTooltip'
import { TimeChart } from '@/components/charts/TimeChart'
import InfoTip from '@/components/shared/InfoTip'
import { CAPTURE_SEC, PROFILE_TYPES, captureTrend, measureOf, whyNoCapture } from '@/data/profiles'
import { resolveWindow } from '@/data/timeWindow'
import { browserColor } from '@/utils/chartPalette'
import { amountAxis, formatAmount, missingText, shortChange } from '@/utils/profileFormat'

const HEIGHT = 100
// A line of words over the plot for each mark, so two close together never meet.
const MARK_PX = 13
// A point is pressed, not dragged across: the page is about captures, not a range.
const CLICKABLE = { cursor: 'pointer', userSelect: 'none' }
const CAPTURE_MS = CAPTURE_SEC * 1000

// A process that was not running recorded nothing, and the line stops there
// rather than being drawn across.
const isBreak = (fromMs, toMs) => toMs - fromMs > 1.5 * CAPTURE_MS
const withGaps = points => points.flatMap((p, i) => {
  const next = points[i + 1]
  const row = { ...p, x: p.ms, t: p.ms / 1000 }
  return next && isBreak(p.ms, next.ms) ? [row, { x: p.ms + CAPTURE_MS, t: null, value: null }] : [row]
})

// Why the line starts late or breaks, a sentence each.
function breaksOf(profile, points, fromMs, now) {
  const missing = points.filter((p, i) => i && isBreak(points[i - 1].ms, p.ms)).map(p => p.ms - CAPTURE_MS)
  if (points.length && isBreak(fromMs, points[0].ms)) missing.unshift(fromMs)
  return missing.map(ms => `${missingText({ service: profile.service, ...whyNoCapture(profile, ms / 1000) }, now, `on ${profile.host}`)}.`)
}

/**
 * The total of every capture of one type on one host, a point each
 * (docs/profiles/DESIGN.md D14): what this profile is one moment of.
 *
 *   profile, sampleType, unit   whose captures, and which of their figures
 *   fromMs, toMs, now           the stretch drawn, and the data's now
 *   marks      [{ ms, label }], the captures the page is about
 *   against    { value, label } the hover text compares a point with
 *   heading, tip                its title and what a point is
 *   onPick     (id) a point was clicked
 *   children   what stands at the heading's other end
 */
export default function CaptureTrend({ profile, sampleType, unit, fromMs, toMs, now, marks, against, heading, tip, onPick, children }) {
  const points = useMemo(() => captureTrend(profile, sampleType, fromMs, toMs), [profile, sampleType, fromMs, toMs])
  const data = useMemo(() => withGaps(points), [points])
  const breaks = useMemo(() => breaksOf(profile, points, fromMs, now), [profile, points, fromMs, now])
  const win = useMemo(() => resolveWindow({ kind: 'absolute', from: fromMs, to: toMs }), [fromMs, toMs])
  const { top, ticks } = useMemo(() => amountAxis(Math.max(...points.map(p => p.value), 0), unit), [points, unit])
  const color = browserColor(PROFILE_TYPES[profile.type].hue)

  // The point the hover text is on, which TimeChart's own onPick (a bucket of
  // the range, half an hour wide on a day) would only be near.
  const onClick = (state) => {
    const id = state?.activePayload?.[0]?.payload?.id
    if (id) onPick(id)
  }

  return (
    <section className="prof-trend" aria-label={heading}>
      <div className="prof-trend-head">
        <h2>{heading}<InfoTip label={`About ${heading}`}>{tip}</InfoTip></h2>
        {children}
      </div>
      {points.length < 2 ? <p className="prof-trend-none">Not enough captures nearby to draw a trend.</p> : (
        <div className="prof-trend-chart">
          <TimeChart win={win} height={HEIGHT + MARK_PX * marks.length}>
            {(axis, focus) => (
              <LineChart data={data} margin={{ top: 4 + MARK_PX * marks.length, right: 6, left: 0, bottom: 0 }} {...focus.chartProps} onClick={onClick} style={CLICKABLE}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis {...axis.props} />
                <YAxis {...valueAxisProps({ maxValue: top, format: v => (v ? formatAmount(v, unit) : '0') })} domain={[0, top]} ticks={ticks} />
                <Tooltip
                  content={p => <PointTip {...p} unit={unit} color={color} label={measureOf(profile, sampleType)} now={now} against={against} suppressed={!focus.hovered} />}
                  {...NO_ANIM}
                />
                {marks.map((m, i) => (
                  <ReferenceLine
                    key={m.label}
                    x={m.ms}
                    stroke="var(--text-secondary)"
                    strokeDasharray="3 3"
                    ifOverflow="hidden"
                    label={<MarkLabel text={m.label} line={marks.length - i} after={(m.ms - fromMs) / (toMs - fromMs) < 0.15} />}
                  />
                ))}
                <Line {...LINE_PROPS} dataKey="value" stroke={color} strokeWidth={1.6} dot={data.length < 60 ? { r: 2.5, fill: color, strokeWidth: 0 } : loneDot} activeDot={{ r: 4 }} />
              </LineChart>
            )}
          </TimeChart>
        </div>
      )}
      {breaks.length > 0 && <p className="prof-trend-why">{breaks.join(' ')}</p>}
    </section>
  )
}

// Over the plot, ending at its line, or starting from it at the left edge.
function MarkLabel({ viewBox, text, line, after }) {
  if (!viewBox) return null
  return (
    <text className="prof-mark" x={viewBox.x + (after ? -2 : 2)} y={viewBox.y + 8 - MARK_PX * line} textAnchor={after ? 'start' : 'end'}>
      {text}
    </text>
  )
}

function PointTip({ active, payload, unit, color, label, now, against, suppressed }) {
  const point = payload?.[0]?.payload
  if (!active || point?.value == null) return null
  const change = against && point.value !== against.value ? shortChange(point.value, against.value) : null
  return (
    <ChartTooltip
      tMs={point.ms}
      nowMs={now}
      items={[{ key: 'value', label, value: formatAmount(point.value, unit), color }]}
      footer={change ? { label: `vs ${against.label}`, value: change } : undefined}
      suppressed={suppressed}
      minWidth={170}
    />
  )
}
