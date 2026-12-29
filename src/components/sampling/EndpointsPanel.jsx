import { useMemo } from 'react'
import AppLink from '@/components/shared/AppLink'
import InfoTip from '@/components/shared/InfoTip'
import { SortableTable } from '@/components/shared/SortableTable'
import { WINDOW_MIN } from '@/data/sampling'
import { serviceUrl } from '@/utils/route'
import ShareBar from './ShareBar'
import { count, duration, reasonMeta, reasonsIn, share } from './samplingText'

const reasonsText = row => reasonsIn(row).filter(r => row.reasons[r] > 0).map(r => `${reasonMeta(r).label} ${count(row.reasons[r])}`).join(', ')

/**
 * What the sampler makes of each endpoint, the one with the most gone wrong
 * first (samplingForWindow's order). An endpoint opens its Detail tab, and on
 * the page for every service a service's name narrows it to that one.
 */
export default function EndpointsPanel({ rows, scoped, settings, serviceHref, onService, onEndpoint }) {
  const columns = useMemo(() => [
    ...(scoped ? [] : [{
      key: 'service', label: 'Service', align: 'left', mono: true,
      render: r => <AppLink className="smp-link" href={serviceHref(r.service)} onOpen={() => onService(r.service)}>{r.service}</AppLink>,
    }]),
    {
      key: 'endpoint', label: 'Endpoint', align: 'left', mono: true, clip: 230, title: r => r.endpoint,
      render: r => <AppLink className="smp-link" href={serviceUrl(r.service, 'detail', r.endpoint)} onOpen={() => onEndpoint(r)}>{r.endpoint}</AppLink>,
    },
    {
      key: 'seen', label: 'Requests',
      info: <InfoTip label="About Requests">Only the endpoints in this table are counted. A service can answer others as well, which the total on its own page includes.</InfoTip>,
      render: r => count(r.seen),
    },
    { key: 'kept', label: 'Kept', render: r => count(r.kept) },
    {
      key: 'share', label: 'Kept share',
      render: r => <span className="smp-share" title={reasonsText(r)}><ShareBar result={r} /><span>{share(r.kept, r.seen)}</span></span>,
    },
    {
      key: 'errorsKept', label: 'Failed requests kept',
      render: r => (r.errors
        ? <span title={`${count(r.kindsKept)} of ${count(r.kinds)} ${r.kinds === 1 ? 'kind' : 'kinds'} of error`}>{count(r.errorsKept)} of {count(r.errors)}</span>
        : <span className="smp-quiet">None</span>),
    },
    {
      key: 'slowMs', label: 'Slow over',
      info: <InfoTip label="About Slow over">The endpoint&apos;s own usual 99th percentile, with nothing wrong. A request that takes longer is slow, and its trace is kept.</InfoTip>,
      render: r => <span title={`${count(r.slow)} took longer. Its middle request usually takes ${duration(r.usualMs)}.`}>{duration(r.slowMs)}</span>,
    },
  ], [scoped, serviceHref, onService, onEndpoint])
  return (
    <section className="panel smp-endpoints" aria-label="By endpoint">
      <div className="panel-head">
        <div className="panel-head-left">By endpoint</div>
        {!settings.disabled && (
          <span className="hint">
            Slow is judged against each endpoint&apos;s own usual latency, and {settings.errorCount
              ? `each kind of error keeps up to ${count(settings.errorCount)} every ${WINDOW_MIN} minutes.`
              : 'an error keeps fewer the more it repeats.'}
          </span>
        )}
      </div>
      <SortableTable className="smp-table" columns={columns} rows={rows} rowKey={r => r.key} />
    </section>
  )
}
