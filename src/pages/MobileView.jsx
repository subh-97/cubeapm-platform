import { useState, useMemo, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Bug, Cpu, Globe, Hourglass, LayoutDashboard, Smartphone, Tag, Zap } from 'lucide-react'
import { resolveWindow } from '@/data/timeWindow'
import { mobileAppsForWindow, mobileEndpointFor, mobileScope, mobileSummaryForWindow } from '@/data/mobile'
import { MOBILE_PATH, MOBILE_TABS, mobileOnTab, mobileUrl, parseMobileSearch } from '@/utils/mobileUrl'
import { sameSearch } from '@/utils/searchParams'
import { rangeOfTime } from '@/utils/urlParams'
import { previousPeriodText } from '@/utils/errorsPage'
import { copyText } from '@/utils/clipboard'
import { isPlainClick } from '@/utils/plainClick'
import { useKeepFocus } from '@/hooks/useKeepFocus'
import PageBar from '@/components/layout/PageBar'
import ServicePicker from '@/components/ServicePicker'
import EmptyState from '@/components/shared/EmptyState'
import ViewTabs from '@/components/shared/ViewTabs'
import { viewTabId, viewTabPanelId } from '@/components/shared/viewTabIds'
import { CardActionContext } from '@/components/CardMenu'
import AnrTab from '@/components/mobile/AnrTab'
import CrashesTab from '@/components/mobile/CrashesTab'
import ExternalTab from '@/components/mobile/ExternalTab'
import FatalDetail from '@/components/mobile/FatalDetail'
import MobileErrorsTab from '@/components/mobile/MobileErrorsTab'
import MobileFilters from '@/components/mobile/MobileFilters'
import OverviewTab from '@/components/mobile/OverviewTab'
import PhonesTab from '@/components/mobile/PhonesTab'
import { droppedText } from '@/components/mobile/mobileLabels'
import '@/components/browser/browser.css'
import '@/components/mobile/mobile.css'

// Which tabs there are, and their order, is MOBILE_TABS in utils/mobileUrl: the
// list a ?tab= is checked against. The labels are production's.
const TAB_META = {
  overview: { label: 'Overview', Icon: LayoutDashboard, Body: OverviewTab },
  external: { label: 'External', Icon: Globe, Body: ExternalTab },
  crashes: { label: 'Crashes', Icon: Zap, Body: CrashesTab },
  errors: { label: 'Errors', Icon: Bug, Body: MobileErrorsTab },
  anr: { label: 'ANR', Icon: Hourglass, Body: AnrTab },
  devices: { label: 'Devices', Icon: Smartphone, Body: PhonesTab },
  os: { label: 'OS', Icon: Cpu, Body: PhonesTab },
  'release-versions': { label: 'Release Versions', Icon: Tag, Body: PhonesTab },
}
const TAB_STRIP = MOBILE_TABS.map(id => ({ id, label: TAB_META[id].label, Icon: TAB_META[id].Icon }))
const tabLabel = id => TAB_META[id].label
const TAB_ID_PREFIX = 'mob'
const PANEL_ID = viewTabPanelId(TAB_ID_PREFIX)

// How long a refresh dims the tab, as Browser's does: the figures are read at
// once here, and without it the button would seem to do nothing.
const REFRESH_MS = 280
// How long after the last key a search goes into the address.
const SEARCH_MS = 300

// Production's older link to a path names no host: `tab=detail&endpoint=...`.
const sectionFor = (service, path) => {
  const endpoint = mobileEndpointFor(path)
  return endpoint && `HTTP ${endpoint}`
}

