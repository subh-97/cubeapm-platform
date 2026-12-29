import { Fragment } from 'react'
import { LOCATION_IDS, isScript, locationOf, locationsOf } from '@/data/monitors'
import { codesText } from '@/utils/monitors/form'
import { targetOf } from '@/utils/monitors/model'
import { everyText, stepText } from '@/utils/monitors/script'
import { browserUrl } from '@/utils/browserUrl'
import { serviceUrl } from '@/utils/route'
import AppLink from '@/components/shared/AppLink'

// An address breaks after a slash where it can, before a word does.
const breakable = url => url.split(/(?<=\/)(?=[^/])/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)

/** How a monitor is set up, and what answers at its address. A header's value may be a secret, so it is never shown. */
export default function MonitorDetails({ row, onOpenLink }) {
  const target = targetOf(row.url)
  const headers = Object.keys(row.headers ?? {})
  const accepts = codesText(row.success_codes_regex)
  const script = isScript(row)
  const from = locationsOf(row)
  return (
    <section className="panel mon-details" aria-labelledby="mon-details-title">
      <div className="panel-head"><span id="mon-details-title">Monitor details</span></div>
      <dl className="alr-dl mon-dl">
        <dt>Group</dt>
        <dd>{row.group_name}</dd>
        {script ? (
          <>
            <dt>Script</dt>
            <dd><ol className="mon-script">{row.steps.map(s => <li key={s.id}>{stepText(s)}</li>)}</ol></dd>
            <dt>Runs</dt>
            <dd>{everyText(row.every).replace(/^e/, 'E')}, in a browser</dd>
          </>
        ) : (
          <>
            <dt>Request</dt>
            <dd className="mono">{row.method} {breakable(row.url)}</dd>
            <dt>Success codes</dt>
            <dd>
              <span className="mono">{row.success_codes_regex}</span>
              {accepts !== row.success_codes_regex && <span className="mon-muted"> ({accepts})</span>}
            </dd>
          </>
        )}
        <dt>{script ? 'Runs from' : 'Checked from'}</dt>
        <dd>
          {from.length === LOCATION_IDS.length ? `All ${from.length} locations` : from.map(id => locationOf(id).name).join(', ')}
          {script && from.length > 1 && <span className="mon-muted">, one at a time</span>}
        </dd>
        {headers.length > 0 && (
          <>
            <dt>Headers</dt>
            <dd className="mono">
              {headers.map(name => (
                <div key={name}>{name} <span className="mon-muted" aria-hidden="true">••••••••</span><span className="sr-only">value hidden</span></div>
              ))}
            </dd>
          </>
        )}
        <dt>{script ? 'Opens' : 'Answered by'}</dt>
        <dd>
          {!target ? 'Not something CubeAPM traces'
            : target.kind === 'service' ? (
              <AppLink className="alr-link" href={serviceUrl(target.id)} onOpen={() => onOpenLink?.({ view: 'service', serviceId: target.id, subTab: 'overview' })}>{target.id}</AppLink>
            ) : (
              <AppLink className="alr-link" href={browserUrl({ service: target.id })} onOpen={() => onOpenLink?.({ view: 'browser', service: target.id })}>{target.id}</AppLink>
            )}
        </dd>
      </dl>
    </section>
  )
}
