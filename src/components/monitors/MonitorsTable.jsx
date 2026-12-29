import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Copy, EllipsisVertical, Pause, Pencil, Play, Trash2 } from 'lucide-react'
import { MenuButton } from '@/components/alerts/shared'
import HealthStrip from '@/components/shared/HealthStrip'
import InfoTip from '@/components/shared/InfoTip'
import CellLines from '@/components/shared/CellLines'
import { SortableTable } from '@/components/shared/SortableTable'
import { highlightTerms } from '@/utils/highlight'
import {
  NOW_SEC, blockTitle, formatUptime, heldText, lastIncidentText, locationsText, shortUrl, stampText, stripLabel, uptimeTitle,
} from '@/utils/monitors/model'
import { stepsText } from '@/utils/monitors/script'
import { monitorUrl } from '@/utils/route'
import { statusForMonitor } from '@/utils/status'
import { formatElapsed } from '@/utils/alerts/describe'
import { rangeLabel } from '@/utils/timeRange'
import AppLink from '@/components/shared/AppLink'
import MonitorAlerts from './MonitorAlerts'
import MonitorStateChip from './MonitorStateChip'
import './monitors.css'

const STRIP_HEIGHT = 18
const NO_TERMS = { monitor: [], group: [], url: [] }
const keyOf = r => r.key ?? String(r.id)
const kidsOf = r => r.kids

const STATE_TIP = 'Up: it answered with a status code the monitor accepts, or every step of its script passed. Unhealthy: it answered with another code, or a step failed. Down: it did not answer. Paused: it is not being checked. An address fails once at least half of its locations do.'

function rowActions(row) {
  return [
    row.status === 'PAUSED'
      ? { id: 'resume', label: 'Resume', icon: <Play aria-hidden="true" /> }
      : { id: 'pause', label: 'Pause', icon: <Pause aria-hidden="true" /> },
    { id: 'edit', label: 'Edit', icon: <Pencil aria-hidden="true" /> },
    { id: 'clone', label: 'Clone', icon: <Copy aria-hidden="true" /> },
    { sep: true },
    { id: 'delete', label: 'Delete…', icon: <Trash2 aria-hidden="true" />, danger: true },
  ]
}

function UptimeCell({ r, timeRange }) {
  // Only when it differs: a column of "100% before" under "100%" says nothing.
  const was = r.before.checked > 0 && r.uptimePct != null && formatUptime(r.before.uptimePct) !== formatUptime(r.uptimePct)
  return (
    <CellLines title={uptimeTitle(r.figures, r.before, timeRange)} note={was && `${formatUptime(r.before.uptimePct)} before`}>
      {formatUptime(r.uptimePct)}
    </CellLines>
  )
}

/**
 * Every monitor in its group, the groups worst first and folding in place
 * (docs/monitors/DESIGN.md 3.1): the state now, a strip of the range, and the
 * uptime, last check and last incident a row needs to be judged without opening
 * it. A header orders the groups and, inside each, its monitors. The page owns
 * which groups are open; `selectedId` is the monitor a link names, marked and
 * brought into view once.
 */
