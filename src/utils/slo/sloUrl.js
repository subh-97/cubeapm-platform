import { encodeValue } from '@/utils/searchParams'
import { SLO_STATES } from '@/utils/slo/sloState'
import { oneOf, paramsOf, text } from '@/utils/urlParams'

/**
 * The SLO page's URL (docs/slo/DESIGN.md 4):
 *
 *   state = { tab, service, last, per, state, endpoint, drawer }
 *
 * `tab` and `service` are production's keys, value for value, so a link copied
 * out of it opens the same view. The rest are this app's own, so that the whole
 * view, an open drawer included, is in the address. As on the Browser page
 * (utils/browserUrl.js) the URL is the only copy: the page parses it on every
 * render and corrects it to the one spelling written here.
 *
 * Production's `env`, `account`, `time` and `refresh` are read past. `time` is
 * not even kept for App, as other pages keep it: an SLO counts whole days,
 * weeks or months, never the range in the header.
 */

export const SLO_PATH = '/slo'

export const SLO_TABS = ['latency', 'error', 'downtime']
export const SLO_PERIODS = ['days', 'weeks', 'months']
const STATE_IDS = SLO_STATES.map(s => s.id)

/** How many periods the table can show, and shows unless told otherwise. */
export const SLO_LAST = Object.freeze({ min: 1, max: 40, default: 7 })

// Production's word for "every service", which this page says by naming none.
const ALL_SERVICES = 'ALL'
const TARGETS_DRAWER = 'targets'

function lastOf(v) {
  const n = Math.trunc(Number(text(v) || NaN))
  return Number.isFinite(n) ? Math.min(SLO_LAST.max, Math.max(SLO_LAST.min, n)) : SLO_LAST.default
}

/**
 * URL search string → state, plus `missing`.
 *
 * `endpointsOf` is the catalogue's lookup (data/endpoints.js). With it, an
 * endpoint the service does not have is left out of the state and named in
 * `missing`, so the page can say so before it corrects the address; without a
 * service to belong to, one is left out the same way. A service this app does
 * not know is kept: the page answers it with an empty state of its own.
 *
 * An endpoint's drawer and the targets drawer cannot both be open, and the
 * endpoint is the more particular ask, so it wins.
 */
export function parseSloSearch(search = '', endpointsOf = null) {
  const params = paramsOf(search)
  const named = text(params.get('service'))
  const service = named === ALL_SERVICES ? '' : named
  const asked = text(params.get('endpoint'))
  const known = Boolean(asked && service && (!endpointsOf || endpointsOf(service).some(e => e.endpoint === asked)))
  return {
    tab: oneOf(SLO_TABS, params.get('tab'), SLO_TABS[0]),
    service,
    last: lastOf(params.get('last')),
    per: oneOf(SLO_PERIODS, params.get('per'), SLO_PERIODS[0]),
    state: oneOf(STATE_IDS, params.get('state'), ''),
    endpoint: known ? asked : '',
    drawer: !known && params.get('drawer') === TARGETS_DRAWER ? TARGETS_DRAWER : '',
    missing: known ? '' : asked,
  }
}

/** State → search string, keys in one order and defaults left out. */
export function sloSearch({
  tab = SLO_TABS[0], service = '', last = SLO_LAST.default, per = SLO_PERIODS[0], state = '', endpoint = '', drawer = '',
} = {}) {
  const parts = []
  const put = (key, value) => { if (value) parts.push(`${key}=${encodeValue(value)}`) }
  const id = text(service) === ALL_SERVICES ? '' : text(service)
  const count = lastOf(last)
  const at = id ? text(endpoint) : ''
  if (tab !== SLO_TABS[0]) put('tab', oneOf(SLO_TABS, tab, ''))
  put('service', id)
  if (count !== SLO_LAST.default) put('last', count)
  if (per !== SLO_PERIODS[0]) put('per', oneOf(SLO_PERIODS, per, ''))
  put('state', oneOf(STATE_IDS, state, ''))
  put('endpoint', at)
  if (!at && drawer === TARGETS_DRAWER) put('drawer', TARGETS_DRAWER)
  return parts.length ? `?${parts.join('&')}` : ''
}

/** State → the SLO page's one spelling of it, path and all. */
export const sloUrl = state => SLO_PATH + sloSearch(state)

/**
 * The state after picking another service, '' for all of them. The state filter
 * and the open endpoint belonged to the service left behind.
 */
export const sloForService = (state, service) => ({ ...state, service, state: '', endpoint: '' })
