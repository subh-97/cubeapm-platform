import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Bot, Compass, Plus } from 'lucide-react'
import { MAIN_CONTENT_ID } from '@/components/layout/MainRegion'
import PageBar from '@/components/layout/PageBar'
import EmptyState from '@/components/shared/EmptyState'
import SearchCount from '@/components/shared/SearchCount'
import TableQuerySearch from '@/components/TableQuerySearch'
import { StaleLine, UpdatedAgo } from '@/components/alerts/list/ListStates'
import AppLink from '@/components/shared/AppLink'
import DeleteMonitorDialog from '@/components/monitors/DeleteMonitorDialog'
import MonitorLegend from '@/components/monitors/MonitorLegend'
import MonitorsTable from '@/components/monitors/MonitorsTable'
import { useMonitorActions } from '@/components/monitors/useMonitorActions'
import { useMonitorsAddress } from '@/components/monitors/useMonitorsAddress'
import { useMonitors } from '@/hooks/useMonitors'
import {
  EXPLORE_ALL, MONITOR_FIELDS, allCountsText, groupFailed, intervalsText, monitorGroups, stateSearch,
} from '@/utils/monitors/model'
import { CHECK_SEC } from '@/data/monitors'
import { monitorsSearch, parseMonitorsSearch } from '@/utils/monitorsUrl'
import { MONITORS_URL, MONITOR_NEW_URL, monitorUrl } from '@/utils/route'
import { highlightsFor, matchesPod, parsePodQuery } from '@/utils/tableQuery'
import { rangeLabel } from '@/utils/timeRange'
import '@/components/alerts/list/alerts-list.css'
import '@/components/monitors/monitors.css'
import './alerts-view.css'

const PLACEHOLDER = 'Search monitor, group, url or state ( eg. state:down AND group:abc )'
const NO_CHOICES = {}

// A keyboard shortcut is the page's only when focus is not somewhere that types.
const typing = el => !!el && (el.isContentEditable || ['TEXTAREA', 'SELECT', 'INPUT'].includes(el.tagName))

/**
 * Monitors, the list (docs/monitors/DESIGN.md 3.1): every monitor in its group,
 * worst first, with the figures that say what kind of failure it is and since
 * when.
 *
 * Production's list is folded groups in alphabetical order with plain counts,
 * so its answer to "is anything down" is several clicks away. The state here is
 * always now's; the strip, uptime and incidents are the range's.
 *
 * The search and a link's monitor live in the address (utils/monitorsUrl.js);
 * which groups are open is the page's, kept across refreshes and ranges.
 */
