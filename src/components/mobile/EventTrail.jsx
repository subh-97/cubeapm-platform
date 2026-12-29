import { useState } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { httpCodeClass } from '@/utils/errorsPage'
import { traceUrl } from '@/utils/route'
import { NO_ANSWER, eventWords, fmtGap, recordJson } from './mobileLabels'
import MobLink from './MobLink'

function TrailRow({ ev, row, gapMs, fatal, onOpenTrace }) {
  const [open, setOpen] = useState(false)
  const words = eventWords(ev)
  return (
    <li className={`mob-ev${fatal ? ' is-fatal' : ''}`}>
      <div className="mob-ev-line">
        <span className="mob-ev-gap mono">{fatal ? '0 ms' : `-${fmtGap(gapMs)}`}</span>
        <span className="mob-ev-kind">{words.kind}</span>
        <span className={`mob-ev-text${ev.kind === 'request' ? ' mono' : ''}`} title={words.text}>{words.text}</span>
        {words.answer && (
          <span className={`tw-code ${words.answer === NO_ANSWER ? 'is-5xx' : httpCodeClass(words.answer)}`}>{words.answer}</span>
        )}
        {words.took && <span className="mob-ev-took mono">{words.took}</span>}
        <span className="mob-ev-end">
          {row.traceId && (
            <MobLink href={traceUrl(row.traceId, 'mobile')} onOpen={() => onOpenTrace(row.traceId)} title={`Open the trace of ${words.text}`}>
              Open trace<ArrowRight aria-hidden="true" />
            </MobLink>
          )}
          <button
            type="button"
            className={`mob-chev${open ? ' is-open' : ''}`}
            aria-expanded={open}
            aria-label={`${open ? 'Hide' : 'Show'} details of ${words.text}`}
            title={`${open ? 'Hide' : 'Show'} details`}
            onClick={() => setOpen(o => !o)}
          >
            <ChevronDown aria-hidden="true" />
          </button>
        </span>
      </div>
      {open && <pre className="mob-raw mono">{recordJson(row)}</pre>}
    </li>
  )
}

/**
 * A session's events timed back from the crash that ended it: what kind each
 * was, which one, and for a request how it went, with its trace. The app's
 * other timelines are waterfalls of spans with a length; these are points with
 * none, so they are a list with a gap in front of each.
 *
 *   trail          mobileFatalSample's, oldest first, the crash last
 *   newestFirst    the order they are listed in
 *   onOpenTrace(id)
 */
export default function EventTrail({ trail, newestFirst, onOpenTrace }) {
  const crash = trail[trail.length - 1]
  const rows = newestFirst ? [...trail].reverse() : trail
  return (
    <ol className="mob-trail">
      {rows.map(({ ev, row }) => (
        <TrailRow key={row.id} ev={ev} row={row} gapMs={crash.ev.at - ev.at} fatal={ev === crash.ev} onOpenTrace={onOpenTrace} />
      ))}
    </ol>
  )
}
