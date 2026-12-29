import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CircleAlert, Download, Power, SlidersHorizontal, Target, Timer } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import EmptyState from '@/components/shared/EmptyState'
import FilterChips from '@/components/shared/FilterChips'
import FilterSelect from '@/components/shared/FilterSelect'
import ViewTabs from '@/components/shared/ViewTabs'
import { viewTabId, viewTabPanelId } from '@/components/shared/viewTabIds'
import { UpdatedAgo } from '@/components/alerts/list/ListStates'
import UndoMessage from '@/components/alerts/shared/UndoMessage'
import { undoNote } from '@/components/alerts/shared/undoNote'
import PeriodCount from '@/components/slo/PeriodCount'
import SloDrawer from '@/components/slo/SloDrawer'
import SloNotice from '@/components/slo/SloNotice'
import SloSegments from '@/components/slo/SloSegments'
import SloTable from '@/components/slo/SloTable'
import SloTargetsDrawer from '@/components/slo/SloTargetsDrawer'
import { useAlerts } from '@/hooks/useAlerts'
import { useKeepFocus } from '@/hooks/useKeepFocus'
import { endpointsOf } from '@/data/endpoints'
import { services } from '@/data/services'
import { burningObjectives, RECORD_START, SLO_NOW, sloCounts, sloCsv, sloTable, sortOn } from '@/data/slo'
import { downloadCsv } from '@/utils/explore/csv'
import { openInPlace } from '@/utils/plainClick'
import { sameSearch } from '@/utils/searchParams'
import { formatLocal } from '@/utils/timeRange'
import { noMatchText, recordText, troubleText, troubleTitle } from '@/utils/slo/sloFormat'
import { SLO_STATES } from '@/utils/slo/sloState'
import { parseSloSearch, SLO_PATH, sloForService, sloSearch, sloUrl } from '@/utils/slo/sloUrl'
import './alerts-view.css'

const TAB_PREFIX = 'slo-tab'
const TABS = [
  {
    id: 'latency', label: 'Latency', Icon: Timer,
    hint: 'Share of requests slower than their target, out of those that did not fail. Budgets run over a rolling 28 days.',
  },
  { id: 'error', label: 'Error', Icon: CircleAlert, hint: 'Share of requests that failed. Budgets run over a rolling 28 days.' },
  { id: 'downtime', label: 'Downtime', Icon: Power, hint: 'Minutes CubeAPM itself was down. Your services and monitors are not counted here.' },
]
const PERIODS = [{ value: 'days', label: 'Days' }, { value: 'weeks', label: 'Weeks' }, { value: 'months', label: 'Months' }]
const ALL = 'all'
const fileDay = sec => formatLocal(sec * 1000, 'yyyy-MM-dd')

/**
 * SLO (docs/slo/DESIGN.md 3): how much of its error budget each service has
 * left, and how each day, week or month went against its target. Production's
 * three tabs, for all services or one service's endpoints, worst first.
 *
 * Everything on screen is in the address (utils/slo/sloUrl.js), the drawers
 * included, and the page holds no copy of it. A tab or a service is a screen of
 * its own and pushes; the rest refine the one you are on and replace. Every
 * figure is as of now, so the app's time range is not shown here and only set,
 * by the period cell that opens an endpoint on its own day.
 */
