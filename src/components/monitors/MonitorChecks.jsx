import { useCallback, useMemo } from 'react'
import { MIN_FOCUS_MS } from '@/components/charts/useTimeFocus'
import HealthStrip from '@/components/shared/HealthStrip'
import { MONITORS_NOW } from '@/data/monitors'
import { blockTitle, formatUptime, stampText, stripLabel, totalsText, uptimeTitle, whenText } from '@/utils/monitors/model'
import { previousPeriodText } from '@/utils/errorsPage'
import { statusForMonitor } from '@/utils/status'
import { rangeLabel, zoomRange } from '@/utils/timeRange'
import MonitorLegend from './MonitorLegend'

/**
 * A monitor's checks over the range (docs/monitors/DESIGN.md 3.2): the strip,
 * its uptime against the period before, and how long it failed, each kind of
 * failure apart. A drag across the strip makes that span the page's range, by
 * the same floor and the same "never past now" as Home's health history.
 */
export default function MonitorChecks({ row, timeRange, setTimeRange }) {
  const { strip: { blocks }, span, figures, before } = row
  const drawn = useMemo(() => blocks.map(b => ({ status: statusForMonitor(b.state), bad: b.bad, quiet: !b.checked, title: blockTitle(b) })), [blocks])
  const spanAt = useCallback(i => ({ from: blocks[i].from * 1000, to: blocks[i].to * 1000 }), [blocks])
  const onPick = useCallback(({ from, to }) => {
    const next = zoomRange(from, to, { minSpanMs: MIN_FOCUS_MS, notAfterMs: MONITORS_NOW * 1000 })
    if (next) setTimeRange?.(next)
  }, [setTimeRange])

  const prev = previousPeriodText(timeRange)
  const ticks = [span.from, (span.from + span.to) / 2, span.to]
  return (
    <section className="panel mon-checks" aria-labelledby="mon-checks-title">
      <div className="panel-head">
        <div className="mon-head-words">
          <span id="mon-checks-title">Checks</span>
          <span className="hint">{rangeLabel(timeRange)} · drag across to focus that span</span>
        </div>
        {/* With nothing checked there is no figure to give: the line under the strip says so. */}
        {figures.checked > 0 && (
          <div className="mon-uptime" title={uptimeTitle(figures, before, timeRange)}>
            <strong>{formatUptime(figures.uptimePct)}</strong> uptime
            <span className="mon-muted">
              {' · '}{before.checked ? `${formatUptime(before.uptimePct)} in ${prev}` : `not checked in ${prev}`}
            </span>
          </div>
        )}
      </div>
      <div className="mon-checks-body">
        <HealthStrip blocks={drawn} spanAt={spanAt} onPick={onPick} label={stripLabel(row.name, figures, timeRange)} />
        <div className="mon-ticks" aria-hidden="true">
          {ticks.map(t => <span key={t} title={stampText(t)}>{whenText(t)}</span>)}
        </div>
        <div className="mon-checks-foot">
          <span title={figures.unchecked > 0 ? 'Time that was not checked is left out of uptime.' : undefined}>{totalsText(figures)}</span>
          <MonitorLegend />
        </div>
      </div>
    </section>
  )
}
