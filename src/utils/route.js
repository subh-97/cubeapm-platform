// Which page, which service and tab, which trace: this part of App's state
// lives in the URL and nowhere else. App parses it from the location on every
// render and changes it by navigating, so a reload, a pasted link and the back
// button all land where the address bar says. A second copy in React state,
// pushed to the URL from an effect, is what made Back bounce: the effect saw
// the address change, found its copy disagreeing, and pushed the copy back.
//
// The service tab rides in the query string, as the production app does
// (/apm?service=…&tab=red): /service/notify-service?tab=red. Overview is the
// default and is left out, so a bare /service/:id still means Overview. The
// Detail tab is about one endpoint, and names it there too, under production's
// own key: /service/payment-service?tab=detail&endpoint=POST%20%2Fv1%2Fpayments.
// So a link to an endpoint can be copied, opened in a new tab or reloaded and
// still answer for the same one.
//
// A trace's dataset rides there too (production: /apm/inspect/<id>?datasource=
// mobile). A trace id alone does not say which store holds it — a device's
// request and a backend span are looked up in different places — so a mobile
// trace is /trace/<id>?datasource=mobile, and the backend, being the default,
// keeps the bare /trace/<id> it has always had.
//
// Errors and Browser own their whole query string instead, in the production
// app's own dialect (errorsUrl.js, browserUrl.js), so this module names only
// their paths. /browser is production's path too, so a link copied out of it
// (/browser?service=cubedemo-web&tab=traces…) lands here as it is. The newer
// sections follow it: /synthetic, /profiles, /mobile and /slo are production's
// paths, and their query strings are monitorsUrl.js's, profilesUrl.js's,
// mobileUrl.js's and slo/sloUrl.js's.

import { services } from '@/data/services'
import { endpointsOf } from '@/data/endpoints'
import { timeIn } from '@/utils/urlParams'

// The service page's views, in the order its tab strip shows them. The strip
// is built from this list, so a tab the URL can name is a tab the page has.
export const SERVICE_TABS = ['overview', 'red', 'detail', 'external', 'db', 'errors', 'runtime']
export const DEFAULT_SERVICE_TAB = 'overview'

const VIEW_PATHS = {
  home: '/home',
  logs: '/logs',
  traces: '/traces',
  mtraces: '/mobile-traces',
  explore: '/explore',
  errors: '/errors',
  browser: '/browser',
  infra: '/infrastructure',
  alerts: '/alerts',
  alertTemplates: '/alerts/templates',
  dashboards: '/dashboards',
  monitors: '/synthetic',
  profiles: '/profiles',
  profileDiff: '/profiles/diff',
  mobile: '/mobile',
  slo: '/slo',
  // Ours: production samples traces and has no page that shows it.
  sampling: '/traces/sampling',
}
const VIEW_FOR_PATH = new Map(Object.entries(VIEW_PATHS).map(([view, path]) => [path, view]))