export default function SloView({ goHome, setTimeRange, setToast, onOpenLink }) {
  const location = useLocation()
  const navigate = useNavigate()
  const alerts = useAlerts()
  const { slos, sloTargets, actions } = alerts
  const config = useMemo(() => ({ slos, sloTargets }), [slos, sloTargets])

  const state = useMemo(() => parseSloSearch(location.search, endpointsOf), [location.search])
  const { tab, last, per, missing } = state
  // Downtime is CubeAPM's own: a service in the address waits there for the
  // other two tabs, and says nothing about this one.
  const scoped = tab === 'downtime' ? '' : state.service
  const filter = tab === 'downtime' ? '' : state.state
  const unknown = !!scoped && !services.some(s => s.id === scoped)

  // A service's name, Show all and the way back to all services go with the
  // table they were in.
  useKeepFocus(() => document.getElementById(viewTabId(TAB_PREFIX, tab)))

  // The address is corrected in place to its one spelling, and only while it is
  // ours: the page can render once more for one App is already leaving to.
  const canonical = sloSearch(state)
  useEffect(() => {
    if (location.pathname.replace(/\/$/, '') !== SLO_PATH) return
    if (missing) setToast(state.service ? `No endpoint called ${missing} on ${state.service}.` : `${missing} was not opened: the address names no service.`)
    if (sameSearch(canonical, location.search) && location.pathname === SLO_PATH) return
    navigate(SLO_PATH + canonical, { replace: true })
  }, [canonical, missing, state.service, location.pathname, location.search, navigate, setToast])

  const update = useCallback((patch, { replace = true } = {}) => {
    const next = sloSearch({ ...state, ...patch })
    if (sameSearch(next, location.search)) return
    navigate(SLO_PATH + next, { replace })
  }, [state, location.search, navigate])
  const toService = useCallback(id => update(sloForService(state, id), { replace: false }), [state, update])

  // ---- what is on screen ----

  const counts = useMemo(() => sloCounts(config), [config])
  const table = useMemo(() => sloTable({ tab, service: unknown ? null : scoped || null, unit: per, count: last, config }), [tab, scoped, unknown, per, last, config])
  const rows = useMemo(() => (filter ? table.rows.filter(r => r.state.id === filter) : table.rows), [table, filter])
  const shown = useMemo(() => ({ ...table, rows }), [table, rows])
  // The picker lists the services as the table does, worst first (rule 3).
  const pick = useMemo(
    () => (tab === 'downtime' ? [] : sloTable({ tab, unit: 'days', count: 0, config }).rows.map(r => r.service)),
    [tab, config],
  )
  const burning = useMemo(() => burningObjectives(config).filter(o => !scoped || o.service === scoped), [config, scoped])

  // A header's sort belongs to the table it was pressed on; another tab or
  // service starts worst first again, and the file with it. Dropped as the
  // table goes, not only passed over, or it would be back with the table.
  const tableKey = `${tab} ${scoped} ${per}`
  const [remembered, setSorted] = useState({ of: tableKey, sort: null })
  const sorted = sortOn(remembered, tableKey)
  if (sorted !== remembered) setSorted(sorted)

  const chips = [
    { id: ALL, label: 'All', count: table.rows.length },
    ...SLO_STATES
      .map(s => ({ ...s, count: table.rows.filter(r => r.state.id === s.id).length }))
      .filter(s => s.id !== 'not-counted' || s.count > 0 || filter === s.id),
  ]

  // ---- ways out ----

  const openEndpoint = ({ service, endpoint }) => onOpenLink({ view: 'service', serviceId: service, subTab: 'detail', endpoint })
  // "Why was Tuesday red" is the endpoint's own page, on Tuesday.
  const openPeriod = (row, period) => {
    if (!row.endpoint) { toService(row.service); return }
    setTimeRange({ kind: 'absolute', from: period.from * 1000, to: period.to * 1000 })
    openEndpoint(row)
  }
  const download = () => {
    const { periods } = shown
    const name = `slo_${tab}_${fileDay(periods[periods.length - 1].from)}_${fileDay(SLO_NOW - 60)}`
    const done = rows.length > 0 && downloadCsv(sloCsv(shown, tab, sorted.sort), name)
    setToast(done ? `Downloaded ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}.` : 'Nothing to download: no rows match.')
  }

  // ---- the two drawers ----

  // Which box the defaults open on: the row whose target was pressed. Of no use
  // to anyone the address is sent to, so it is not in it.
  const [focusOn, setFocusOn] = useState(null)
  const openTargets = (on = null) => { setFocusOn(on); update({ drawer: 'targets', endpoint: '' }) }
  const editTarget = (row) => {
    if (row.endpoint) update({ service: row.service, endpoint: row.endpoint, drawer: '' })
    else openTargets(row.objective === 'downtime' ? 'global-downtimeBudget' : `${row.service}-${tab === 'latency' ? 'slowThreshold' : 'errorBudget'}`)
  }
  // From the defaults, an endpoint's own drawer opens over its service's
  // table, and off Downtime, which has no row for it.
  const editEndpoint = (service, endpoint) => update({ ...sloForService(state, service), tab: tab === 'downtime' ? 'error' : tab, endpoint, drawer: '' })
  const closeDrawer = () => update({ endpoint: '', drawer: '' })
  const undoable = (text, undo) => setToast(<UndoMessage text={text} onUndo={() => setToast(undoNote(undo()))} />)

  const tabs = TABS.map((t) => {
    const trouble = troubleText(counts[t.id])
    return { id: t.id, label: t.label, Icon: t.Icon, count: trouble && <span title={troubleTitle(counts[t.id], t.id)}>{trouble}</span> }
  })
  const meta = TABS.find(t => t.id === tab)

  return (
    <>
      <PageBar
        showTime={false}
        onRefresh={alerts.refresh}
        actions={(
          <>
            <UpdatedAgo updatedAt={alerts.updatedAt} />
            <button type="button" className="hbtn" onClick={() => openTargets()}><SlidersHorizontal aria-hidden="true" />Default targets</button>
          </>
        )}
      >
        <a href="/" onClick={openInPlace(goHome)}>CubeAPM</a>
        <span className="sep">/</span>
        {scoped ? (
          <>
            <a href={sloUrl(sloForService(state, ''))} onClick={openInPlace(() => toService(''))}>SLO</a>
            <span className="sep">/</span>
            <span className="current">{scoped}</span>
          </>
        ) : <span className="current">SLO</span>}
      </PageBar>
      <div className="card-tab-strip alr-tab-strip">
        <ViewTabs tabs={tabs} active={tab} onSelect={id => update({ tab: id }, { replace: false })} ariaLabel="Service level objectives" idPrefix={TAB_PREFIX} />
      </div>
      <div id={viewTabPanelId(TAB_PREFIX)} role="tabpanel" aria-labelledby={viewTabId(TAB_PREFIX, tab)} className="svc-main slo-page">
        <SloNotice items={burning} onEndpoint={openEndpoint} />
        {unknown ? (
          <EmptyState
            icon={Target}
            title={<>No service called <code>{scoped}</code></>}
            description="It may have been renamed, or it has never reported."
            action={<button type="button" className="hbtn" onClick={() => toService('')}>Show all services</button>}
          />
        ) : (
          <>
            <div className="slo-toolbar">
              {tab !== 'downtime' && (
                <>
                  <FilterSelect label="Service" value={scoped} options={pick} onSelect={toService} placeholder="All services" clearLabel="All services" className="slo-service" />
                  <FilterChips ariaLabel="State" options={chips} active={filter || ALL} onChange={id => update({ state: id === ALL ? '' : id })} />
                </>
              )}
              <div className="slo-toolbar-end">
                <span className="slo-last">
                  <span aria-hidden="true">Last</span>
                  <PeriodCount value={last} onChange={n => update({ last: n })} />
                  <SloSegments label="Period" options={PERIODS} value={per} onChange={value => update({ per: value })} />
                </span>
                <button type="button" className="hbtn" onClick={download}><Download aria-hidden="true" />Download CSV</button>
              </div>
            </div>
            <p className="slo-hint">{meta.hint}</p>
            <section className="panel slo-panel" aria-label={scoped ? `${scoped}'s endpoints` : tab === 'downtime' ? 'CubeAPM' : 'Services'}>
              <SloTable
                key={tableKey}
                table={shown}
                tab={tab}
                unit={per}
                scoped={!!scoped}
                serviceHref={id => sloUrl(sloForService(state, id))}
                onService={toService}
                onEndpoint={openEndpoint}
                onTarget={editTarget}
                onCell={openPeriod}
                onSort={next => setSorted({ of: tableKey, sort: next })}
                empty={filter && (
                  <span className="slo-none">
                    {noMatchText({ state: filter, tab, service: scoped })}
                    <button type="button" className="hbtn" onClick={() => update({ state: '' })}>Show all</button>
                  </span>
                )}
              />
            </section>
            {table.missing > 0 && <p className="slo-hint">{recordText({ missing: table.missing, asked: last, unit: per, recordStart: RECORD_START })}</p>}
          </>
        )}
      </div>
      {state.endpoint ? (
        <SloDrawer
          key={`${state.service} ${state.endpoint}`}
          service={state.service}
          endpoint={state.endpoint}
          alerts={alerts}
          onClose={closeDrawer}
          onSaved={undoable}
        />
      ) : state.drawer === 'targets' && (
        <SloTargetsDrawer
          config={config}
          focusOn={focusOn}
          onSave={(list, opened) => actions.saveSloTargets(list, opened)}
          onSaved={undoable}
          onEndpoint={editEndpoint}
          onClose={closeDrawer}
        />
      )}
    </>
  )
}
