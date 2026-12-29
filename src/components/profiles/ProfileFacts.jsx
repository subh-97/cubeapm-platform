import { Copy } from 'lucide-react'
import AppLink from '@/components/shared/AppLink'
import InfoTip from '@/components/shared/InfoTip'
import { fileSizeOf, profileFacts, sampleCountOf } from '@/data/profiles'
import { formatAmount, formatSpan, shortId } from '@/utils/profileFormat'
import { serviceUrl, traceUrl } from '@/utils/route'

/**
 * Where, when and by what a profile was recorded (docs/profiles/DESIGN.md 3.2).
 * The service, the host and the trace lead to their own pages.
 *
 *   trace   { id, name } of the slow request the profile carries, or null
 *   now     the data's now, which a time is dated against
 */
export default function ProfileFacts({ profile, trace, now, onOpenLink, onOpenTrace, onCopy }) {
  const { service, host, version } = profile
  const facts = profileFacts(profile)
  return (
    <dl className="prof-facts">
      <Fact name="Service">
        <AppLink className="alr-link" href={serviceUrl(service)} onOpen={() => onOpenLink({ view: 'service', serviceId: service })}>{service}</AppLink>
      </Fact>
      <Fact name="Host">
        {/* A host has no address of its own, so there is nothing to open in a new tab. */}
        <button type="button" className="alr-link" onClick={() => onOpenLink({ view: 'infra', source: 'host', resource: host })}>{host}</button>
      </Fact>
      <Fact name="Environment"><span className="prof-none">Not set</span></Fact>
      <Fact name="Runtime">{facts.runtime}</Fact>
      <Fact name="Agent">{facts.agent}</Fact>
      <Fact
        name="Trace"
        tip="One request that ran during this capture. A profile holds the samples of every request in it; open a trace's Profiles tab to see a single one."
      >
        {trace ? (
          <>
            <AppLink className="alr-link mono" href={traceUrl(trace.id)} title={trace.id} onOpen={() => onOpenTrace(trace.id)}>{shortId(trace.id)}</AppLink>
            {trace.name && <span className="prof-fact-more" title={trace.name}>{trace.name}</span>}
          </>
        ) : <span className="prof-none">None recorded</span>}
      </Fact>
      <Fact name="Time" wide>{formatSpan(profile.startMs, profile.endMs, now)}</Fact>
      <Fact name="Samples">{sampleCountOf(profile).toLocaleString('en-US')}</Fact>
      <Fact name="File size">{formatAmount(fileSizeOf(profile), 'bytes')}</Fact>
      <Fact name="Version">{version}</Fact>
      <Fact name="SHA-256">
        <span className="mono" title={facts.sha256}>{shortId(facts.sha256)}</span>
        <button type="button" className="prof-copy" title="Copy SHA-256" aria-label="Copy SHA-256" onClick={() => onCopy(facts.sha256, 'SHA-256 copied')}>
          <Copy aria-hidden="true" />
        </button>
      </Fact>
      <Fact name="Container"><span className="mono">{facts.container}</span></Fact>
      <Fact name="Process">{facts.process}</Fact>
    </dl>
  )
}

function Fact({ name, tip, wide, children }) {
  return (
    <div className={wide ? 'is-wide' : undefined}>
      <dt>{name}{tip && <InfoTip label={`About ${name}`}>{tip}</InfoTip>}</dt>
      <dd>{children}</dd>
    </div>
  )
}
