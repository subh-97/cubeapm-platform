import { useCallback, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import PageBar from '@/components/layout/PageBar'
import KpiCardRow from '@/components/shared/KpiCardRow'
import { StaleLine, UpdatedAgo } from '@/components/alerts/list/ListStates'
import RuleBanner from '@/components/alerts/rule/RuleBanner'
import AppLink from '@/components/shared/AppLink'
import DeleteMonitorDialog from '@/components/monitors/DeleteMonitorDialog'
import MonitorChecks from '@/components/monitors/MonitorChecks'
import MonitorDetails from '@/components/monitors/MonitorDetails'
import MonitorHead from '@/components/monitors/MonitorHead'
import MonitorIncidents from '@/components/monitors/MonitorIncidents'
import MonitorNotFound from '@/components/monitors/MonitorNotFound'
import { useMonitorActions } from '@/components/monitors/useMonitorActions'
import { useMonitorsAddress } from '@/components/monitors/useMonitorsAddress'
import { useMonitors } from '@/hooks/useMonitors'
import { CHECK_SEC } from '@/data/monitors'
import {
  NOW_SEC, bannerSentence, fixedFigures, formatUptime, heldText, monitorHandoffs, stampText, totalsText, whenText,
} from '@/utils/monitors/model'
import { formatElapsed } from '@/utils/alerts/describe'
import { copyText } from '@/utils/clipboard'
import { isMonitorsList } from '@/utils/monitorsUrl'
import { MONITORS_URL, monitorUrl } from '@/utils/route'
import { statusForMonitor } from '@/utils/status'
import '@/components/alerts/list/alerts-list.css'
import '@/components/alerts/rule/alert-rule.css'
import '@/components/monitors/monitors.css'
import './alerts-view.css'

/**
 * One monitor's page, /synthetic/:id (docs/monitors/DESIGN.md 3.2): what state
 * it is in and since when, who is told, where to look next, and how it has
 * behaved over the range. The frame is an alert rule's page: the same head,
 * banner and detail list.
 *
 * A check records pass or fail and nothing else, so the page never says why one
 * failed; it says what answers at the address and hands over to what that
 * recorded.
 */
export default function MonitorView({ monitorId, goHome, timeRange, setTimeRange, setToast, onOpenLink }) {
  const navigate = useNavigate()
  const { state: arrival } = useLocation()
  const path = monitorUrl(monitorId)
  useMonitorsAddress({ path, setTimeRange })
  const { byId, actions, refresh, updatedAt, stale } = useMonitors(timeRange)
  // The monitor as it was when it was deleted here, drawn until Back has landed.
  const [gone, setGone] = useState(null)
  const row = byId(monitorId) ?? gone
  const act = useMonitorActions({ actions, setToast, from: path })
  const [autoRefresh, setAutoRefresh] = useState(0)
  const [deleting, setDeleting] = useState(false)

  const onAction = useCallback((id) => {
    if (id === 'delete') setDeleting(true)
    else if (id === 'copyLink') copyText(window.location.origin + path).then(ok => setToast?.(ok ? 'Link copied.' : 'Couldn\'t copy the link.'))
    else act[id](row)
  }, [act, row, path, setToast])

  const follow = useCallback((h) => {
    const { link, range } = h.follow()
    if (range) setTimeRange(range)
    onOpenLink?.(link)
  }, [setTimeRange, onOpenLink])

  const remove = () => {
    setDeleting(false)
    if (!act.remove(row)) return
    // Back to the list this page was opened from, as the reader left it, rather
    // than on to a second one. From anywhere else the list takes this page's
    // place: Back should not lead to a monitor that is gone.
    if (isMonitorsList(arrival?.from)) {
      setGone(row)
      navigate(-1)
    } else navigate(MONITORS_URL, { replace: true })
  }

  const bar = (
    <PageBar
      timeRange={timeRange}
      setTimeRange={setTimeRange}
      onRefresh={refresh}
      actions={<UpdatedAgo updatedAt={updatedAt} />}
      autoRefresh={autoRefresh}
      onAutoRefreshChange={setAutoRefresh}
    >
      <AppLink href="/" onOpen={goHome}>CubeAPM</AppLink>
      <span className="sep">/</span>
      <AppLink href={MONITORS_URL} onOpen={() => navigate(MONITORS_URL)}>Monitors</AppLink>
      <span className="sep">/</span>
      <span className="current">{row ? row.name : 'Not found'}</span>
    </PageBar>
  )

  if (!row) {
    return (
      <>
        {bar}
        <div className="svc-main"><MonitorNotFound id={monitorId} onBack={() => navigate(MONITORS_URL)} /></div>
      </>
    )
  }

  return (
    <div className="mon-page">
      {bar}
      <div className="svc-main">
        <MonitorHead row={row} onAction={onAction} onOpenLink={onOpenLink} />
        <StaleLine stale={stale} onRetry={refresh} />
        <RuleBanner
          sentence={bannerSentence(row)}
          severity={statusForMonitor(row.state)}
          handoffs={monitorHandoffs(row)}
          onHandoff={follow}
        />
        <KpiCardRow cards={cardsOf(row)} />
        <MonitorChecks row={row} timeRange={timeRange} setTimeRange={setTimeRange} />
        <div className="mon-columns">
          <MonitorIncidents row={row} timeRange={timeRange} />
          <MonitorDetails row={row} onOpenLink={onOpenLink} />
        </div>
      </div>
      {deleting && <DeleteMonitorDialog row={row} onConfirm={remove} onCancel={() => setDeleting(false)} />}
    </div>
  )
}

// The four cards. Only the state carries a severity: there is no target an
// uptime could miss, so 99.79% is a figure and not a warning.
function cardsOf(row) {
  const paused = row.state === 'paused'
  return [
    {
      lbl: 'Current status', val: row.stateWord, status: statusForMonitor(row.state), menu: false,
      change: row.open ? 'for over 90 days' : `for ${heldText(row)}, since ${whenText(row.since)}`,
      title: row.open ? undefined : `Since ${stampText(row.since)}`,
    },
    {
      lbl: 'Last check', val: row.lastCheck == null ? 'Never' : `${formatElapsed(NOW_SEC - row.lastCheck)} ago`, status: 'neutral', menu: false,
      change: paused ? `Paused since ${whenText(row.since)}` : `Checked every ${CHECK_SEC}s`,
      title: row.lastCheck == null ? undefined : `Last checked ${stampText(row.lastCheck)}`,
    },
    uptimeCard(row, 'Last 24 hours', 1, 'the 24 hours before'),
    uptimeCard(row, 'Last 7 days', 7, 'the 7 days before'),
  ]
}

function uptimeCard(row, lbl, days, prev) {
  const { figures, before } = fixedFigures(row.monitor, days)
  const change = totalsText(figures)
  const title = [
    change,
    before.checked > 0 && `${formatUptime(before.uptimePct)} in ${prev}`,
    figures.checked > 0 && figures.unchecked > 0 && 'Time that was not checked is left out of uptime',
  ].filter(Boolean).join('. ')
  return {
    lbl, val: formatUptime(figures.uptimePct).replace('%', ''), unit: figures.checked ? '%' : undefined,
    status: 'neutral', menu: false, change, title: `${title}.`,
  }
}
