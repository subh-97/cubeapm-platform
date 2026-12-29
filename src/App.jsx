import { useState, useCallback, useEffect, useRef, lazy, Suspense } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import HomeSkeleton from '@/pages/HomeSkeleton'
import Walkthrough from '@/components/Walkthrough'
import Toast from '@/components/Toast'
import Sidebar from '@/components/layout/Sidebar'
import MainRegion, { SkipLink } from '@/components/layout/MainRegion'
import InfraIcon from '@/components/layout/InfraIcons'
import HomePage from '@/pages/HomePage'
import ServiceOverview from '@/pages/ServiceOverview'
import LogsView from '@/pages/LogsView'
import TracesView from '@/pages/TracesView'
import ExploreView from '@/pages/ExploreView'
import ErrorsView from '@/pages/ErrorsView'
import InfraView from '@/pages/InfraView'
import TraceDetail from '@/pages/TraceDetail'
import LoginPage from '@/pages/LoginPage'
import DesignSystemPage from '@/pages/DesignSystemPage'
import BrowserView from '@/pages/BrowserView'
import BrowserSettings from '@/components/browser/BrowserSettings'
import { services, redEndpoints } from '@/data/services'
import { INFRA_SOURCES, infraHosts } from '@/data/observability'
import { BROWSER_APPS, BROWSER_SOURCE_MAP_SEED } from '@/data/browser'
import { TIME_PRESETS, DEFAULT_PRESET, rangeLabel } from '@/utils/timeRange'
import { filtersToChips } from '@/utils/tracesHandoff'
import { useTheme } from '@/hooks/useTheme'
import {
  parseRoute, canonicalUrl, routeUrl, serviceUrl, traceUrl, alertEditorUrl, alertRuleUrl, pgUrl, infraUrl, hasInfraPlace, monitorUrl,
  DEFAULT_SERVICE_TAB, SAMPLING_URL,
} from '@/utils/route'
import { requestLeave } from '@/utils/leaveGuard'
import { ServiceAlertsPanel } from '@/components/alerts/service/ServiceAlerts'
import LeaveDialog from '@/components/alerts/shared/LeaveDialog'
import { traceViewFor } from '@/data/traceResolvers'
import { MOBILE_TRACES_SOURCE } from '@/utils/explorerSources'
import { BROWSER_PATH, browserUrl, parseBrowserSearch } from '@/utils/browserUrl'
import { MOBILE_PATH, mobileUrl } from '@/utils/mobileUrl'
import { profilePageUrl, profilesOfUrl } from '@/utils/profilesUrl'
import { sloUrl } from '@/utils/slo/sloUrl'
import { alertsStore } from '@/utils/alerts/store'
import { trapTab } from '@/utils/focusTrap'

import AlertsPageSkeleton from '@/components/alerts/AlertsPageSkeleton'
import MobilePageSkeleton from '@/components/mobile/MobilePageSkeleton'

// The Alerts pages load on their own (docs/alerts/PLAN.md, P7): about 240 kB
// that no other page needs stays out of the main bundle, and a page that
// fails to compile breaks /alerts alone. AlertsPageSkeleton draws the wait.
const AlertsView = lazy(() => import('@/pages/AlertsView'))
const AlertRuleView = lazy(() => import('@/pages/AlertRuleView'))
const AlertEditorView = lazy(() => import('@/pages/AlertEditorView'))
const AlertTemplatesView = lazy(() => import('@/pages/AlertTemplatesView'))
// Dashboards load on their own too (docs/decisions/dashboards.md): the grid
// library and the eight panel types are needed nowhere else.
const DashboardsView = lazy(() => import('@/pages/DashboardsView'))
const DashboardView = lazy(() => import('@/pages/DashboardView'))
const DashboardEditorView = lazy(() => import('@/pages/DashboardEditorView'))
// So do Monitors, Profiles, Mobile, SLO and Smart sampling: each brings data and
// drawing of its own that no other page needs.
const MonitorsView = lazy(() => import('@/pages/MonitorsView'))
const MonitorView = lazy(() => import('@/pages/MonitorView'))
const MonitorEditorView = lazy(() => import('@/pages/MonitorEditorView'))
const ProfilesView = lazy(() => import('@/pages/ProfilesView'))
const ProfileView = lazy(() => import('@/pages/ProfileView'))
const ProfileDiffView = lazy(() => import('@/pages/ProfileDiffView'))
const MobileView = lazy(() => import('@/pages/MobileView'))
const SloView = lazy(() => import('@/pages/SloView'))
const SamplingView = lazy(() => import('@/pages/SamplingView'))

// Made as the app loads, and not by whichever page asks first. The store tells
// Explore which monitors there are now, the viewer's own included, so a reload
// on Explore has to have it. And its rules read the services' figures, whose
// noise services.js hands out in the order they are first built: made on
// demand, a chart would wiggle differently after a visit to Alerts than before.
alertsStore()

// The wait for a Profiles page. Written out rather than in a class: this is on
// screen exactly while the section's stylesheet is still loading.
const PAGE_WAIT = { padding: 48, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }

function getInfraNavItems() {
  const items = []
  INFRA_SOURCES.forEach(s => {
    if (s.group) {
      s.children.forEach(c => items.push({ id: c.id, label: `${s.label} ${c.label}` }))
    } else {
      items.push({ id: s.id, label: s.label })
    }
  })
  return items
}
const INFRA_NAV_ITEMS = getInfraNavItems()

// The group a source is listed in, by its id, or null for one at the top level.
const infraGroupOf = id => INFRA_SOURCES.find(s => s.group && s.children.some(c => c.id === id))?.id ?? null

const BROWSER_APP_IDS = BROWSER_APPS.map(a => a.id)

// Explore applies an incoming payload once per nonce (ARCH D13), so clicking
// the same card twice has to arrive as two different payloads.
let exploreNonce = 0
// The same for Errors: a second "open in Errors" for the same scope, while the
// page is already up, still has to land.
let errorsNonce = 0
// The rule editor reads a Create Alert payload once per nonce, as Explore does.
let alertNonce = 0