export default function MonitorsTable({
  groups, timeRange, expanded, onToggle, onOpen, onAction, onOpenLink, selectedId, terms = NO_TERMS, empty,
}) {
  const rootRef = useRef(null)
  const range = timeRange?.kind === 'absolute' ? 'Selected range' : rangeLabel(timeRange)

  const columns = useMemo(() => [
    {
      key: 'name', label: 'Monitor', align: 'left',
      render: r => (r.kids ? (
        <span className="mon-group">
          <span className="mon-group-name" title={r.name}>{highlightTerms(r.name, terms.group)}</span>
          <span className="mon-group-count">{r.kids.length} monitor{r.kids.length === 1 ? '' : 's'}</span>
        </span>
      ) : (
        <span className="mon-lines">
          <AppLink className="mon-name" href={monitorUrl(r.id)} onOpen={() => onOpen(r)} title={r.name}>
            {highlightTerms(r.name, terms.monitor)}
          </AppLink>
          <span className="mon-url" title={r.requestText}>
            <span aria-hidden="true">{highlightTerms(shortUrl(r.url), terms.url)}{r.steps && `, ${stepsText(r)}`}</span>
            <span className="sr-only">{r.requestText}</span>
          </span>
        </span>
      )),
    },
    {
      key: 'state', label: 'State', align: 'left', sortKey: 'rank',
      info: <InfoTip label="About the states">{STATE_TIP}</InfoTip>,
      render: r => (r.kids ? (
        r.counts.down || r.counts.unhealthy ? (
          <span className="mon-state">
            {['down', 'unhealthy'].map(s => (r.counts[s] ? <MonitorStateChip key={s} state={s} count={r.counts[s]} /> : null))}
          </span>
        ) : <span className="mon-muted">{r.countsText}</span>
      ) : (
        <span className="mon-state" title={r.open ? undefined : `Since ${stampText(r.since)}`}>
          <MonitorStateChip state={r.state} />
          <span className="mon-muted">{heldText(r)}</span>
        </span>
      )),
    },
    {
      key: 'strip', label: range, align: 'left', width: 182, sortable: false,
      render: r => (r.kids ? null : (
        <span className="mon-strip">
          <HealthStrip
            height={STRIP_HEIGHT}
            label={stripLabel(r.name, r.figures, timeRange)}
            blocks={r.strip.blocks.map(b => ({ status: statusForMonitor(b.state), bad: b.bad, quiet: !b.checked, title: blockTitle(b) }))}
          />
        </span>
      )),
    },
    { key: 'uptime', label: 'Uptime', sortKey: 'uptimePct', render: r => <UptimeCell r={r} timeRange={timeRange} /> },
    {
      key: 'locations', label: 'Locations', sortable: false,
      render: r => (r.kids ? null : (
        <span className={r.locationCounts.failing ? undefined : 'mon-muted'} title={r.locationCounts.failing ? 'Open the monitor to see which of them fail' : `Checked from ${r.locationCounts.total} location${r.locationCounts.total === 1 ? '' : 's'}`}>
          {locationsText(r.locationCounts)}
        </span>
      )),
    },
    {
      key: 'lastCheck', label: 'Last check',
      render: r => (r.kids ? null : (
        <span title={r.lastCheck == null ? undefined : stampText(r.lastCheck)}>
          {r.lastCheck == null ? 'Never' : `${formatElapsed(NOW_SEC - r.lastCheck)} ago`}
        </span>
      )),
    },
    {
      key: 'lastIncident', label: 'Last incident', sortKey: 'lastIncidentAt',
      render: r => (r.kids ? null : (
        <span className={r.lastIncident ? undefined : 'mon-muted'} title={r.lastIncident ? `Started ${stampText(r.lastIncident.start)}` : undefined}>
          {lastIncidentText(r.lastIncident)}
        </span>
      )),
    },
    { key: 'alerts', label: 'Alerts', align: 'left', sortable: false, render: r => (r.kids ? null : <MonitorAlerts row={r} onOpenLink={onOpenLink} />) },
    {
      key: 'actions', label: <span className="sr-only">Actions</span>, sortable: false,
      render: r => (r.kids ? null : (
        <MenuButton
          label="Actions" icon={EllipsisVertical} hideLabel chevron={false} className="mon-more"
          items={rowActions(r)} onSelect={id => onAction(id, r)}
          title={`Actions for ${r.name}`} ariaLabel={`Actions for ${r.name}`}
        />
      )),
    },
  ], [range, timeRange, terms, onOpen, onAction, onOpenLink])

  // A link's monitor, brought into view once: scrolling away from it stays scrolled away.
  const shown = useRef(null)
  useEffect(() => {
    if (selectedId == null || shown.current === selectedId) return
    const tr = rootRef.current?.querySelector('tr.selected')
    if (!tr) return
    shown.current = selectedId
    // By hand rather than scrollIntoView, which also moves the page's frame.
    const box = tr.closest('.svc-main')
    if (!box) return
    const [row, view] = [tr.getBoundingClientRect(), box.getBoundingClientRect()]
    if (row.top < view.top || row.bottom > view.bottom) box.scrollTop += row.top - view.top - (view.height - row.height) / 2
  }, [selectedId, expanded])

  const onRowClick = useCallback(r => (r.kids ? onToggle(r.key) : onOpen(r)), [onToggle, onOpen])
  const tree = useMemo(() => ({ childrenOf: kidsOf, expanded, onToggle, sortChildren: true }), [expanded, onToggle])

  return (
    <div ref={rootRef}>
      <SortableTable
        className="mon-table"
        columns={columns}
        rows={groups}
        rowKey={keyOf}
        tree={tree}
        onRowClick={onRowClick}
        selectedKey={selectedId == null ? undefined : String(selectedId)}
        empty={empty}
      />
    </div>
  )
}
