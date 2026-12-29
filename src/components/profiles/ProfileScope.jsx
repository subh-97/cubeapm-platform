import AppLink from '@/components/shared/AppLink'
import ScopeBar from '@/components/shared/ScopeBar'
import { formatAmount, shortId } from '@/utils/profileFormat'
import { NO_ENDPOINT } from '@/utils/profilesUrl'
import { serviceUrl, traceUrl } from '@/utils/route'

/**
 * What a profile has been cut down to, one strip for a trace and one for
 * endpoints, each with the way back to all of it (docs/profiles/DESIGN.md 3.2).
 *
 *   inTrace    { name, durationMs } of the service's part of the trace, or null
 *              when it did not run then
 *   onShowAll  { trace, endpoints }, what drops each
 */
export default function ProfileScope({ look, whole, inTrace, onOpenTrace, onOpenEndpoint, onShowAll }) {
  const { profile, unit, state, tree } = look
  const { trace_id, endpoint } = state
  const one = endpoint.length === 1 ? endpoint[0] : ''
  return (
    <>
      {trace_id && (
        <ScopeBar
          label={<>Only the samples of trace <span className="rt-scope-host" title={trace_id}>{shortId(trace_id)}</span></>}
          detail={inTrace ? `${inTrace.name}, ${formatAmount(inTrace.durationMs * 1e6, 'ns')}` : null}
          action={<AppLink className="rt-scope-link" href={traceUrl(trace_id)} onOpen={() => onOpenTrace(trace_id)}>Open trace</AppLink>}
          onClear={onShowAll.trace}
          clearLabel="Show all samples"
        />
      )}
      {endpoint.length > 0 && (
        <ScopeBar
          label={one === NO_ENDPOINT ? 'Only samples outside a request'
            : one ? <>Only <span className="rt-scope-host">{one}</span></>
              : <span title={endpoint.map(e => (e === NO_ENDPOINT ? 'Outside a request' : e)).join('\n')}>Only {endpoint.length} endpoints</span>}
          detail={`${formatAmount(tree.value, unit)} of ${formatAmount(whole, unit)}`}
          action={one && one !== NO_ENDPOINT
            ? <AppLink className="rt-scope-link" href={serviceUrl(profile.service, 'detail', one)} onOpen={() => onOpenEndpoint(one)}>Open endpoint</AppLink>
            : null}
          onClear={onShowAll.endpoints}
          clearLabel="Show all endpoints"
        />
      )}
    </>
  )
}
