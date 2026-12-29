import { encodeValue } from '@/utils/searchParams'
import { oneOf, paramsOf, text, timeIn } from '@/utils/urlParams'

/**
 * The Mobile page's URL (docs/mobile/DESIGN.md 4): which app, which tab, the
 * filters over all of them, and what is open or picked on the one showing.
 *
 *   state = { service, tab, sv, filters, section, endpoint, crash_location,
 *             anr_description, view, pick, group, by, sample, trail, q, time }
 *
 * A state's keys are the address's own, so a link from another page is written
 * the way the address bar shows it:
 * openLink({ view: 'mobile', tab: 'crashes', crash_location: v }).
 *
 * `service`, `tab`, `sv`, `filters`, `section`, `endpoint`, `crash_location`
 * and `anr_description` are production's, key for key and value for value, so a
 * link copied out of it opens the same screen; the rest are this app's, so that
 * a reload keeps what was picked. As on the Browser page (utils/browserUrl.js)
 * the URL is the only copy: the page parses it on every render and corrects it
 * to the one spelling written here, which only settles if parsing that spelling
 * prints it again.
 */

export const MOBILE_PATH = '/mobile'

// Production's tab ids, in the order the strip shows them.
export const MOBILE_TABS = ['overview', 'external', 'crashes', 'errors', 'anr', 'devices', 'os', 'release-versions']
const DEFAULT_TAB = MOBILE_TABS[0]

/** What the filter bar can narrow by, in production's names for them. */
export const MOBILE_FILTER_FIELDS = ['os_name', 'os_version', 'device_model', 'countryCode', 'connectionType']
export const MOBILE_FILTER_OPERATORS = ['=', '!=', 'in', '!in']

// The first of each is the default, and is left out of the address.
export const MOBILE_VIEWS = ['table', 'graph']
export const MOBILE_ERROR_GROUPS = ['status', 'path', 'kind']
export const MOBILE_BREAKDOWNS = ['device', 'os', 'release']
export const MOBILE_TRAILS = ['newest', 'oldest']

const PICK_TABS = ['devices', 'os', 'release-versions']

// Another spelling of a field the filters know. An app's version is not one of
// them: it is the page's own Release control, `sv`.
const FIELD_ALIASES = new Map([['country_code', 'countryCode']])
export const VERSION_FIELD = 'service.version'

// The same filter in the explorer's words, for Open in Mobile Traces.
const TRACES_OPS = new Map([['=', 'eq'], ['!=', 'neq'], ['in', 'in'], ['!in', 'not_in']])

// What only means something on one tab, or inside what that tab has open, is
// read and written there alone: a crash's name left behind on Devices would sit
// in every address copied from it and say nothing. One pass, used both ways, so
// the two directions cannot disagree about what belongs where.
function onItsTab(s) {
  const section = s.tab === 'external' ? text(s.section) : ''
  const crash_location = s.tab === 'crashes' ? text(s.crash_location) : ''
  const anr_description = s.tab === 'anr' ? text(s.anr_description) : ''
  const fatal = Boolean(crash_location || anr_description)
  return {
    service: text(s.service),
    tab: s.tab,
    sv: text(s.sv),
    filters: s.filters ?? [],
    section,
    endpoint: section ? text(s.endpoint) : '',
    crash_location,
    anr_description,
    view: oneOf(MOBILE_VIEWS, s.view, MOBILE_VIEWS[0]),
    pick: PICK_TABS.includes(s.tab) ? text(s.pick) : '',
    group: s.tab === 'errors' ? oneOf(MOBILE_ERROR_GROUPS, s.group, MOBILE_ERROR_GROUPS[0]) : MOBILE_ERROR_GROUPS[0],
    by: fatal ? oneOf(MOBILE_BREAKDOWNS, s.by, MOBILE_BREAKDOWNS[0]) : MOBILE_BREAKDOWNS[0],
    sample: fatal ? text(s.sample) : '',
    trail: fatal ? oneOf(MOBILE_TRAILS, s.trail, MOBILE_TRAILS[0]) : MOBILE_TRAILS[0],
    // Overview is the one tab with no list to search.
    q: s.tab === DEFAULT_TAB ? '' : text(s.q),
  }
}

