import MiniChart from '@/components/charts/MiniChart'
import ChartActions from '@/components/charts/ChartActions'
import InfoTip from '@/components/shared/InfoTip'
import { splitFigure, figureDelta } from './metricLabels'
import ScoreFigure from '@/components/shared/ScoreFigure'
import { isPlainClick } from '@/utils/plainClick'
import '@/components/errors/errors.css'
import './browser-metrics.css'

/**
 * One headline figure of a Browser metric tab, with the window's history of it
 * underneath: the three cards across the top of Page Views, Ajax Calls and Web
 * Vitals.
 *
 * It is the service page's trend card (TrendChart's .chart-card, .clbl and
 * chart-host) with the figure itself added above the chart, because a card here
 * answers "how is the app doing" before it answers "since when". The figure
 * carries the Errors tab's comparison chip (rule 6: "1.18 s" alone does not say
 * whether that is the incident or a normal hour), info-coloured whichever way
 * it moved, since a faster page and a busier one are both just news.
 *
 *   title, info        the card's name and its ⓘ explanation (a string)
 *   value, prev        the window's figure and the window before's, raw
 *   fmt(v)             prints a figure with its unit ('1.18 s'); the unit is
 *                      split off for the headline and the chip's tooltip names
 *                      the earlier figure through it
 *   prevText           what "the window before" was ('the previous hour')
 *   series             the app-wide aggregate, bucket by bucket (windowSeries)
 *   formatVal          the chart tooltip's formatter (defaults to `fmt`)
 *   axisFormat         the chart's y-axis ticks (MiniChart's default when left
 *                      out); a card of milliseconds passes fmtLoadTimeTick, so
 *                      its axis reads in one unit like the full-size charts
 *                      below it ('0 s, 0.5 s, 1 s', never '1.4k')
 *   rating             { status, label, title } — a web vital's rating chip, or
 *                      nothing; the only severity a card carries, and only
 *                      where the figure has a standard to be rated against
 *   overlays, yTop     drawn behind the chart and the axis floor that keeps
 *                      them in view (thresholdBands / bandAxisTop)
 *   whole, ceiling     the chart's axis: counts have no gridline at 0.75, and a
 *                      share that lives near 100% hangs from it (MiniChart)
 *   syncId, win, onFocus   as every chart on the tab
 *   forWindow(w)       the card over another window, by the same derivation
 *                      that gave `value` and `series` for `win`: { value,
 *                      series } and whatever else moves with the window (yTop,
 *                      overlays). It is what the card's Compare draws ("1 day
 *                      ago", ChartModal). Left out, the card can be expanded
 *                      but offers no Compare.
 *   link               { href, onClick, title }: the page about this figure. The
 *                      card's name becomes a link to it; a plain click calls
 *                      `onClick`, a modified one is the browser's
 *   note               a muted line under the figure, for what qualifies it
 *                      ('22.7% of failures')
 *
 * Single-series, so the area is the brand colour, as the service page's other
 * single-series charts are: a series colour says which thing a line is, and
 * there is only one thing here.
 */
export default function SummaryCard({
  title, info, value, prev, fmt, prevText, series, formatVal, axisFormat, rating, overlays, yTop, syncId, win, onFocus, forWindow, link, note, whole, ceiling,
}) {
  const figure = splitFigure(fmt(value))
  const delta = value == null ? null : figureDelta(value, prev, prevText, fmt)
  // The card over any window, for its Expand and Compare: its own props for
  // the page's window, the caller's derivation laid over them for any other.
  // In the modal the chart is sized by the modal, and the figure rides in the
  // panel's head beside the title.
  const own = { value, series, overlays, yTop }
  const other = new WeakMap()
  const at = w => {
    if (w === win) return own
    if (!other.has(w)) other.set(w, { ...own, ...(forWindow(w) ?? {}) })
    return other.get(w)
  }
  const chart = (w, { series: s, overlays: o, yTop: y }) => (
    <MiniChart
      className="chart-host"
      height={null}
      series={s}
      color="var(--brand)"
      formatVal={formatVal ?? fmt}
      axisFormat={axisFormat}
      overlays={o}
      yTop={y}
      whole={whole}
      ceiling={ceiling}
      syncId={syncId}
      win={w}
      onFocus={onFocus}
    />
  )
  const view = {
    win,
    comparable: typeof forWindow === 'function',
    value: w => (at(w).value == null ? null : fmt(at(w).value)),
    render: w => chart(w, at(w)),
  }
  return (
    <div className="chart-card brw-sum-card">
      <div className="clbl">
        <span className="clbl-text">
          {link ? (
            <a
              className="brw-sum-title is-link"
              href={link.href}
              title={link.title ?? title}
              onClick={e => { if (isPlainClick(e)) { e.preventDefault(); link.onClick?.() } }}
            >
              {title}
            </a>
          ) : <span className="brw-sum-title" title={title}>{title}</span>}
          {info && <InfoTip label={`About ${title}`}>{info}</InfoTip>}
        </span>
        <ChartActions title={title} view={view} />
      </div>
      {/* The rating sits on the figure's line, at its right end, rather than in
          the head beside the ⋮: it is a verdict on the figure, and in the head
          'Needs improvement' left 'Largest Contentful Paint (LCP)' too little
          room to show its own abbreviation on a 1280px screen. */}
      <div className="brw-sum-figure">
        <ScoreFigure className="brw-sum-val" value={figure.value || '—'} unit={figure.unit} />
        {delta && <span className="errp-delta" data-dir={delta.dir} title={delta.title}>{delta.label}</span>}
        {rating && <span className={`kpi-chip ${rating.status}`} title={rating.title}>{rating.label}</span>}
      </div>
      {note != null && <div className="brw-sum-note">{note}</div>}
      {chart(win, own)}
    </div>
  )
}
