import { useMemo } from 'react'
import AppLink from '@/components/shared/AppLink'
import { CAPTURE_SEC, profilesForTrace } from '@/data/profiles'
import { BASE_TIME } from '@/data/timeWindow'
import { formatElapsed } from '@/utils/alerts/describe'
import { colorForName } from '@/utils/chartPalette'
import { formatMoment, missingText } from '@/utils/profileFormat'
import { PROFILES_DOCS_URL } from '@/utils/profilesSource'
import { profilePageUrl } from '@/utils/profilesUrl'
import '@/components/alerts/shared/alerts-shared.css'
import './profiles.css'

const NOW = BASE_TIME.getTime()
const listed = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

// `4 profiles: 4 java`
function countText(rows) {
  const byRuntime = new Map()
  for (const { profile } of rows) byRuntime.set(profile.runtime, (byRuntime.get(profile.runtime) ?? 0) + 1)
  return `${rows.length} ${rows.length === 1 ? 'profile' : 'profiles'}: ${[...byRuntime].map(([runtime, n]) => `${n} ${runtime}`).join(', ')}`
}

/**
 * The trace page's Profiles tab: the profiles that were recorded while this
 * trace ran, each a way into that profile cut down to this one request
 * (docs/profiles/DESIGN.md 3.8). Loaded lazily by TraceDetail, so the profile
 * data stays out of the main bundle until someone opens the tab.
 *
 *   trace       the assembled trace, always whole: a profile covers a process,
 *               whatever Show Full Trace leaves on screen
 *   span        the span selected in the waterfall (the root when none is)
 *   narrow, onNarrow
 *               the "Narrow to selected span" choice. TraceDetail holds it, so
 *               it survives a trip to another tab and back
 *   onOpenLink  App's openLink; a profile is { view: 'profile', id, traceId }
 */
export default function TraceProfilesTab({ trace, span, narrow, onNarrow, onOpenLink }) {
  const spanId = narrow && span ? span.id : null
  const { rows, pending, lost, unprofiled } = useMemo(() => profilesForTrace(trace, spanId), [trace, spanId])
  const none = !rows.length && !pending.length && !lost.length
  // Two services too old to have a profile have one reason between them.
  const reasons = [...new Set(lost.map(l => missingText(l, NOW, `on ${l.host}`)))]
  const traceId = trace.traceId

  return (
    <div className="prof-trace">
      <div className="prof-trace-head">
        <label>
          <input type="checkbox" checked={narrow} onChange={e => onNarrow(e.target.checked)} />
          <span>Narrow to selected span{span && <> (<span className="prof-trace-span" title={span.name}>{span.name}</span>)</>}</span>
        </label>
        {rows.length > 0 && <span className="prof-none" role="status">{countText(rows)}</span>}
      </div>
      {rows.length > 0 && (
        <table className="tw-table">
          <thead>
            <tr><th>Service</th><th>Env</th><th>Profile type</th><th>Samples</th><th>Duration</th><th>Time</th></tr>
          </thead>
          <tbody>
            {rows.map(({ profile, samples, inTrace }) => {
              const { id, service, type, startMs } = profile
              const cut = inTrace ? traceId : ''
              const open = () => onOpenLink?.({ view: 'profile', id, traceId: cut })
              return (
                <tr key={id} className="tw-row-link" onClick={open} title={inTrace ? undefined : 'This type is recorded for the whole process, so it opens unfiltered.'}>
                  <td className="tw-svc-cell">
                    <span className="tw-svc-dot" style={{ background: colorForName(service, trace.services) }} aria-hidden="true" />{service}
                  </td>
                  <td className="dim">Not set</td>
                  <td className="mono">
                    <AppLink className="prof-fn" href={profilePageUrl(id, { trace_id: cut })} aria-label={`${type} profile of ${service}${inTrace ? ', this trace only' : ', the whole process'}`} onOpen={open}>{type}</AppLink>
                  </td>
                  <td>{samples.toLocaleString('en-US')}{inTrace ? ` in this ${narrow ? 'span' : 'trace'}` : <span className="prof-none">, whole process</span>}</td>
                  <td>{formatElapsed(CAPTURE_SEC)}</td>
                  <td>{formatMoment(startMs, NOW)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <div className="prof-trace-notes">
        {none && narrow && (
          <p>No profile covers this span. <button type="button" className="hbtn small" onClick={() => onNarrow(false)}>Show the whole trace</button></p>
        )}
        {reasons.map(why => <p key={why}>{why}.</p>)}
        {pending.map(({ service, uploadMs }) => (
          <p key={service}>
            {service} is still recording the profile that covers this trace. It will be uploaded at {formatMoment(uploadMs, NOW)}.
          </p>
        ))}
        {unprofiled.length > 0 && (none && !narrow ? (
          <p>No service in this trace runs a profiler. <a className="alr-link" href={PROFILES_DOCS_URL} target="_blank" rel="noreferrer">How to set up profiling</a></p>
        ) : (
          <p>{listed(unprofiled)} {unprofiled.length === 1 ? 'does' : 'do'} not run a profiler.</p>
        ))}
      </div>
    </div>
  )
}
