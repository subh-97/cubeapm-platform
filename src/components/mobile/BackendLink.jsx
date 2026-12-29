import { serviceUrl } from '@/utils/route'
import MobLink from './MobLink'
import { backendSentence } from './mobileLabels'

/**
 * The service that answers a call, opened on that endpoint. Its title says how
 * the service itself is doing: a reader who lands there meets a much smaller
 * error rate than the one they left, and should know why before they go.
 *
 *   backend  { service, endpoint, errPct }
 *   errPct   how often the call fails on phones
 */
export default function BackendLink({ backend, errPct, page, children }) {
  const { service, endpoint } = backend
  return (
    <MobLink
      href={serviceUrl(service, 'detail', endpoint)}
      onOpen={() => page.openService(backend)}
      title={[`Open ${service} on ${endpoint}.`, backendSentence(backend, errPct)].filter(Boolean).join(' ')}
    >
      {children ?? service}
    </MobLink>
  )
}