/**
 * Filters → the ones Mobile Traces takes, `{ field, op, value }`, the release
 * among them: openLink({ view: 'mtraces', filters }).
 */
export function mobileTracesFilters({ filters = [], sv = '' } = {}) {
  const out = []
  for (const { field, operator, values } of filters) {
    const op = TRACES_OPS.get(operator)
    if (!op || !values?.length) continue
    out.push({ field, op, value: operator === '=' || operator === '!=' ? values[0] : [...values] })
  }
  if (text(sv)) out.push({ field: VERSION_FIELD, op: 'eq', value: text(sv) })
  return out
}

const isPlain = v => v != null && typeof v === 'object' && !Array.isArray(v)

// `filters`, as a link carries it, into the ones the page applies and the names
// of the ones it cannot. All or nothing on the shape: half a filter list that
// did not parse would narrow the page by something the link never meant.
function readFilters(raw, sv) {
  const none = { filters: [], sv, dropped: null }
  if (!text(raw)) return none
  let list
  try {
    list = JSON.parse(raw)
  } catch {
    list = null
  }
  if (!Array.isArray(list) || !list.every(f => isPlain(f) && typeof f.field === 'string' && f.field)) {
    return { ...none, dropped: { unreadable: true, fields: [], known: [], filters: [] } }
  }
  const filters = []
  const fields = []
  const known = []
  let release = sv
  for (const { field: spelled, operator, values } of list) {
    const field = FIELD_ALIASES.get(spelled) ?? spelled
    const usable = MOBILE_FILTER_OPERATORS.includes(operator) && Array.isArray(values)
      && values.length > 0 && values.every(v => typeof v === 'string' && v !== '')
    // One release is what `sv` says. Two of them, or every release but one, it
    // cannot, and neither can it say a release other than the one it names.
    if (usable && field === VERSION_FIELD && (operator === '=' || (operator === 'in' && values.length === 1))
      && (!release || release === values[0])) {
      release = values[0]
      continue
    }
    if (!usable || !MOBILE_FILTER_FIELDS.includes(field)) {
      if (!fields.includes(spelled)) fields.push(spelled)
      if (field === VERSION_FIELD || MOBILE_FILTER_FIELDS.includes(field)) known.push({ spelled, field, operator, values: Array.isArray(values) ? values : [] })
      continue
    }
    // Production compares `=` and `!=` with the first value alone.
    filters.push({ field, operator, values: operator === '=' || operator === '!=' ? values.slice(0, 1) : [...new Set(values)] })
  }
  if (!fields.length) return { filters, sv: release, dropped: null }
  // The whole of the link's filter, in Mobile Traces' words. A number or a
  // boolean is a value there, where every value is compared as text.
  const whole = list.map(f => ({
    field: FIELD_ALIASES.get(f.field) ?? f.field,
    operator: f.operator,
    values: (Array.isArray(f.values) ? f.values : [f.values]).filter(v => ['string', 'number', 'boolean'].includes(typeof v) && v !== '').map(String),
  }))
  const named = whole.some(f => f.field === VERSION_FIELD && f.operator === '=' && f.values[0] === sv)
  return { filters, sv: release, dropped: { unreadable: false, fields, known, filters: mobileTracesFilters({ filters: whole, sv: named ? '' : sv }) } }
}

