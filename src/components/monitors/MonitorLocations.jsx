import { useCallback, useId, useMemo, useState } from 'react'
import LegendLineChart from '@/components/charts/LegendLineChart'
import { fmtLoadTime } from '@/components/charts/chartDefaults'
import CellLines from '@/components/shared/CellLines'
import HealthStrip from '@/components/shared/HealthStrip'
import InfoTip from '@/components/shared/InfoTip'
import { CellBar, SortableTable } from '@/components/shared/SortableTable'
import { resolveWindow } from '@/data/timeWindow'
import { NOW_SEC, blockTitle, formatUptime, heldText, stampText, stripLabel, uptimeTitle } from '@/utils/monitors/model'
import { locationColor, locationGroups, locationLines, locationsNote, regionText, waitTick, waitTitle } from '@/utils/monitors/locations'
import { formatElapsed } from '@/utils/alerts/describe'
import { statusForMonitor } from '@/utils/status'
import { rangeLabel } from '@/utils/timeRange'
import MonitorStateChip from './MonitorStateChip'

const keyOf = r => r.key
const kidsOf = r => r.kids
const STRIP_HEIGHT = 14

/**
 * An address as each location sees it: which fail, how long the others wait,
 * and when it was not so. By region, the worst first, so a failure that is one
 * place's own reads as that before anybody opens the alert. Ours, not the
 * product's (docs/decisions/monitors-page.md).
 *
 * The chart beside the table is keyed by it: a name's colour is its line's, and
 * pressing one leaves that line alone.
 */
export default function MonitorLocations({ row, timeRange, setTimeRange }) {
  const { monitor, locationCounts: { failing } } = row
  const titleId = useId()
  const groups = useMemo(() => locationGroups(row), [row])
  const kids = useMemo(() => groups.flatMap(g => g.kids), [groups])
  const note = locationsNote(row, groups)

  const [folded, setFolded] = useState(() => new Set())
  const expanded = useMemo(() => new Set(groups.map(keyOf).filter(k => !folded.has(k))), [groups, folded])
  const toggle = useCallback(key => setFolded((f) => {
    const next = new Set(f)
    if (!next.delete(key)) next.add(key)
    return next
  }), [])
  const tree = useMemo(() => ({ childrenOf: kidsOf, expanded, onToggle: toggle, sortChildren: true }), [expanded, toggle])

  const [alone, setAlone] = useState(null)
  const win = useMemo(() => resolveWindow(timeRange), [timeRange])
  const lines = useMemo(() => locationLines(monitor, win), [monitor, win])
  const linesAt = useCallback(w => locationLines(monitor, w), [monitor])
  // As tall as the table beside it when every region is open, near enough.
  const plotHeight = Math.min(380, Math.max(200, 40 * groups.length + 33 * kids.length - 32))
  const colorFor = useCallback(i => locationColor(lines.eps[i]?.id), [lines])

  const columns = useMemo(() => {
    const most = Math.max(1, ...kids.map(k => k.ms ?? 0))
    const range = timeRange?.kind === 'absolute' ? 'Selected range' : rangeLabel(timeRange)
    return [
      {
        key: 'name', label: 'Location', align: 'left',
        render: r => (r.kids ? <span className="mon-group-name">{r.name}</span> : (
          <button
            type="button"
            className={`mon-place${alone === r.name ? ' is-on' : ''}`}
            aria-pressed={alone === r.name}
            title={alone === r.name ? 'Show every location on the chart' : `Show only ${r.name} on the chart`}
            onClick={() => setAlone(a => (a === r.name ? null : r.name))}
          >
            <span className="mon-place-swatch" style={{ background: locationColor(r.id) }} aria-hidden="true" />{r.name}
          </button>
        )),
      },
      {
        key: 'state', label: 'State', align: 'left', sortKey: 'rank',
        render: r => (r.kids ? <span className={r.failing ? undefined : 'mon-muted'}>{regionText(r)}</span> : (
          <span className="mon-state" title={r.open ? undefined : `Since ${stampText(r.since)}`}>
            <MonitorStateChip state={r.state} />
            <span className="mon-muted">{heldText(r)}</span>
          </span>
        )),
      },
      {
        key: 'ms', label: 'Response time',
        info: <InfoTip label="About the response time">The usual wait for an answer, half of the checks being faster: the distance to the address and the time it took to answer. A region has the average of its locations. A check that got no answer has no time.</InfoTip>,
        render: r => {
          if (r.ms == null) return <span className="mon-muted" title={waitTitle(r, timeRange)}>—</span>
          if (!r.kids) return <span title={waitTitle(r, timeRange)}><CellBar fill={(r.ms / most) * 100}>{fmtLoadTime(r.ms)}</CellBar></span>
          return (
            <CellLines title={waitTitle(r, timeRange)} note={r.kids.length > 1 && `up to ${fmtLoadTime(r.slowest.ms)}`}>{fmtLoadTime(r.ms)}</CellLines>
          )
        },
      },
      {
        key: 'uptime', label: 'Uptime', sortKey: 'uptimePct',
        render: r => <span title={r.kids ? undefined : uptimeTitle(r.figures, r.before, timeRange)}>{formatUptime(r.uptimePct)}</span>,
      },
      {
        key: 'strip', label: range, align: 'left', width: 118, sortable: false,
        render: r => (r.kids ? null : (
          <span className="mon-place-strip">
            <HealthStrip
              height={STRIP_HEIGHT}
              label={stripLabel(r.name, r.figures, timeRange)}
              blocks={r.strip.blocks.map(b => ({ status: statusForMonitor(b.state), bad: b.bad, quiet: !b.checked, title: blockTitle(b) }))}
            />
          </span>
        )),
      },
      {
        key: 'lastCheck', label: 'Last check', sortable: false,
        render: r => (r.kids ? null : <span title={r.lastCheck == null ? undefined : stampText(r.lastCheck)}>{r.lastCheck == null ? 'Never' : `${formatElapsed(NOW_SEC - r.lastCheck)} ago`}</span>),
      },
    ]
  }, [kids, timeRange, alone])

  return (
    <section className="panel mon-locations" aria-labelledby={titleId}>
      <div className="panel-head">
        <div className="mon-head-words">
          <span id={titleId}>Locations</span>
          <span className="hint">checked from {kids.length === 1 ? 'one place' : `${kids.length} places`}{failing > 0 && `, ${failing} failing`}</span>
        </div>
      </div>
      {note && <p className="mon-note"><strong>{note.lead}</strong> {note.rule}</p>}
      <div className="mon-locations-body">
        <SortableTable className="mon-table mon-places" columns={columns} rows={groups} rowKey={keyOf} tree={tree} />
        <div className="mon-locations-chart">
          <LegendLineChart
            title="Response time by location"
            eps={lines.eps}
            epSeries={lines.epSeries}
            forWindow={linesAt}
            win={win}
            onFocus={setTimeRange}
            dataKey="ms"
            labelKey="name"
            colorFor={colorFor}
            fmtFn={fmtLoadTime}
            axisFormat={waitTick}
            noun="locations"
            legendSearch={false}
            selected={alone}
            onSelect={setAlone}
            hideLegend
            height={plotHeight}
          />
        </div>
      </div>
    </section>
  )
}