/**
 * Mobile: what the phones running the shop's app saw of it - crashes, freezes,
 * the requests it made and the ones that failed, by device, OS and release
 * (docs/mobile/DESIGN.md).
 *
 * The frame is Browser's and the service page's. Everything on screen is in the
 * address, in production's own keys (utils/mobileUrl.js) and nowhere else, so
 * Back, a reload and a link out of production land on the same screen. Opening
 * something - a tab, a crash, a picked row - is a step Back undoes, so it
 * pushes; narrowing or rearranging what is open replaces.
 *
 *   goHome       opens Home, for the crumb
 *   timeRange, setTimeRange
 *                the app's range
 *   setToast     App's toast
 *   onOpenLink   App's openLink
 *   onOpenTrace  App's openTraceFrom(id, origin): the origin makes the trace be
 *                looked up among the phones' requests, and its crumb lead back
 */
export default function MobileView({ goHome, timeRange, setTimeRange, setToast, onOpenLink, onOpenTrace }) {
  const location = useLocation()
  const navigate = useNavigate()

  const win = useMemo(() => resolveWindow(timeRange), [timeRange])
  const apps = useMemo(() => mobileAppsForWindow(win), [win])
  const appIds = useMemo(() => apps.map(a => a.id), [apps])

  // ---- the URL is the state ----

  const { state, dropped } = useMemo(
    () => parseMobileSearch(location.search, appIds, sectionFor), [location.search, appIds],
  )
  const { tab } = state
  const fatalId = state.crash_location || state.anr_description

  // A link's time range is applied before the first paint, once: after that
  // the range is the app's, and the correcting write below drops the key.
  const [initialTime] = useState(() => (location.pathname === MOBILE_PATH ? state.time : null))
  const hydrated = useRef(false)
  useLayoutEffect(() => {
    if (hydrated.current) return
    hydrated.current = true
    if (initialTime) setTimeRange(rangeOfTime(initialTime))
  }, [initialTime, setTimeRange])

  // What the link filtered by and this page cannot, said before the address is
  // corrected below: the corrected one drops nothing, so it is said once.
  useEffect(() => {
    if (!dropped || location.pathname !== MOBILE_PATH) return
    setToast?.(
      <span>
        {droppedText(dropped)}
        {dropped.filters.length > 0 && (
          <button
            type="button" className="mob-toast-btn"
            onClick={() => { setToast(null); onOpenLink?.({ view: 'mtraces', filters: dropped.filters }) }}
          >
            Open in Mobile Traces
          </button>
        )}
      </span>,
    )
  }, [dropped, location.pathname, setToast, onOpenLink])

  // The address is corrected in place to its one spelling. Only while it is
  // ours: the page can render once more for a location App is already taking
  // elsewhere.
  const canonical = mobileUrl(state)
  useEffect(() => {
    if (location.pathname !== MOBILE_PATH) return
    if (sameSearch(canonical.slice(MOBILE_PATH.length), location.search)) return
    navigate(canonical, { replace: true })
  }, [canonical, location.pathname, location.search, navigate])

  // ---- the search ----

  // What the tab is, so what is typed on one is not carried to the next.
  const bodyKey = `${state.service}:${tab}:${fatalId}`

  // The field shows each key at once and the address follows when the typing
  // stops, so a word is one address and not one per letter. The text is the
  // field's while the address still agrees with it; Back and a link win.
  const [typed, setTyped] = useState({ on: bodyKey, q: state.q, text: state.q })
  const own = typed.on === bodyKey && (typed.q === state.q || typed.text.trim() === state.q)
  const search = own ? typed.text : state.q
  const waiting = useRef(null)
  useEffect(() => () => { clearTimeout(waiting.current); waiting.current = null }, [bodyKey])

  // ---- moving around ----

  // Pushing the screen you are already on would give Back a step that changes
  // nothing. A search still being typed belongs to the screen being left, so it
  // is written there first and Back finds it.
  const go = useCallback((to) => {
    // A pick on the same list keeps the search typed over it.
    const next = to.tab === state.tab && to.q === state.q ? { ...to, q: search.trim() } : to
    const url = mobileUrl(next)
    if (url === canonical) return
    if (waiting.current) {
      clearTimeout(waiting.current)
      waiting.current = null
      navigate(mobileUrl({ ...state, q: search.trim() }), { replace: true })
    }
    navigate(url)
  }, [navigate, state, canonical, search])

  const refine = useCallback((patch) => {
    navigate(mobileUrl({ ...state, q: search.trim(), ...patch }), { replace: true })
  }, [navigate, state, search])

  const latest = useRef(refine)
  useEffect(() => { latest.current = refine }, [refine])
  const onSearch = useCallback((text) => {
    setTyped({ on: bodyKey, q: state.q, text })
    clearTimeout(waiting.current)
    waiting.current = setTimeout(() => { waiting.current = null; latest.current({}) }, SEARCH_MS)
  }, [bodyKey, state.q])

  const clearFilters = useCallback(() => refine({ sv: '', filters: [], sample: '' }), [refine])

  // ---- links out ----

  const openTraces = useCallback(filters => onOpenLink?.({ view: 'mtraces', filters }), [onOpenLink])
  const openService = useCallback(
    ({ service, endpoint }) => onOpenLink?.({ view: 'service', serviceId: service, subTab: 'detail', endpoint }), [onOpenLink],
  )
  // `patch` is what the address does not say yet of the screen being left (the
  // sample on show, when it is the newest), so its crumb and Back lead to it.
  const openTrace = useCallback((id, patch) => {
    const url = mobileUrl({ ...state, ...patch })
    if (url !== canonical) navigate(url, { replace: true })
    onOpenTrace?.(id, { view: 'mobile', label: 'Mobile', url, datasource: 'mobile' })
  }, [onOpenTrace, navigate, state, canonical])

  const copy = useCallback((text, done) => {
    copyText(text).then(ok => setToast?.(ok ? done : 'Could not copy. Select the text and copy it instead.'))
  }, [setToast])

  // Mobile has no alerts and no Explore source here yet; the menu lists both,
  // as production does, and says so. Download CSV is the list's own (MobPanel).
  const onCardAction = useCallback((action, title) => {
    const said = `${action} · ${title}`
    setToast?.(/^Explore\b/.test(action)
      ? `${said} - Explore has no Mobile source yet. The events are in Mobile Traces.`
      : `${said} - mobile alerts aren't available yet.`)
  }, [setToast])

  // ---- refresh ----

  const [refreshing, setRefreshing] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(0)
  const refreshTimer = useRef(null)
  const refresh = useCallback(() => {
    clearTimeout(refreshTimer.current)
    setRefreshing(true)
    refreshTimer.current = setTimeout(() => setRefreshing(false), REFRESH_MS)
  }, [])
  useEffect(() => () => clearTimeout(refreshTimer.current), [])

  // ---- the scroller ----

  // A new body opens at its top. Errors opened with a search is a link to some
  // of the failed requests, so it opens at their list: the cards over it are
  // everyone's, and their figure is not the one that was pressed.
  const mainRef = useRef(null)
  const scrolledFor = useRef(null)
  useLayoutEffect(() => {
    const main = mainRef.current
    if (!main || scrolledFor.current === bodyKey) return
    scrolledFor.current = bodyKey
    const list = state.q ? main.querySelector('.mob-errors') : null
    main.scrollTop = 0
    if (list) main.scrollTop = list.getBoundingClientRect().top - main.getBoundingClientRect().top
  }, [bodyKey, state.q])

  // A new body replaces the old one, and with it whatever had focus. Focus that
  // falls to the document is put on the tab now showing. Not on the first
  // render: the page opening is not a move to put focus anywhere.
  const tabRefs = useRef({})
  // The same for a press that takes its own button away and leaves the body: a
  // strip's Show all, Clear filters.
  useKeepFocus(() => tabRefs.current[tab])
  const shownBody = useRef(bodyKey)
  useEffect(() => {
    if (shownBody.current === bodyKey) return
    shownBody.current = bodyKey
    const at = document.activeElement
    if (!at || at === document.body) tabRefs.current[tab]?.focus()
  }, [bodyKey, tab])

  // ---- the tab showing ----

  const scope = useMemo(() => mobileScope({ sv: state.sv, filters: state.filters }), [state.sv, state.filters])
  const summary = mobileSummaryForWindow(win, scope)

  // What every tab is handed: the phones and the window it is about, and the
  // ways on from it.
  const page = {
    state, scope, win, prevText: previousPeriodText(timeRange), syncId: `mob-${tab}`, onFocus: setTimeRange,
    search, onSearch, onView: view => refine({ view }), tabLabel,
    onTab: id => mobileOnTab(state, id), hrefOf: mobileUrl, go, refine, clearFilters,
    openTraces, openService, openTrace, copy, toast: setToast ?? (() => {}),
  }

  let body
  if (!summary) {
    body = <EmptyState icon={Smartphone} title="No mobile data in this time range" description="Pick a range that has started." />
  } else if (summary.empty) {
    body = (
      <EmptyState
        icon={Smartphone} title="No devices match these filters" description="The app has no sessions from phones like that."
        action={<button type="button" className="hbtn" onClick={clearFilters}>Clear filters</button>}
      />
    )
  } else if (tab === 'anr' && !summary.hasAndroid) {
    // The version and the model go too: they are an iPhone's.
    const android = { filters: [...state.filters.filter(f => !['os_name', 'os_version', 'device_model'].includes(f.field)), { field: 'os_name', operator: '=', values: ['Android'] }] }
    body = (
      <EmptyState
        icon={Hourglass} title="iOS has no ANRs"
        description="Android reports an app that stops responding. Choose Android, or clear the Platform filter."
        action={<button type="button" className="hbtn" onClick={() => refine(android)}>Show Android</button>}
      />
    )
  } else if (fatalId) {
    body = <FatalDetail key={bodyKey} kind={state.crash_location ? 'crash' : 'anr'} id={fatalId} page={page} />
  } else {
    const { Body } = TAB_META[tab]
    body = <Body key={bodyKey} page={page} />
  }

  return (
    <CardActionContext.Provider value={onCardAction}>
      <PageBar
        timeRange={timeRange}
        setTimeRange={setTimeRange}
        onRefresh={refresh}
        refreshing={refreshing}
        autoRefresh={autoRefresh}
        onAutoRefreshChange={setAutoRefresh}
      >
        <a href="/" onClick={(e) => { if (isPlainClick(e)) { e.preventDefault(); goHome?.() } }}>CubeAPM</a>
        <span className="sep">/</span>
        <span className="current">Mobile</span>
      </PageBar>
      <div className="card-tab-strip">
        <div className="subtab-row mob-bar">
          <div className="subtab-left">
            <ServicePicker serviceId={state.service} onSelect={service => go({ ...mobileOnTab(state, tab), service })} items={apps} label="Service" noun="app" idPrefix="mob-app" />
          </div>
          <MobileFilters sv={state.sv} filters={state.filters} onChange={patch => refine({ ...patch, sample: '' })} onClear={clearFilters} />
        </div>
        {/* The lit tab, pressed on a crash's page, goes back to its list. */}
        <ViewTabs
          tabs={TAB_STRIP} active={tab} onSelect={id => go(mobileOnTab(state, id))}
          ariaLabel="Mobile views" idPrefix={TAB_ID_PREFIX} tabRefs={tabRefs} className="mob-tabs"
        />
      </div>
      <div
        ref={mainRef}
        id={PANEL_ID}
        role="tabpanel"
        aria-labelledby={viewTabId(TAB_ID_PREFIX, tab)}
        className={`svc-main mob-panel${refreshing ? ' brw-stale' : ''}`}
        aria-busy={refreshing || undefined}
      >
        {body}
      </div>
    </CardActionContext.Provider>
  )
}