/**
 * URL search string → `{ state, dropped }`.
 *
 * `appIds` is the page's apps, first one first: a service it does not have, or
 * none, reads as that one. Without it the service is read as written.
 *
 * `sectionFor(service, path)` names the External endpoint that serves a path,
 * for production's older link to one: `tab=detail&endpoint=/v1/tokens` names
 * the path and not the host. Without an answer the link opens the External
 * list.
 *
 * `dropped` is null, or what the link filtered by and this page cannot:
 *   { unreadable, fields, known, filters }
 * `fields` are the names to say, as the link spells them, and `known` the
 * conditions among them on something Mobile does filter by, only not like that:
 * [{ spelled, field, operator, values }]. `filters` is the
 * link's whole filter for Mobile Traces, which can apply it all. `unreadable`
 * is a `filters` that is not a list of filters, with nothing to name. The
 * corrected address drops nothing when it is read again, so it is said once.
 *
 * `state.time` is the range the link carries (utils/urlParams.js `timeIn`), for
 * App to apply once, or null.
 * Everything else a link brings (`env`, `refresh`, `account`, `section2`,
 * `host`) changes nothing on screen and is read past.
 */
export function parseMobileSearch(search = '', appIds = null, sectionFor = null) {
  const params = paramsOf(search)
  const ids = appIds == null ? null : [...appIds]
  const named = text(params.get('service'))
  const service = ids == null || ids.includes(named) ? named : (ids[0] ?? '')

  const asked = params.get('tab')
  const detail = asked === 'detail'
  const endpoint = text(params.get('endpoint'))
  let section = text(params.get('section'))
  if (detail && endpoint && !section) section = text(sectionFor?.(service, endpoint))

  const { filters, sv, dropped } = readFilters(params.get('filters'), text(params.get('sv')))
  const read = key => params.get(key)
  return {
    state: {
      ...onItsTab({
        service,
        // includes, not a lookup on an object: `tab=toString` names no tab.
        tab: detail ? 'external' : oneOf(MOBILE_TABS, asked, DEFAULT_TAB),
        sv, filters, section, endpoint,
        crash_location: read('crash_location'), anr_description: read('anr_description'),
        view: read('view'), pick: read('pick'), group: read('group'),
        by: read('by'), sample: read('sample'), trail: read('trail'), q: read('q'),
      }),
      time: timeIn(params),
    },
    dropped,
  }
}

/**
 * State → search string, keys in one order and defaults left out. The app and
 * the tab are always written: a link then stays on them whatever becomes the
 * default. `time` is never written; it is App's.
 */
export function mobileSearch(state = {}) {
  const s = onItsTab({ ...state, tab: oneOf(MOBILE_TABS, state?.tab, DEFAULT_TAB) })
  const parts = []
  const put = (key, value) => { if (value) parts.push(`${key}=${encodeValue(value)}`) }
  const putUnless = (key, value, usual) => { if (value !== usual) put(key, value) }
  put('service', s.service)
  put('tab', s.tab)
  put('sv', s.sv)
  if (s.filters.length) put('filters', JSON.stringify(s.filters.map(({ field, operator, values }) => ({ field, operator, values }))))
  put('section', s.section)
  put('endpoint', s.endpoint)
  put('crash_location', s.crash_location)
  put('anr_description', s.anr_description)
  putUnless('view', s.view, MOBILE_VIEWS[0])
  put('pick', s.pick)
  putUnless('group', s.group, MOBILE_ERROR_GROUPS[0])
  putUnless('by', s.by, MOBILE_BREAKDOWNS[0])
  put('sample', s.sample)
  putUnless('trail', s.trail, MOBILE_TRAILS[0])
  put('q', s.q)
  return `?${parts.join('&')}`
}

/** State → the Mobile page's one spelling of it, path and all. */
export const mobileUrl = state => MOBILE_PATH + mobileSearch(state)

/**
 * The state after changing tab: the app, the release, the filters and Table or
 * Graph go along, and what was open, picked or searched on the last tab does
 * not.
 */
export const mobileOnTab = ({ service, sv, filters, view }, tab) => ({ service, tab, sv, filters, view })