// The first path segment after a prefix, so a trailing slash or a stray extra
// segment still names the same service or trace.
function segmentAfter(pathname, prefix) {
  const raw = pathname.slice(prefix.length).split('/')[0]
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

// A value in a query string this module writes whole. The apostrophe is escaped
// too: the address bar escapes it itself, and a spelling the browser changes
// would be corrected once for nothing.
const queryValue = v => encodeURIComponent(String(v)).replace(/'/g, '%27')

// The datasources a trace URL can name besides the default backend one. Any
// other value — a typo, or a dataset this build does not have — reads as the
// backend, the same way an unknown tab reads as Overview.
const TRACE_DATASOURCES = new Set(['mobile'])

function traceDatasource(search) {
  const ds = new URLSearchParams(search).get('datasource')
  return TRACE_DATASOURCES.has(ds) ? ds : null
}

// The endpoint a Detail tab's URL names, or '' when it names none and the tab
// opens on the service's own first. One the service does not have (a link that
// outlived a rename, or another service's route) reads as that first one: the
// page would otherwise draw figures for a request nobody ever made.
function serviceEndpointOf(serviceId, tab, endpoint) {
  if (tab !== 'detail' || !endpoint) return ''
  const known = endpointsOf(serviceId)
  return known.some(e => e.endpoint === endpoint) ? endpoint : known[0]?.endpoint ?? ''
}

// An unknown service falls back to the first one, which is the most severe
// (services are sorted critical-first), an unknown tab falls back to Overview,
// and a trace URL with no id to the list its datasource belongs to. Either way
// the result names something the page can render.
//
// The datasource key is only present on a mobile trace. A backend trace parses
// to exactly the shape it always has, so nothing that compares routes has to
// learn that `datasource: undefined` and no key at all mean the same thing.
export function parseRoute(pathname, search = '') {
  // Before the exact-path lookup, which would answer /infrastructure without
  // reading its query string. /infra is production's spelling of it.
  if (pathname === '/infra' || pathname === INFRA_BASE) {
    const infra = parseInfraPlace(search)
    return infra ? { view: 'infra', infra } : { view: 'infra' }
  }
  const page = VIEW_FOR_PATH.get(pathname)
  if (page) return { view: page }
  // Production's Query Insights paths (docs/query-insights/DESIGN.md D12):
  // the PostgreSQL fleet, an instance's Metrics, and its Query Insights with
  // production's slugs. Infra's other sources keep their state in App.
  if (pathname === PG_BASE || pathname.startsWith(`${PG_BASE}/`)) return { view: 'infra', pg: parsePgPath(pathname) }
  if (pathname.startsWith('/trace/')) {
    const traceId = segmentAfter(pathname, '/trace/')
    const datasource = traceDatasource(search)
    if (!traceId) return { view: datasource === 'mobile' ? 'mtraces' : 'traces' }
    return datasource ? { view: 'trace', traceId, datasource } : { view: 'trace', traceId }
  }
  // Production's Alerts paths (docs/alerts/DESIGN.md D14): /alerts/:id is a
  // rule, /alerts/new and /alerts/:id/edit the editor. Their query strings
  // (tab, rule_id, alert_id, …) are the pages' own, read by alertsUrl.js.
  // /alerts/templates is ours, the template catalogue; it is claimed, as
  // "new" is, before a segment can be read as a rule's id (ids are numeric).
  if (pathname.startsWith('/alerts/')) {
    const first = segmentAfter(pathname, '/alerts/')
    if (!first) return { view: 'alerts' }
    if (first === 'new') return { view: 'alertEditor', ruleId: null }
    if (first === 'templates') return { view: 'alertTemplates' }
    const second = segmentAfter(pathname, `/alerts/${pathname.slice('/alerts/'.length).split('/')[0]}/`)
    return second === 'edit' ? { view: 'alertEditor', ruleId: first } : { view: 'alertRule', ruleId: first }
  }
  // Production's Dashboards paths (docs/decisions/dashboards.md): /dashboards/:id
  // is a dashboard, /dashboards/new and /dashboards/:id/edit the builder. The
  // builder's own query string (?panel=…) is the page's.
  if (pathname.startsWith('/dashboards/')) {
    const first = segmentAfter(pathname, '/dashboards/')
    if (!first) return { view: 'dashboards' }
    if (first === 'new') return { view: 'dashboardEditor', dashboardId: null }
    const second = segmentAfter(pathname, `/dashboards/${pathname.slice('/dashboards/'.length).split('/')[0]}/`)
    return second === 'edit' ? { view: 'dashboardEditor', dashboardId: first } : { view: 'dashboard', dashboardId: first }
  }
  // Production's Monitors paths (docs/monitors/DESIGN.md 4), in the shape of
  // the Alerts ones: /synthetic/:id is a monitor, /synthetic/new and
  // /synthetic/:id/edit its form.
  if (pathname.startsWith('/synthetic/')) {
    const first = segmentAfter(pathname, '/synthetic/')
    if (!first) return { view: 'monitors' }
    if (first === 'new') return { view: 'monitorEditor', monitorId: null }
    const second = segmentAfter(pathname, `/synthetic/${pathname.slice('/synthetic/'.length).split('/')[0]}/`)
    return second === 'edit' ? { view: 'monitorEditor', monitorId: first } : { view: 'monitor', monitorId: first }
  }
  // Production's Profiles paths (docs/profiles/DESIGN.md 4). `diff` is claimed
  // before a segment can be read as a profile's id (`<start in ns>:<hash>`).
  if (pathname.startsWith('/profiles/')) {
    const first = segmentAfter(pathname, '/profiles/')
    if (!first) return { view: 'profiles' }
    return first === 'diff' ? { view: 'profileDiff' } : { view: 'profile', profileId: first }
  }
  // One page each, with no paths under them. The slash is part of the test:
  // /mobile-traces is another page.
  if (pathname.startsWith('/mobile/')) return { view: 'mobile' }
  if (pathname.startsWith('/slo/')) return { view: 'slo' }
  // Traces itself has nothing else under its path, so /traces/<anything else>
  // is no page, as it always was.
  if (pathname.startsWith(`${VIEW_PATHS.sampling}/`)) return { view: 'sampling' }
  if (pathname.startsWith('/service/')) {
    const id = segmentAfter(pathname, '/service/')
    const params = new URLSearchParams(search)
    const tab = params.get('tab')
    const serviceId = services.some(s => s.id === id) ? id : services[0].id
    const serviceSubTab = SERVICE_TABS.includes(tab) ? tab : DEFAULT_SERVICE_TAB
    return {
      view: 'service',
      serviceId,
      serviceSubTab,
      serviceEndpoint: serviceEndpointOf(serviceId, serviceSubTab, params.get('endpoint')),
    }
  }
  return { view: 'home' }
}

/**
 * A service's page, on a tab, and on its Detail tab on an endpoint. No other
 * tab is about one endpoint, so none of them carries it.
 */
export function serviceUrl(serviceId, subTab = DEFAULT_SERVICE_TAB, endpoint = '') {
  const path = `/service/${encodeURIComponent(serviceId)}`
  if (!subTab || subTab === DEFAULT_SERVICE_TAB) return path
  const url = `${path}?tab=${encodeURIComponent(subTab)}`
  return subTab === 'detail' && endpoint ? `${url}&endpoint=${queryValue(endpoint)}` : url
}

export function traceUrl(traceId, datasource) {
  const path = `/trace/${encodeURIComponent(traceId)}`
  return TRACE_DATASOURCES.has(datasource) ? `${path}?datasource=${datasource}` : path
}

/** A rule's page, as production spells it. */
export const alertRuleUrl = ruleId => `/alerts/${encodeURIComponent(ruleId)}`

/** The rule editor: a rule's, or a new one's. */
export const alertEditorUrl = ruleId => (ruleId == null || ruleId === '' ? '/alerts/new' : `${alertRuleUrl(ruleId)}/edit`)

/** A dashboard, as production spells it. */
export const dashboardUrl = id => `/dashboards/${encodeURIComponent(id)}`
export const dashboardEditUrl = id => `${dashboardUrl(id)}/edit`
export const DASHBOARD_NEW_URL = '/dashboards/new'
export const DASHBOARDS_URL = '/dashboards'

/** Smart sampling. Its query string (service, drawer) is the page's own. */
export const SAMPLING_URL = VIEW_PATHS.sampling

/** The monitors, one of them, and the form that makes or edits one. */
export const MONITORS_URL = '/synthetic'
export const MONITOR_NEW_URL = '/synthetic/new'
export const monitorUrl = id => `/synthetic/${encodeURIComponent(id)}`
export const monitorEditUrl = id => `${monitorUrl(id)}/edit`

/**
 * A profile. Its id is `<start in ns>:<hash>`, and the colon is left as it is:
 * a path may hold one, production writes it so, and an escaped one would be a
 * second spelling for App to correct, which reads as a new page. Every link to
 * a profile is built here.
 */
export const profileUrl = id => `/profiles/${encodeURIComponent(id).replace(/%3A/gi, ':')}`

/* ============ Infrastructure: Kafka, Nginx and the message queues ============ */

const INFRA_BASE = '/infrastructure'

// The sources whose place is in the query string, under production's own keys
// (docs/infra/DESIGN-kafka-nginx.md 4): `section` is the cluster, the broker or
// the host, `section2` a topic or a queue. The rest keep their state in App.
//
// `tab` is production's word for the source in an address, `source` this app's
// id for it (INFRA_SOURCES), and `levels` how far a place goes into it. The two
// names meet here and nowhere else. Queues, one page over every message system,
// is ours, and has nothing inside it: a row leads to its own system's page.
const INFRA_PLACES = [
  { tab: 'kafka', source: 'kafka', levels: 2 },
  { tab: 'nginx', source: 'nginx', levels: 1 },
  { tab: 'queues', source: 'queues', levels: 0 },
  { tab: 'rabbitmq', source: 'rabbit', levels: 2 },
  { tab: 'aws-amq', source: 'aws-amazonmq', levels: 2 },
  { tab: 'aws-msk', source: 'aws-msk', levels: 2 },
]
// Maps, not objects: `tab=constructor` must not find anything.
const PLACE_FOR_TAB = new Map(INFRA_PLACES.map(p => [p.tab, p]))
const PLACE_FOR_SOURCE = new Map(INFRA_PLACES.map(p => [p.source, p]))

/** Whether a source has an address of its own here, for infraUrl to print. */
export const hasInfraPlace = source => PLACE_FOR_SOURCE.has(source)

// Null unless the URL names one of them. A topic only means something inside
// its cluster, and Nginx has nothing below a host. `time` is there only when
// the link carries a range, as a trace's datasource is there only on a mobile
// one: App applies it once and the corrected address drops it.
function parseInfraPlace(search) {
  const params = new URLSearchParams(search)
  const known = PLACE_FOR_TAB.get(params.get('tab'))
  if (!known) return null
  const { source, levels } = known
  const section = levels > 0 ? params.get('section') || null : null
  const time = timeIn(params)
  return {
    source,
    section,
    section2: levels > 1 && section ? params.get('section2') || null : null,
    ...(time ? { time } : null),
  }
}

/** The one URL such a place is spelled as. Never the time range. */
export function infraUrl({ source, section = null, section2 = null }) {
  const { tab, levels } = PLACE_FOR_SOURCE.get(source)
  const url = `${INFRA_BASE}?tab=${tab}`
  if (!section || levels < 1) return url
  const inside = `${url}&section=${queryValue(section)}`
  return section2 && levels > 1 ? `${inside}&section2=${queryValue(section2)}` : inside
}

/* ============ PostgreSQL Query Insights ============ */

const PG_BASE = '/infrastructure/postgresql'

/** The instance page's tabs, in their order, and the one an instance opens
 * on: Metrics, first and the default, as production has it (DESIGN.md D1 and
 * its "As built"). */
export const PG_TABS = ['metrics', 'top-queries', 'query', 'locks', 'active']
export const DEFAULT_PG_TAB = 'metrics'

const decodeSeg = seg => {
  try {
    return decodeURIComponent(seg)
  } catch {
    return seg
  }
}

// `…/<instance>` opens the default tab (Metrics). `…/<instance>/insights` is
// Top Queries, and `dimensions` (production's Waits & Dimensions) lands there
// too, its table being Top Queries' legend now. `top-queries/<id>` is a query;
// `active-queries` is ours, production's slug for that tab not having been
// captured.
function parsePgPath(pathname) {
  const [instance, area, section, sub] = pathname.slice(PG_BASE.length).split('/').filter(Boolean).map(decodeSeg)
  if (!instance) return { instance: null, tab: DEFAULT_PG_TAB, queryId: null }
  if (area === 'metrics') return { instance, tab: 'metrics', queryId: null }
  if (area === 'insights') {
    if (section === 'top-queries' && sub) return { instance, tab: 'query', queryId: sub }
    if (section === 'locks') return { instance, tab: 'locks', queryId: null }
    if (section === 'active-queries') return { instance, tab: 'active', queryId: null }
    return { instance, tab: 'top-queries', queryId: null }
  }
  return { instance, tab: DEFAULT_PG_TAB, queryId: null }
}

/** The one URL a PostgreSQL route is spelled as. */
export function pgUrl({ instance = null, tab = DEFAULT_PG_TAB, queryId = null } = {}) {
  if (!instance) return PG_BASE
  const base = `${PG_BASE}/${encodeURIComponent(instance)}`
  if (tab === 'metrics') return `${base}/metrics`
  if (tab === 'locks') return `${base}/insights/locks`
  if (tab === 'active') return `${base}/insights/active-queries`
  if (tab === 'query') return queryId ? `${base}/insights/top-queries/${encodeURIComponent(queryId)}` : `${base}/insights`
  return `${base}/insights`
}

// The one URL a route is spelled as.
export function routeUrl(route) {
  if (route.view === 'infra' && route.pg) return pgUrl(route.pg)
  if (route.view === 'infra' && route.infra) return infraUrl(route.infra)
  if (route.view === 'service') return serviceUrl(route.serviceId, route.serviceSubTab, route.serviceEndpoint)
  if (route.view === 'trace') return traceUrl(route.traceId, route.datasource)
  if (route.view === 'alertRule') return alertRuleUrl(route.ruleId)
  if (route.view === 'alertEditor') return alertEditorUrl(route.ruleId)
  if (route.view === 'dashboard') return dashboardUrl(route.dashboardId)
  if (route.view === 'dashboardEditor') return route.dashboardId == null ? DASHBOARD_NEW_URL : dashboardEditUrl(route.dashboardId)
  if (route.view === 'monitor') return monitorUrl(route.monitorId)
  if (route.view === 'monitorEditor') return route.monitorId == null ? MONITOR_NEW_URL : monitorEditUrl(route.monitorId)
  if (route.view === 'profile') return profileUrl(route.profileId)
  return VIEW_PATHS[route.view] ?? VIEW_PATHS.home
}

// What App corrects the address to. On a service, a trace, or an Infrastructure
// source with a place in the query string it owns the whole URL — the path and
// the keys that routeUrl prints; appending the search on top would spell the
// datasource twice, and the second copy would be read back as part of the
// first. A trace URL with no id hands
// over to a list, and the ?datasource= that picked which list was the trace
// view's, so it is not carried onto the list either; nor is what followed
// production's /infra, whose other tabs this app opens from its own list.
// Anywhere else it owns only the path: the query string is the page's (the
// Errors page keeps its filters there), so it is carried across untouched
// rather than stripped.
export function canonicalUrl(pathname, search = '') {
  const route = parseRoute(pathname, search)
  const url = routeUrl(route)
  const ownsQuery = route.view === 'service' || route.view === 'trace' || Boolean(route.infra)
    || pathname.startsWith('/trace/') || pathname === '/infra'
  return ownsQuery ? url : url + search
}