export default function MonitorsView({ goHome, timeRange, setTimeRange, setToast, onOpenLink }) {
  const location = useLocation()
  const navigate = useNavigate()
  const url = useMemo(() => parseMonitorsSearch(location.search), [location.search])
  const { q, monitorId } = url
  useMonitorsAddress({ path: MONITORS_URL, canonical: monitorsSearch(url), setTimeRange })

  const { rows, span, actions, refresh, updatedAt, stale } = useMonitors(timeRange)
  const here = MONITORS_URL + location.search
  const act = useMonitorActions({ actions, setToast, from: here })
  const [autoRefresh, setAutoRefresh] = useState(0)
  const [deleting, setDeleting] = useState(null)

  // ---- the search ----

  const node = useMemo(() => {
    const parsed = parsePodQuery(q, MONITOR_FIELDS)
    return parsed.ok ? parsed.node : null
  }, [q])
  const kept = useMemo(() => (node ? rows.filter(r => matchesPod(node, r, MONITOR_FIELDS)) : rows), [rows, node])
  const terms = useMemo(() => highlightsFor(node, MONITOR_FIELDS), [node])
  // A group kept for one of its monitors has that one's figures, not the group's.
  const groups = useMemo(() => monitorGroups(kept), [kept])

  // The field owns its draft, so it starts again when the search changes from
  // outside it (Back, a crumb): `fieldText` is what it last said.
  const [searchEpoch, setSearchEpoch] = useState(0)
  const fieldText = useRef(q)
  useEffect(() => {
    if (q === fieldText.current) return
    fieldText.current = q
    setSearchEpoch(n => n + 1)
  }, [q])
  const applySearch = useCallback((text) => {
    const next = String(text ?? '').trim()
    fieldText.current = next
    // Typing asks a new question, so the monitor a link named is let go.
    if (next !== q) navigate({ search: monitorsSearch({ q: next }) }, { replace: true })
  }, [q, navigate])

  // ---- which groups are open ----

  // What the reader opened or folded, by group; the rest open on their own when
  // something in them is failing or failed in the range. A search opens every
  // group it keeps and has folds of its own, so clearing it gives back the list
  // as it was.
  const [chosen, setChosen] = useState(NO_CHOICES)
  const [searchFolds, setSearchFolds] = useState({ q: '', folds: NO_CHOICES })
  const folds = searchFolds.q === q ? searchFolds.folds : NO_CHOICES
  const expanded = useMemo(() => {
    if (node) return new Set(groups.filter(g => folds[g.key] !== false).map(g => g.key))
    const quiet = !groups.some(groupFailed)
    return new Set(groups.filter((g, i) => (
      chosen[g.key] ?? (groupFailed(g) || (quiet && i === 0) || g.kids.some(k => String(k.id) === monitorId))
    )).map(g => g.key))
  }, [groups, node, folds, chosen, monitorId])
  const toggle = useCallback((key) => {
    const open = !expanded.has(key)
    if (node) setSearchFolds({ q, folds: { ...folds, [key]: open } })
    else setChosen(c => ({ ...c, [key]: open }))
  }, [expanded, node, q, folds])

  // ---- where things go ----

  // Each is told where it was opened from, so it can come back here.
  const open = useCallback(row => navigate(monitorUrl(row.id), { state: { from: here } }), [navigate, here])
  const create = useCallback(() => navigate(MONITOR_NEW_URL, { state: { from: here } }), [navigate, here])
  const onAction = useCallback((id, row) => (id === 'delete' ? setDeleting(row) : act[id](row)), [act])
  const panelRef = useRef(null)
  const remove = () => {
    act.remove(deleting)
    setDeleting(null)
    // The row that had focus is gone with its monitor; the list takes it, or
    // the page once the last monitor has gone.
    requestAnimationFrame(() => (panelRef.current ?? document.getElementById(MAIN_CONTENT_ID))?.focus({ preventScroll: true }))
  }

  // / searches, n starts a new monitor, as on Alerts.
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(document.activeElement)) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      if (e.key === '/') {
        const input = panelRef.current?.querySelector('.pod-search-wrap input')
        if (!input) return
        e.preventDefault()
        input.focus()
      } else if (e.key === 'n' && !e.shiftKey) {
        e.preventDefault()
        create()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [create])

  const tryState = kept.length ? null : stateSearch(q, rows)

  const newButton = (
    <button type="button" className="hbtn small primary" onClick={create}>
      <Plus aria-hidden="true" />New monitor
    </button>
  )

  return (
    <>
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
        <span className="current">Monitors</span>
      </PageBar>
      <div className="svc-main">
        {rows.length === 0 ? (
          <EmptyState
            icon={Bot}
            title="No monitors yet"
            description={`A monitor requests one address every ${CHECK_SEC} seconds and says whether it answered with the status code you expect, or runs a script in a browser and says which step failed.`}
            action={newButton}
          />
        ) : (
          <>
            <StaleLine stale={stale} onRetry={refresh} />
            <section className="panel mon-panel" ref={panelRef} tabIndex={-1} aria-label="Monitors">
              <div className="panel-head is-stacked">
                <div className="panel-head-row">
                  <div className="mon-head-words">
                    <span>Monitors</span>
                    <span className="hint">{allCountsText(rows)} · {intervalsText(rows)}</span>
                  </div>
                  <div className="panel-head-right">
                    <button type="button" className="hbtn small" title="Open every monitor's result in Explore" onClick={() => onOpenLink?.(EXPLORE_ALL)}>
                      <Compass aria-hidden="true" />Explore
                    </button>
                    {newButton}
                  </div>
                </div>
                {!span.endsNow && (
                  <p className="hint mon-past">State is as of now. The strip, uptime and incidents cover {rangeLabel(timeRange)}.</p>
                )}
                <TableQuerySearch
                  key={searchEpoch}
                  defaultValue={q}
                  fields={MONITOR_FIELDS}
                  placeholder={PLACEHOLDER}
                  onApply={applySearch}
                  status={<SearchCount active={!!node} shown={kept.length} total={rows.length} noun="monitors" />}
                />
              </div>
              <MonitorsTable
                groups={groups}
                timeRange={timeRange}
                expanded={expanded}
                onToggle={toggle}
                onOpen={open}
                onAction={onAction}
                onOpenLink={onOpenLink}
                selectedId={monitorId || null}
                terms={terms}
                empty={`No monitor matches “${q}”.${tryState ? ` Try ${tryState}.` : ''}`}
              />
              <div className="mon-panel-foot"><MonitorLegend detail /></div>
            </section>
          </>
        )}
      </div>
      {deleting && <DeleteMonitorDialog row={deleting} onConfirm={remove} onCancel={() => setDeleting(null)} />}
    </>
  )
}
