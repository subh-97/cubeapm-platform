import { clsx } from 'clsx'
import AppLink from '@/components/shared/AppLink'
import { statusForHttpStatus } from '@/utils/status'
import { traceUrl } from '@/utils/route'
import { formatLocal } from '@/utils/timeRange'
import { duration, reasonMeta, whyText } from './samplingText'

function Decision({ d }) {
  return (
    <>
      <time className="smp-time" dateTime={new Date(d.timeMs).toISOString()}>{formatLocal(d.timeMs, 'HH:mm:ss')}</time>
      <span className={clsx('smp-chip', d.kept && 'is-kept')}>{d.kept ? 'Kept' : 'Dropped'}</span>
      <span className="smp-what">
        <span className="smp-request"><span className="mono">{d.endpoint}</span><span className="smp-service">{d.service}</span></span>
        <span className="smp-why">
          <span className="smp-swatch" style={{ background: reasonMeta(d.reason).color }} aria-hidden="true" />
          {d.kept && <b>{reasonMeta(d.reason).label}</b>}
          <span className="smp-why-text">{whyText(d)}</span>
        </span>
      </span>
      <span className="smp-outcome">
        <span>{duration(d.durationMs)}</span>
        <span className={`smp-status ${statusForHttpStatus(d.status)}`}>{d.status}</span>
      </span>
    </>
  )
}

/**
 * The newest few decisions for each reason (latestDecisions), one trace a row.
 * A kept one opens its trace. A dropped one is no link: there is nothing left
 * of it but what is counted. `trailing` is whether the range runs up to now:
 * the last five minutes of one that does not are not the last five minutes.
 */
export default function DecisionsPanel({ decisions, sampled, trailing, onOpenTrace }) {
  const when = trailing ? 'last 5 minutes' : 'last 5 minutes of the range'
  return (
    <section className="panel smp-decisions" aria-label="Latest decisions">
      <div className="panel-head is-divided">
        <div className="panel-head-left">Latest decisions</div>
        <span className="hint">{sampled ? `Newest for each reason, ${when}` : `Newest, ${when}`}</span>
      </div>
      {decisions.length > 0 ? (
        <ul className="smp-list">
          {decisions.map(d => (
            <li key={d.id}>
              {d.traceId ? (
                <AppLink className="smp-row" href={traceUrl(d.traceId)} onOpen={() => onOpenTrace(d.traceId)} title="Open the trace"><Decision d={d} /></AppLink>
              ) : (
                <div className="smp-row" title="This trace was not kept, so there is nothing to open. Its request is still counted."><Decision d={d} /></div>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="smp-none">No request in the last 5 minutes of this range.</p>}
    </section>
  )
}
