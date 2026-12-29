import { SAMPLING_URL } from '@/utils/route'
import { encodeValue } from '@/utils/searchParams'
import { paramsOf, text } from '@/utils/urlParams'

/**
 * Smart sampling's address: `service`, the one the page is narrowed to, and
 * `drawer=settings` while the settings are open. As on the SLO page the URL is
 * the only copy, and a service this app does not know is kept, for the page to
 * answer.
 */
const SETTINGS = 'settings'

export function parseSamplingSearch(search = '') {
  const params = paramsOf(search)
  return {
    service: text(params.get('service')),
    drawer: params.get('drawer') === SETTINGS ? SETTINGS : '',
  }
}

export function samplingSearch({ service = '', drawer = '' } = {}) {
  const parts = []
  if (text(service)) parts.push(`service=${encodeValue(text(service))}`)
  if (drawer === SETTINGS) parts.push(`drawer=${SETTINGS}`)
  return parts.length ? `?${parts.join('&')}` : ''
}

export const samplingUrl = state => SAMPLING_URL + samplingSearch(state)