// The views of one service, listed in the card's left column. Which service
// you are looking at is picked in the page itself, by ServicePicker.
export default function App() {
  const navigate = useNavigate()
  const location = useLocation()
  const { theme, setTheme } = useTheme()

  // Standalone reference route — always reachable, bypasses auth and the app shell.
  const isDesignSystem = location.pathname === '/design-system'

  const [loggedIn, setLoggedIn] = useState(() => {
    try {
      return localStorage.getItem('cubeapm-auth') === 'true'
    } catch {
      return false
    }
  })
  const [loadingIn, setLoadingIn] = useState(false)
  const [walkthroughOpen, setWalkthroughOpen] = useState(false)
  const [toast, setToast] = useState(null)
  // Page, service, tab and trace are read from the URL on every render and
  // changed only by navigating (utils/route), so a reload, a shared link and
  // Back/Forward all agree with the address bar.
  const currentUrl = location.pathname + location.search
  const route = parseRoute(location.pathname, location.search)
  const { view } = route
  // A link opened while signed out - an Errors URL pasted from a chat, say - is
  // where the user was going; the sign-in screen only stands in front of it.
  // Only a path that names a page counts: '/', '/home' and anything unknown
  // land on Home anyway, and '/design-system' sits outside the app, so
  // returning there would send a user who just left it straight back.
  const [returnTo, setReturnTo] = useState(() => (
    !loggedIn && route.view !== 'home' ? currentUrl : null
  ))
  const [logsQuery, setLogsQuery] = useState(null)
  const [tracesQuery, setTracesQuery] = useState(null)
  const [mtracesQuery, setMtracesQuery] = useState(null)
  const [exploreIncoming, setExploreIncoming] = useState(null)
  const [errorsIncoming, setErrorsIncoming] = useState(null)
  const [alertIncoming, setAlertIncoming] = useState(null)
  const [navCollapsed, setNavCollapsed] = useState(true)
  // One range for the whole app, in the form the data layer reads:
  // { kind: 'preset', value: '1h' } or { kind: 'absolute', from, to }. Pages
  // pass it through to PageBar and resolve it for their own data; none of them
  // needs to know which form it is in.
  const [timeRange, setTimeRange] = useState({ kind: 'preset', value: DEFAULT_PRESET })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState(null)
  // Which side the service page's Errors tab shows. Held here, not in the tab,
  // so a link that names one (the Errors drawer's "Open service" on a Client
  // group) lands on it even when the tab is already mounted.
  const [serviceErrorsSide, setServiceErrorsSide] = useState('server')
  const [infraSource, setInfraSource] = useState('host')
  const [infraHost, setInfraHost] = useState(null)
  // What a link asked for, whatever kind of resource that source drills into.
  const [infraResource, setInfraResource] = useState(null)
  // Some Infra sources have their place in the URL. PostgreSQL's is a path
  // (docs/query-insights/DESIGN.md D12): on it, it is the source, and its
  // instance, tab and query come from the path. Kafka's, Nginx's and the
  // message queues' is production's query string,
  // /infrastructure?tab=kafka&section=… (docs/infra/DESIGN-kafka-nginx.md 4).
  const pgRoute = route.view === 'infra' ? route.pg ?? null : null
  const infraRoute = route.view === 'infra' ? route.infra ?? null : null
  const infraPlaced = infraRoute != null
  const activeInfraSource = pgRoute ? 'postgres' : infraRoute?.source ?? infraSource
  // Which groups of the source list are open. Arriving on a source inside one,
  // by a link or an address, opens it, so the page you are on is in the list;
  // after that it is the reader's to close.
  const [infraExpanded, setInfraExpanded] = useState(() => {
    const group = infraGroupOf(activeInfraSource)
    return group ? { [group]: true } : {}
  })
  const [listedInfraSource, setListedInfraSource] = useState(activeInfraSource)
  if (listedInfraSource !== activeInfraSource) {
    setListedInfraSource(activeInfraSource)
    const group = infraGroupOf(activeInfraSource)
    if (group) setInfraExpanded(e => ({ ...e, [group]: true }))
  }
  const [hiddenNavItems, setHiddenNavItems] = useState(() => new Set())
  // The Browser page's settings, held here because the drawer that edits them
  // is unmounted whenever it closes. Path patterns start empty, as production's
  // do; the source maps start with each app's main bundle, so a script error's
  // un-minified stack is there to read before anyone has uploaded anything -
  // and disappears, honestly, when its map is deleted.
  const [browserPathPatterns, setBrowserPathPatterns] = useState([])
  const [browserSourceMaps, setBrowserSourceMaps] = useState(BROWSER_SOURCE_MAP_SEED)
  // What has been saved in Agent Configuration, by app id: { [appId]: settings }.
  // An app with none is on the defaults, which are the data's to say
  // (data/replayConfig.js).
  const [browserAgentConfig, setBrowserAgentConfig] = useState({})

  // The service page remembers where it was left: APM in the sidebar reopens
  // it, picking another service keeps the tab, and the settings drawer still
  // names that service on other pages. The endpoint is in the address only on
  // the Detail tab, so the one that was open there is kept here too, for coming
  // back to the tab. It is that service's own: another one starts on its first.
  const [lastService, setLastService] = useState(() => ({
    id: route.serviceId ?? services[0].id,
    tab: route.serviceSubTab ?? DEFAULT_SERVICE_TAB,
    endpoint: route.serviceEndpoint ?? '',
  }))
  useEffect(() => {
    if (route.view !== 'service') return
    setLastService(last => ({
      id: route.serviceId,
      tab: route.serviceSubTab,
      endpoint: route.serviceSubTab === 'detail' ? route.serviceEndpoint : last.id === route.serviceId ? last.endpoint : '',
    }))
  }, [route.view, route.serviceId, route.serviceSubTab, route.serviceEndpoint])
  const serviceId = route.serviceId ?? lastService.id
  const serviceSubTab = route.serviceSubTab ?? lastService.tab
  const traceId = route.traceId ?? ''
  // Which dataset the open trace belongs to. Only a mobile trace's route names
  // one; everything else is a backend trace.
  const traceDatasource = route.datasource ?? 'traces'

  // Where a trace was opened from, when that was not the Traces explorer: the
  // Browser page passes itself along (openTraceFrom's `origin`), in the
  // history entry's state rather than the URL, so /trace/<id> stays the one
  // address of a trace. It survives a reload and Back/Forward with the entry
  // it belongs to; a trace reached any other way has none and reads as before.
  // `state` is the origin page's own, handed back to it on the way out (the
  // Browser Traces tab's place); App never reads inside it.
  const from = view === 'trace' ? location.state?.from : null
  const traceFrom = from && typeof from.url === 'string' && typeof from.view === 'string' && typeof from.label === 'string'
    ? from
    : null

  // The Browser page is remembered the same way, as the query string it was
  // left on - its app, tab and filters are all in it - so Browser in the
  // sidebar reopens that screen rather than starting over. A reload on a
  // trace opened from Browser still knows that screen, from the trace's origin.
  const [lastBrowserSearch, setLastBrowserSearch] = useState(() => {
    if (view === 'browser') return location.search
    const url = traceFrom?.view === 'browser' ? traceFrom.url : ''
    return url.startsWith(`${BROWSER_PATH}?`) ? url.slice(BROWSER_PATH.length) : ''
  })
  useEffect(() => {
    if (view === 'browser') setLastBrowserSearch(location.search)
  }, [view, location.search])

  // Mobile too, and for the same reason.
  const [lastMobileSearch, setLastMobileSearch] = useState(() => {
    if (view === 'mobile') return location.search
    const url = traceFrom?.view === 'mobile' ? traceFrom.url : ''
    return url.startsWith(`${MOBILE_PATH}?`) ? url.slice(MOBILE_PATH.length) : ''
  })
  useEffect(() => {
    if (view === 'mobile') setLastMobileSearch(location.search)
  }, [view, location.search])

  // Pushing the URL you are already on would add an entry Back steps through
  // for nothing.
  const go = useCallback((url) => {
    if (url !== currentUrl) navigate(url)
  }, [currentUrl, navigate])

  // A page, by name. Already on it, nothing happens: its own query string (the
  // Errors page's filters) stays, and Back gets no entry for the click.
  // Browser and Mobile reopen the screen they were left on; a first visit is
  // the bare path, which the page corrects in place to the app it opens on.
  const showView = useCallback((v) => {
    if (v === 'service') return go(serviceUrl(lastService.id, lastService.tab, lastService.endpoint))
    if (v === 'browser') {
      if (location.pathname !== BROWSER_PATH) navigate(BROWSER_PATH + lastBrowserSearch)
      return
    }
    if (v === 'mobile') {
      if (location.pathname !== MOBILE_PATH) navigate(MOBILE_PATH + lastMobileSearch)
      return
    }
    // Kafka, Nginx and the message queues are on Infrastructure's own path, so
    // the path alone cannot tell them from the page being asked for.
    if (v === 'infra' && infraPlaced) return go(routeUrl({ view: 'infra' }))
    const url = routeUrl({ view: v })
    if (location.pathname !== url) navigate(url)
  }, [go, lastService, lastBrowserSearch, lastMobileSearch, infraPlaced, location.pathname, navigate])

  const setServiceSubTab = useCallback((tab) => {
    go(serviceUrl(serviceId, tab, lastService.id === serviceId ? lastService.endpoint : ''))
  }, [go, serviceId, lastService])

  // The Detail tab's Endpoint picker. In place, as every filter that lives in
  // an address is: Back leaves the tab, not the last endpoint looked at.
  const setServiceEndpoint = useCallback((endpoint) => {
    const url = serviceUrl(serviceId, 'detail', endpoint)
    if (url !== currentUrl) navigate(url, { replace: true })
  }, [serviceId, currentUrl, navigate])

  // The datasource travels in the URL beside the id, so a reload or a pasted
  // link looks the id up in the same store the click did.
  const openTrace = useCallback((id, datasource) => {
    go(traceUrl(id, datasource))
    setSettingsOpen(false)
  }, [go])

  // A trace opened by a page that wants its trail to lead back to it rather
  // than to Traces — Browser, Mobile, Profiles. `origin` is { view, label, url,
  // state } (see traceFrom), and `datasource` when the trace is not a backend
  // one: Mobile's are looked up among the phones' requests. A function of its
  // own rather than a second argument to openTrace, so openTrace stays the
  // one-id call every other page makes.
  const openTraceFrom = useCallback((id, origin) => {
    const url = traceUrl(id, origin?.datasource)
    if (!origin || typeof origin.url !== 'string') return openTrace(id, origin?.datasource)
    const from = { view: origin.view, label: origin.label, url: origin.url, state: origin.state }
    if (url !== currentUrl) navigate(url, { state: { from } })
    setSettingsOpen(false)
  }, [openTrace, currentUrl, navigate])

  // Back to the page a trace was opened from, with what that page handed over
  // (its own history state), as Back would find it.
  const leaveTrace = useCallback(() => {
    if (traceFrom) navigate(traceFrom.url, { state: traceFrom.state })
  }, [traceFrom, navigate])

  // Which tab an open trace is on, kept in its history entry beside the page it
  // was opened from, so Back from what the tab led to returns to the tab.
  const setTraceTab = useCallback((tab) => {
    navigate(currentUrl, { replace: true, state: { ...location.state, traceTab: tab } })
  }, [currentUrl, location.state, navigate])

  // The Browser page's settings drawer, opened on one of its tabs - the error
  // modal's "Open Source Maps settings" lands on Source Maps.
  const openSettingsTab = useCallback((tab) => {
    setSettingsTab(tab)
    setSettingsOpen(true)
  }, [])

  // The same button in the same modal on the trace page: Source Maps is a
  // Browser setting, so it opens on the Browser screen the trace came from (or
  // the one last left), with the drawer on that tab.
  const openBrowserSourceMaps = useCallback(() => {
    const url = traceFrom?.view === 'browser' ? traceFrom.url : BROWSER_PATH + lastBrowserSearch
    navigate(url, traceFrom?.view === 'browser' ? { state: traceFrom.state } : undefined)
    openSettingsTab('Source Maps')
  }, [traceFrom, lastBrowserSearch, navigate, openSettingsTab])

  // Kept in App because a link may cross pages: a record in Logs can send you
  // to a trace, a service or an infrastructure resource, and only App knows how
  // to reach all three.
  const openLink = useCallback((link) => {
    if (!link) return
    if (link.view === 'traces') {
      // A record's trace link names no dataset of its own, so a page whose
      // records are not backend spans (Mobile Traces) tags it on the way out.
      if (link.traceId) return openTrace(link.traceId, link.datasource)
      // A link that names what it wants to see arrives as chips, so Traces
      // opens already filtered to it and says so in its own query bar —
      // rather than on every span in the window with the filter lost on the way.
      const chips = filtersToChips(link.filters)
      if (chips.length) setTracesQuery({ chips })
      showView('traces')
      return
    }
    if (link.view === 'logs') {
      // A whole query — chips and pipes — opened on the Logs page and run there.
      setLogsQuery({ chips: link.chips ?? [], pipes: link.pipes ?? [] })
      showView('logs')
      return
    }
    if (link.view === 'errors') {
      // Applied once per nonce, as Explore's payload is: the page reads its
      // scope from this when it arrives, not from the URL it is about to get.
      setErrorsIncoming({ ...link, nonce: ++errorsNonce })
      showView('errors')
      setSettingsOpen(false)
      return
    }
    if (link.view === 'mtraces') {
      // Mobile Traces, filtered: as a link into Traces is, in this page's
      // own fields.
      const chips = filtersToChips(link.filters)
      if (chips.length) setMtracesQuery({ chips })
      showView('mtraces')
      setSettingsOpen(false)
      return
    }
    if (link.view === 'service') {
      // The endpoint rides in the address on the Detail tab. A link to another
      // tab can name one too, and it is what the Detail tab opens on from there.
      setLastService({ id: link.serviceId, tab: link.subTab ?? DEFAULT_SERVICE_TAB, endpoint: link.endpoint ?? '' })
      setServiceErrorsSide(link.errorsSide === 'client' ? 'client' : 'server')
      go(serviceUrl(link.serviceId, link.subTab, link.endpoint))
      return
    }
    if (link.view === 'alertEditor') {
      // A Create Alert from a card or a query bar: the payload rides in App
      // state, never the URL, as production's router state does (D13).
      setAlertIncoming({ ...link, nonce: ++alertNonce })
      navigate(alertEditorUrl(null))
      setSettingsOpen(false)
      return
    }
    if (link.view === 'explore') {
      // The payload travels whole; Explore reads it once and says so.
      setExploreIncoming({ ...link, nonce: ++exploreNonce })
      showView('explore')
      setSettingsOpen(false)
      return
    }
    // Pages whose whole state is their address: the link is one.
    const address = link.view === 'monitor' ? monitorUrl(link.monitorId)
      : link.view === 'alertRule' ? alertRuleUrl(link.ruleId)
        : link.view === 'browser' ? browserUrl({ service: link.service, tab: link.tab, session: link.session, at: link.at })
          : link.view === 'profiles' ? profilesOfUrl(link)
            : link.view === 'profile' ? profilePageUrl(link.id, { trace_id: link.traceId })
              : link.view === 'mobile' ? mobileUrl(link)
                : link.view === 'slo' ? sloUrl(link)
                  : link.view === 'sampling' ? SAMPLING_URL
                    : link.view === 'infra' && hasInfraPlace(link.source)
                      ? infraUrl({ source: link.source, section: link.resource, section2: link.topic })
                      : null
    if (address) {
      go(address)
      setSettingsOpen(false)
      return
    }
    if (link.view === 'infra' && link.source === 'postgres') {
      go(pgUrl({ instance: link.resource ?? null, tab: link.tab, queryId: link.queryId }))
      setSettingsOpen(false)
      return
    }
    if (link.view === 'infra') {
      setInfraSource(link.source)
      // A record names its resource the way its agent spelled it, which is not
      // always a host this source knows - a span's net.peer.name is the
      // database endpoint, not the box the collector scrapes. Drill in when the
      // name matches, and land on the source when it does not, rather than
      // selecting a host that is not there.
      const known = infraHosts.some(h => h.host === link.resource)
      setInfraHost(known ? link.resource : null)
      setInfraResource(link.resource ?? null)
      go(routeUrl({ view: 'infra' }))
    }
  }, [openTrace, go, showView, navigate])

  // Mobile Traces opens its trace ids as mobile traces: the table's trace_id
  // cell directly, and the drawer's "Open this trace" by tagging the link,
  // which names no dataset of its own. Every other link goes where it says.
  const openMobileTrace = useCallback((id) => openTrace(id, 'mobile'), [openTrace])
  const openMobileLink = useCallback((link) => {
    openLink(link?.view === 'traces' && link.traceId ? { ...link, datasource: 'mobile' } : link)
  }, [openLink])

  const openLogsForTrace = useCallback((id) => {
    setLogsQuery({ concept: 'traceId', field: 'trace_id', value: id })
    showView('logs')
  }, [showView])

  // Picking another service keeps the tab you are on, as the production app
  // does, and not the endpoint, which was the other one's.
  const selectService = useCallback((id) => {
    setServiceErrorsSide('server')
    go(serviceUrl(id, serviceSubTab, id === lastService.id ? lastService.endpoint : ''))
    setSettingsOpen(false)
    setSettingsTab(null)
  }, [go, serviceSubTab, lastService])

  // An Infra source, from the list on the left. Some open on an address; the
  // name of one that has none is held here, and picking it from a source that
  // has one leaves that address too.
  const pickInfraSource = (id) => {
    if (id === 'postgres') return go(pgUrl())
    if (hasInfraPlace(id)) return go(infraUrl({ source: id }))
    setInfraSource(id)
    setInfraHost(null)
    setInfraResource(null)
    if (pgRoute || infraPlaced) go(routeUrl({ view: 'infra' }))
  }

  const goHome = useCallback(() => {
    setServiceErrorsSide('server')
    showView('home')
    setSettingsOpen(false)
    setSettingsTab(null)
  }, [showView])

  // The ways out of any page that App owns: the sidebar, its Home, signing
  // out. A page holding unsaved work (the rule editor) gets to ask first.
  const guardedShowView = useCallback(v => requestLeave(() => showView(v)), [showView])
  const guardedGoHome = useCallback(() => requestLeave(goHome), [goHome])
  const guardedLogout = useCallback(() => requestLeave(() => setLoggedIn(false)), [])

  const openHelp = useCallback(() => {
    setToast('Help Center is not built yet. This was only a preview of the user journey.')
  }, [])

  const signIn = (firstTime) => {
    const target = returnTo ?? '/home'
    setReturnTo(null)
    setLoadingIn(true)
    setLoggedIn(true)
    // Replace rather than push: Back from here should not return to the
    // sign-in address, which would only bounce straight back.
    navigate(target, { replace: true })
    setTimeout(() => {
      setLoadingIn(false)
      if (firstTime) setWalkthroughOpen(true)
    }, 2000)
  }

  useEffect(() => {
    try {
      localStorage.setItem('cubeapm-auth', loggedIn ? 'true' : 'false')
    } catch (e) {
      console.error('Failed to save auth state:', e)
    }
  }, [loggedIn])

  // Signed out, every URL is the sign-in page at /. Signed in, the address is
  // corrected in place to its one spelling - / becomes /home, an unknown
  // service the first one - so Back never lands on a URL that redirects.
  // Nothing here follows a copy of the page held anywhere else: that is what
  // used to push you back to the page Back had just left.
  const targetUrl = loggedIn ? canonicalUrl(location.pathname, location.search) : '/'
  useEffect(() => {
    if (isDesignSystem) return
    if (currentUrl !== targetUrl) navigate(targetUrl, { replace: true })
  }, [isDesignSystem, currentUrl, targetUrl, navigate])

  if (isDesignSystem) {
    return <DesignSystemPage theme={theme} setTheme={setTheme} />
  }

  if (!loggedIn) {
    return <LoginPage onSignIn={signIn} theme={theme} setTheme={setTheme} />
  }

  const isService = view === 'service'
  const isLogs = view === 'logs'
  const isTraces = view === 'traces'
  const isSampling = view === 'sampling'
  const isMTraces = view === 'mtraces'
  const isInfra = view === 'infra'
  const isTrace = view === 'trace'
  const isExplore = view === 'explore'
  const isErrors = view === 'errors'
  const isBrowser = view === 'browser'
  const isAlerts = view === 'alerts'
  const isAlertRule = view === 'alertRule'
  const isAlertEditor = view === 'alertEditor'
  const isAlertTemplates = view === 'alertTemplates'
  const isDashboards = view === 'dashboards'
  const isDashboard = view === 'dashboard'
  const isDashboardEditor = view === 'dashboardEditor'
  const isMonitors = view === 'monitors'
  const isMonitor = view === 'monitor'
  const isMonitorEditor = view === 'monitorEditor'
  const isProfiles = view === 'profiles'
  const isProfile = view === 'profile'
  const isProfileDiff = view === 'profileDiff'
  const isMobile = view === 'mobile'
  const isSlo = view === 'slo'

  return (
    <div className={`app${navCollapsed ? ' nav-collapsed' : ''}`}>
      <SkipLink />
      <Sidebar
        navCollapsed={navCollapsed}
        setNavCollapsed={setNavCollapsed}
        // A trace opened from Browser, Mobile or Profiles belongs to that
        // page, so its item stays lit while you are in it, as Traces does for
        // its own; a mobile trace is the trace view under another list, so the
        // sidebar is told which one to keep lit.
        view={traceFrom?.view ?? (isTrace && traceDatasource === 'mobile' ? 'mtrace' : view)}
        goHome={guardedGoHome}
        setView={guardedShowView}
        onOpenHelp={openHelp}
        onLogout={guardedLogout}
        theme={theme}
        setTheme={setTheme}
      />
      <MainRegion
        // A new page is a new path in the address's one spelling: correcting
        // / to /home is not one, and neither is a query string changing (Logs,
        // Traces and Errors rewrite theirs as you type). Kafka, Nginx and the
        // message queues are the exception: a cluster is another page there, on
        // the same path, and the link that opened it goes away with the page it
        // was on.
        page={infraPlaced ? targetUrl : targetUrl.split('?')[0]}
      >
        <div className={`surface-card${isInfra ? ' svc-view' : ''}`}>
          {isInfra && (
            <div className="svc-sidebar">
              <div className="svc-sidebar-label">Sources</div>
              {INFRA_SOURCES.map(s => {
                if (s.group) {
                  const open = !!infraExpanded[s.id]
                  return (
                    <div key={s.id}>
                      <button
                        type="button"
                        className="svc-sidebar-item group-head"
                        aria-expanded={open}
                        onClick={() => setInfraExpanded(e => ({ ...e, [s.id]: !e[s.id] }))}
                      >
                        <InfraIcon id={s.id} />
                        <span className="svc-sidebar-name">{s.label}</span>
                        <svg className={`svc-sidebar-group-chev${open ? ' open' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                      </button>
                      {open && (
                        <div className="svc-sidebar-children">
                          {s.children.filter(c => !hiddenNavItems.has(c.id)).map(c => (
                            <button
                              key={c.id}
                              type="button"
                              className={`svc-sidebar-item svc-sidebar-child${activeInfraSource === c.id ? ' active' : ''}`}
                              aria-current={activeInfraSource === c.id ? 'true' : undefined}
                              onClick={() => pickInfraSource(c.id)}
                            >
                              <span className="svc-sidebar-name">{c.label}</span>
                              {c.count != null && <span className="svc-sidebar-count">{c.count}</span>}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                }
                if (hiddenNavItems.has(s.id)) return null
                const isActive = activeInfraSource === s.id
                const count = s.id === 'host' ? infraHosts.length : s.count
                // A source with nothing connected keeps its Tab stop, so its
                // reason is there for the keyboard as well as on hover.
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`svc-sidebar-item${isActive ? ' active' : ''}${s.enabled ? '' : ' disabled'}`}
                    aria-current={isActive ? 'true' : undefined}
                    aria-disabled={s.enabled ? undefined : true}
                    onClick={s.enabled ? () => pickInfraSource(s.id) : undefined}
                    title={s.enabled ? s.label : `${s.label} - no data connected yet`}
                  >
                    <InfraIcon id={s.id} />
                    <span className="svc-sidebar-name">{s.label}</span>
                    {s.enabled && count != null && <span className="svc-sidebar-count">{count}</span>}
                  </button>
                )
              })}
            </div>
          )}
          <div className="card-scroll">
            {isService ? (
              <ServiceOverview
                serviceId={serviceId}
                onSelectService={selectService}
                onOpenTrace={openTrace}
                goHome={goHome}
                serviceSubTab={serviceSubTab}
                setServiceSubTab={setServiceSubTab}
                serviceEndpoint={route.serviceEndpoint}
                setServiceEndpoint={setServiceEndpoint}
                errorsSide={serviceErrorsSide}
                onErrorsSide={setServiceErrorsSide}
                setToast={setToast}
                onOpenLink={openLink}
                settingsOpen={settingsOpen}
                setSettingsOpen={setSettingsOpen}
                settingsTab={settingsTab}
                setSettingsTab={setSettingsTab}
                timeRange={timeRange}
                setTimeRange={setTimeRange}
              />
            ) : isTrace ? (
              <TraceDetail
                // Keyed on the dataset too: the same id in two datasets is two
                // different traces, and neither may inherit the other's state.
                key={`${traceDatasource}:${traceId}`}
                traceId={traceId}
                datasource={traceDatasource}
                goHome={goHome}
                goTraces={() => showView(traceViewFor(traceDatasource).listView)}
                origin={traceFrom ? { label: traceFrom.label, href: traceFrom.url, onOpen: leaveTrace } : undefined}
                sourceMaps={browserSourceMaps}
                onOpenSourceMaps={openBrowserSourceMaps}
                goLogs={openLogsForTrace}
                onOpenLink={openLink}
                initialTab={location.state?.traceTab}
                onTab={setTraceTab}
                timeRange={timeRange}
                setTimeRange={setTimeRange}
                settingsOpen={settingsOpen}
                setSettingsOpen={setSettingsOpen}
              />
            ) : isTraces ? (
              <TracesView
                // Keyed per page, as the Mobile Traces instance is: both are the
                // same component, and without a key React would hand one page's
                // query, columns and saved queries to the other.
                key="traces"
                goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                onOpenLink={openLink}
                onOpenTrace={openTrace}
                onOpenSampling={() => showView('sampling')}
                incomingChip={tracesQuery}
                onIncomingChipApplied={() => setTracesQuery(null)}
              />
            ) : isSampling ? (
              <Suspense fallback={<AlertsPageSkeleton label="Loading Smart sampling" kind="rows" />}>
                <SamplingView
                  goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                  onOpenLink={openLink}
                  onOpenTrace={openTraceFrom}
                />
              </Suspense>
            ) : isMTraces ? (
              // The Mobile Traces explorer: the same page over the mobile
              // dataset, with a handoff of its own. tracesQuery is one to the
              // backend Traces page, written in span fields.
              <TracesView
                key="mtraces"
                source={MOBILE_TRACES_SOURCE}
                goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                onOpenLink={openMobileLink}
                onOpenTrace={openMobileTrace}
                incomingChip={mtracesQuery}
                onIncomingChipApplied={() => setMtracesQuery(null)}
              />
            ) : isLogs ? (
              <LogsView
                goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                onOpenLink={openLink}
                incomingChip={logsQuery}
                onIncomingChipApplied={() => setLogsQuery(null)}
              />
            ) : isExplore ? (
              <ExploreView
                goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                incoming={exploreIncoming}
                onIncomingApplied={() => setExploreIncoming(null)}
                onOpenLink={openLink}
              />
            ) : isErrors ? (
              <ErrorsView
                goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                onOpenLink={openLink}
                onOpenTrace={openTrace}
                incoming={errorsIncoming}
                onIncomingApplied={() => setErrorsIncoming(null)}
              />
            ) : isBrowser ? (
              <BrowserView
                goHome={goHome}
                timeRange={timeRange}
                setTimeRange={setTimeRange}
                settingsOpen={settingsOpen}
                setSettingsOpen={setSettingsOpen}
                setToast={setToast}
                onOpenLink={openLink}
                onOpenTrace={openTraceFrom}
                sourceMaps={browserSourceMaps}
                agentConfig={browserAgentConfig}
                onOpenSettingsTab={openSettingsTab}
              />
            ) : isInfra ? (
              <InfraView
                key={`${activeInfraSource}:${pgRoute || infraPlaced ? '' : infraResource ?? ''}`}
                goHome={goHome}
                source={activeInfraSource}
                pg={pgRoute}
                place={infraRoute}
                onPlace={place => go(infraUrl(place))}
                onOpenTrace={openTrace}
                // A host left open on another source is not this one's: a
                // selected host is drawn before the source is looked at.
                resource={infraPlaced ? null : infraResource}
                selectedHost={infraPlaced ? null : infraHost}
                setSelectedHost={setInfraHost}
                timeRange={timeRange}
                setTimeRange={setTimeRange}
                settingsOpen={settingsOpen}
                setSettingsOpen={setSettingsOpen}
                setToast={setToast}
                onOpenLink={openLink}
              />
            ) : isAlerts || isAlertRule || isAlertEditor || isAlertTemplates ? (
              // Quiet while the chunk loads: the page's shape in bones, not a spinner.
              <Suspense fallback={<AlertsPageSkeleton kind={isAlerts ? 'list' : isAlertTemplates ? 'templates' : isAlertRule ? 'rule' : 'editor'} />}>
                {isAlerts ? (
                  <AlertsView
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                  />
                ) : isAlertRule ? (
                  <AlertRuleView
                    // Keyed on the rule: two rules' pages never share state.
                    key={route.ruleId}
                    ruleId={route.ruleId}
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                  />
                ) : isAlertTemplates ? (
                  <AlertTemplatesView
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                  />
                ) : (
                  <AlertEditorView
                    key={route.ruleId ?? 'new'}
                    ruleId={route.ruleId}
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                    incoming={alertIncoming}
                    onIncomingApplied={() => setAlertIncoming(null)}
                  />
                )}
              </Suspense>
            ) : isDashboards || isDashboard || isDashboardEditor ? (
              <Suspense fallback={<div className="dbd-loading" role="status">Loading dashboards…</div>}>
                {isDashboards ? (
                  <DashboardsView goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast} />
                ) : isDashboard ? (
                  <DashboardView
                    key={route.dashboardId}
                    dashboardId={route.dashboardId}
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                  />
                ) : (
                  <DashboardEditorView
                    key={route.dashboardId ?? 'new'}
                    dashboardId={route.dashboardId}
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                  />
                )}
              </Suspense>
            ) : isMonitors || isMonitor || isMonitorEditor ? (
              <Suspense fallback={<AlertsPageSkeleton label="Loading Monitors" kind={isMonitors ? 'rows' : isMonitor ? 'rule' : 'editor'} />}>
                {isMonitors ? (
                  <MonitorsView
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                  />
                ) : isMonitor ? (
                  <MonitorView
                    // Keyed on the monitor, as a rule's page is on its rule.
                    key={route.monitorId}
                    monitorId={route.monitorId}
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                  />
                ) : (
                  <MonitorEditorView
                    key={route.monitorId ?? 'new'}
                    monitorId={route.monitorId}
                    goHome={goHome} setTimeRange={setTimeRange} setToast={setToast}
                  />
                )}
              </Suspense>
            ) : isProfiles || isProfile || isProfileDiff ? (
              <Suspense fallback={<div role="status" style={PAGE_WAIT}>Loading profiles…</div>}>
                {isProfiles ? (
                  <ProfilesView
                    goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                    onOpenTrace={openTraceFrom}
                  />
                ) : isProfile ? (
                  <ProfileView
                    // Not keyed on the profile: Next capture changes the id
                    // under the page, and the graph, its colours and its search
                    // have to stay where they are.
                    profileId={route.profileId}
                    goHome={goHome} setTimeRange={setTimeRange} setToast={setToast}
                    onOpenLink={openLink}
                    onOpenTrace={openTraceFrom}
                  />
                ) : (
                  <ProfileDiffView goHome={goHome} />
                )}
              </Suspense>
            ) : isMobile ? (
              <Suspense fallback={<MobilePageSkeleton />}>
                <MobileView
                  goHome={goHome} timeRange={timeRange} setTimeRange={setTimeRange} setToast={setToast}
                  onOpenLink={openLink}
                  onOpenTrace={openTraceFrom}
                />
              </Suspense>
            ) : isSlo ? (
              <Suspense fallback={<AlertsPageSkeleton label="Loading SLOs" kind="rows" />}>
                <SloView goHome={goHome} setTimeRange={setTimeRange} setToast={setToast} onOpenLink={openLink} />
              </Suspense>
            ) : loadingIn ? (
              <HomeSkeleton />
            ) : (
              <HomePage selectService={selectService} timeRange={timeRange} setTimeRange={setTimeRange} />
            )}
          </div>
        </div>
      </MainRegion>
      {settingsOpen && (
        <SettingsDrawer
          view={view}
          serviceSubTab={serviceSubTab}
          serviceId={serviceId}
          settingsTab={settingsTab}
          setSettingsTab={setSettingsTab}
          onClose={() => { setSettingsOpen(false); setSettingsTab(null) }}
          timeRange={timeRange}
          hiddenNavItems={hiddenNavItems}
          setHiddenNavItems={setHiddenNavItems}
          browser={isBrowser ? {
            pathPatterns: browserPathPatterns,
            setPathPatterns: setBrowserPathPatterns,
            sourceMaps: browserSourceMaps,
            setSourceMaps: setBrowserSourceMaps,
            agentConfig: browserAgentConfig,
            setAgentConfig: setBrowserAgentConfig,
            setToast,
            apps: BROWSER_APPS,
            appId: parseBrowserSearch(location.search, BROWSER_APP_IDS).service,
          } : null}
        />
      )}
      {walkthroughOpen && (
        <Walkthrough
          onFinish={() => setWalkthroughOpen(false)}
          onOpenHelp={openHelp}
        />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  )
}

function SettingsDrawer({ view, serviceSubTab, serviceId, settingsTab, setSettingsTab, onClose, timeRange, hiddenNavItems, setHiddenNavItems, browser }) {
  const isInfra = view === 'infra'

  // Browser is asked before the service page's RED tab: serviceSubTab is the
  // service page's last tab, still set while you are on another page, and a
  // Browser drawer must not pick up its tabs from it.
  const tabs = view === 'home'
    ? ['General', 'Notifications']
    : view === 'browser'
      ? ['Path Patterns', 'Source Maps', 'Agent Configuration']
      : serviceSubTab === 'red'
        ? ['Display', 'Thresholds']
        : ['Apdex', 'Thresholds', 'Alerts']

  const activeTab = settingsTab && tabs.includes(settingsTab) ? settingsTab : tabs[0]

  useEffect(() => {
    if (isInfra) return
    if (!settingsTab || !tabs.includes(settingsTab)) {
      setSettingsTab(tabs[0])
    }
  }, [view, serviceSubTab])

  const svc = services.find(s => s.id === serviceId)

  // Agent Configuration is a form with a Save, so what was changed in it and not
  // saved is asked about before any way out of the tab or the drawer loses it.
  // A ref, because a press can follow the last letter typed before a state set
  // from the form has come round.
  const unsaved = useRef(false)
  const onUnsaved = useCallback((is) => { unsaved.current = is }, [])
  const [asking, setAsking] = useState(null)
  const guard = act => (unsaved.current ? setAsking(() => act) : act())
  const close = () => guard(onClose)

  // The drawer is a dialog over the page (its backdrop dims the rest), so the
  // keyboard is brought into it as it opens — onto its open tab, which is
  // Source Maps when the exception modal sent the reader here — kept in it
  // while it is open, and Escape closes it. Focus then goes back to what
  // opened it, or, when that is gone (the modal that asked for Source Maps),
  // to the page's settings gear — but only when focus has nowhere else to be.
  // The drawer also closes because something in it moved the reader on (a
  // link to another page, whose own mount may place focus); focus that has
  // already landed on a control is left where it is, and only focus that fell
  // to <body> with the drawer is brought back.
  //
  // The drawer box itself can hold focus (tabIndex -1, never a Tab stop), so a
  // click on its text keeps focus inside it — where Escape and the Tab trap
  // still hear the keyboard — instead of dropping it to <body>. A pointer's
  // focus draws no ring, so the drawer looks as it always has.
  const drawerRef = useRef(null)
  const tabRefs = useRef({})
  useEffect(() => {
    const opener = document.activeElement
    const first = tabRefs.current[activeTab] ?? drawerRef.current?.querySelector('.drawer-close')
    first?.focus({ preventScroll: true })
    return () => {
      const at = document.activeElement
      if (at && at !== document.body) return
      const back = opener instanceof HTMLElement && opener !== document.body && opener.isConnected
        ? opener
        : document.querySelector('button[aria-label="Open settings"]')
      back?.focus({ preventScroll: true })
    }
    // Once, as it opens: the open tab changing later is not a reason to move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const onDrawerKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return }
    trapTab(e)
  }
  // Focus goes with the open tab. It waits until the tab is open, because the
  // question above gives focus back to where it was asked from as it closes.
  const tabOpened = useRef(false)
  const openTab = t => t !== activeTab && guard(() => { tabOpened.current = true; setSettingsTab(t) })
  useEffect(() => {
    if (!tabOpened.current) return
    tabOpened.current = false
    tabRefs.current[activeTab]?.focus()
  }, [activeTab])
  // The tabs keep their look (div.drawer-tab) and gain what a tab needs: a
  // role, one Tab stop for the strip, Enter or Space to open one, and the
  // arrows to move along it.
  const onTabKeyDown = (e, t) => {
    const i = tabs.indexOf(t)
    const to = e.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length]
      : e.key === 'ArrowLeft' ? tabs[(i - 1 + tabs.length) % tabs.length]
        : e.key === 'Home' ? tabs[0]
          : e.key === 'End' ? tabs[tabs.length - 1]
            : (e.key === 'Enter' || e.key === ' ') ? t
              : null
    if (to == null) return
    e.preventDefault()
    openTab(to)
  }
  const tabDomId = t => `settings-tab-${t.replace(/\W+/g, '-').toLowerCase()}`

  return (
    <>
      <div className="settings-backdrop open" onClick={close} />
      <div ref={drawerRef} className="settings-drawer open" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1} onKeyDown={onDrawerKeyDown}>
        <div className="drawer-header">
          <button className="drawer-close" onClick={close} aria-label="Close settings">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
          <span className="drawer-title">Settings</span>
          {isInfra && <button className="drawer-done" onClick={close}>Done</button>}
        </div>
        {!isInfra && (
          <div className="drawer-tabs" role="tablist" aria-label="Settings sections">
            {tabs.map(t => (
              <div
                key={t}
                ref={el => { tabRefs.current[t] = el }}
                id={tabDomId(t)}
                role="tab"
                aria-selected={t === activeTab}
                aria-controls="settings-drawer-body"
                tabIndex={t === activeTab ? 0 : -1}
                className={`drawer-tab${t === activeTab ? ' active' : ''}`}
                onClick={() => openTab(t)}
                onKeyDown={e => onTabKeyDown(e, t)}
              >
                {t}
              </div>
            ))}
          </div>
        )}
        <div
          className="drawer-body"
          id="settings-drawer-body"
          {...(isInfra ? null : { role: 'tabpanel', 'aria-labelledby': tabDomId(activeTab) })}
        >
          {isInfra ? (
            <InfraNavSettings hiddenNavItems={hiddenNavItems} setHiddenNavItems={setHiddenNavItems} />
          ) : view === 'browser' && browser ? (
            <BrowserSettings tab={activeTab} {...browser} onUnsaved={onUnsaved} />
          ) : (
            <SettingsBody tab={activeTab} view={view} serviceSubTab={serviceSubTab} svc={svc} timeRange={timeRange} redEndpoints={redEndpoints} onClose={onClose} />
          )}
        </div>
      </div>
      {asking && (
        <div className="cfg-dialog-layer">
          <LeaveDialog
            title="Discard the changes to the agent configuration?"
            body="Nothing you changed here has been saved."
            onStay={() => setAsking(null)}
            onLeave={() => { setAsking(null); asking() }}
          />
        </div>
      )}
    </>
  )
}

function InfraNavSettings({ hiddenNavItems, setHiddenNavItems }) {
  const [search, setSearch] = useState('')
  const filtered = search
    ? INFRA_NAV_ITEMS.filter(i => i.label.toLowerCase().includes(search.toLowerCase()))
    : INFRA_NAV_ITEMS

  const toggle = (id) => {
    setHiddenNavItems(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <>
      <p className="drawer-description">Select the components you want to see in the navigation list.</p>
      <div className="drawer-links">
        <a onClick={() => setHiddenNavItems(new Set())}>Show All</a>
        <span>|</span>
        <a onClick={() => setHiddenNavItems(new Set(INFRA_NAV_ITEMS.map(i => i.id)))}>Hide All</a>
      </div>
      <div className="drawer-nav-search">
        <input placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <div className="drawer-nav-list">
        {filtered.map(i => (
          <label key={i.id} className="drawer-nav-item">
            <input type="checkbox" checked={!hiddenNavItems.has(i.id)} onChange={() => toggle(i.id)} />
            <span>{i.label}</span>
          </label>
        ))}
        {filtered.length === 0 && <div className="drawer-nav-empty">No components match "{search}"</div>}
      </div>
    </>
  )
}

function SettingsBody({ tab, view, serviceSubTab, svc, timeRange, redEndpoints, onClose }) {
  if (view === 'home') {
    if (tab === 'General') return (
      <>
        <p className="drawer-description">Configure display and refresh preferences for the Home view.</p>
        <div className="drawer-section">
          <div className="drawer-section-label">Auto-refresh interval</div>
          <div className="drawer-row">
            <select className="drawer-select" defaultValue="1 minute">
              <option>Off</option><option>30 seconds</option><option>1 minute</option><option>5 minutes</option>
            </select>
            <button className="drawer-save">Save</button>
          </div>
        </div>
        <div className="drawer-section">
          <div className="drawer-section-label">Default time range</div>
          <div className="drawer-row">
            <select className="drawer-select" defaultValue={rangeLabel(timeRange)}>
              {TIME_PRESETS.map(p => <option key={p.value}>{p.label}</option>)}
            </select>
            <button className="drawer-save">Save</button>
          </div>
        </div>
        <div className="drawer-section">
          <div className="drawer-section-label">Services per page</div>
          <div className="drawer-row">
            <div className="drawer-input-wrap"><input type="number" defaultValue={50} /><span className="drawer-suffix">rows</span></div>
            <button className="drawer-save">Save</button>
          </div>
        </div>
      </>
    )
    if (tab === 'Notifications') return (
      <>
        <p className="drawer-description">Control where CubeAPM sends alert notifications. Webhook and PagerDuty settings apply globally.</p>
        <div className="drawer-section">
          <div className="drawer-section-label">Webhook URL</div>
          <div className="drawer-row">
            <div className="drawer-input-wrap" style={{ flex: 1 }}><input type="url" placeholder="https://hooks.example.com/…" style={{ width: '100%', fontFamily: "'JetBrains Mono',monospace", fontSize: '10.5px' }} /></div>
            <button className="drawer-save">Save</button>
          </div>
        </div>
        <div className="drawer-section">
          <div className="drawer-section-label">Notify on</div>
          <div className="drawer-row">
            <select className="drawer-select"><option>All status changes</option><option>Critical only</option><option>Warning + Critical</option></select>
            <button className="drawer-save">Save</button>
          </div>
        </div>
        <div className="drawer-section">
          <div className="drawer-section-label">Suppression window</div>
          <div className="drawer-row">
            <select className="drawer-select"><option>None</option><option>5 minutes</option><option>15 minutes</option><option>1 hour</option></select>
            <button className="drawer-save">Save</button>
          </div>
        </div>
      </>
    )
  }

  if (tab === 'Apdex') return (
    <>
      <p className="drawer-description">Thresholds are considered from most specific to least specific - if a threshold is set for a particular endpoint, other values are not considered for that endpoint. Setting a threshold to 0 effectively unsets it. A negative value means "remove from Apdex calculations".</p>
      <div className="drawer-section">
        <div className="drawer-section-label">Default Apdex Threshold</div>
        <div className="drawer-row">
          <div className="drawer-input-wrap"><input type="number" placeholder="300" /><span className="drawer-suffix">ms</span></div>
          <button className="drawer-save">Save</button>
        </div>
      </div>
      <div className="drawer-section">
        <div className="drawer-section-label">Default Apdex Threshold for Env</div>
        <select className="drawer-select"><option value="">UNSET</option><option>production</option><option>staging</option><option>development</option></select>
        <div className="drawer-row">
          <div className="drawer-input-wrap"><input type="number" placeholder="-" /><span className="drawer-suffix">ms</span></div>
          <button className="drawer-save">Save</button>
        </div>
      </div>
      <div className="drawer-section">
        <div className="drawer-section-label">Default Apdex Threshold for Service</div>
        <select className="drawer-select" defaultValue={svc?.id || ''}>
          <option value="">Select service</option>
          {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div className="drawer-row">
          <div className="drawer-input-wrap"><input type="number" placeholder="-" /><span className="drawer-suffix">ms</span></div>
          <button className="drawer-save">Save</button>
        </div>
      </div>
      <div className="drawer-section">
        <div className="drawer-section-label">Apdex Threshold for Endpoint</div>
        <select className="drawer-select">
          <option value="">Select endpoint</option>
          {redEndpoints.map(e => <option key={e.endpoint}>{e.endpoint}</option>)}
        </select>
        <div className="drawer-row">
          <div className="drawer-input-wrap"><input type="number" placeholder="-" /><span className="drawer-suffix">ms</span></div>
          <button className="drawer-save">Save</button>
        </div>
      </div>
    </>
  )

  if (tab === 'Thresholds') {
    const isRed = serviceSubTab === 'red'
    const desc = isRed
      ? <>Per-service RED metric threshold overrides. These supersede the global defaults set in Overview → Thresholds.</>
      : <>Override latency and error rate thresholds for <strong style={{ color: 'var(--text-primary)', fontFamily: "'JetBrains Mono',monospace" }}>{svc?.name}</strong>. These values drive KPI card coloring and alert state.</>
    const fields = isRed
      ? [['Response time - Warning', 150, 'ms'], ['Response time - Critical', 300, 'ms'], ['Error rate - Warning', 1, '%'], ['Error rate - Critical', 3, '%']]
      : [['p90 Latency - Warning', 150, 'ms'], ['p90 Latency - Critical', 300, 'ms'], ['Error Rate - Warning', 1, '%'], ['Error Rate - Critical', 3, '%']]
    return (
      <>
        <p className="drawer-description">{desc}</p>
        {fields.map(([label, val, suffix]) => (
          <div className="drawer-section" key={label}>
            <div className="drawer-section-label">{label}</div>
            <div className="drawer-row">
              <div className="drawer-input-wrap"><input type="number" defaultValue={val} /><span className="drawer-suffix">{suffix}</span></div>
              <button className="drawer-save">Save</button>
            </div>
          </div>
        ))}
      </>
    )
  }

  // The service's real rules (docs/alerts/DESIGN.md D13), where three mock
  // settings no rule ever read used to be.
  if (tab === 'Alerts') return <ServiceAlertsPanel serviceId={svc?.id} onLeave={onClose} />

  if (tab === 'Display') return (
    <>
      <p className="drawer-description">Set default display preferences for the RED tab on <strong style={{ color: 'var(--text-primary)', fontFamily: "'JetBrains Mono',monospace" }}>{svc?.name}</strong>.</p>
      <div className="drawer-section">
        <div className="drawer-section-label">Default view</div>
        <div className="drawer-row">
          <select className="drawer-select"><option>Table</option><option>Graph</option></select>
          <button className="drawer-save">Save</button>
        </div>
      </div>
      <div className="drawer-section">
        <div className="drawer-section-label">Max endpoints shown</div>
        <div className="drawer-row">
          <div className="drawer-input-wrap"><input type="number" defaultValue={10} /><span className="drawer-suffix">rows</span></div>
          <button className="drawer-save">Save</button>
        </div>
      </div>
    </>
  )

  return (
    <div className="drawer-empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" width="22" height="22">
        <circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
      <div className="drawer-empty-title">No settings here yet</div>
      <div className="drawer-empty-sub">Settings for this tab will appear in a future update.</div>
    </div>
  )
}
