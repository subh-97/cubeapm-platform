import { useCallback, useMemo, useState } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import AppLink from '@/components/shared/AppLink'
import EmptyState from '@/components/shared/EmptyState'
import Waterfall from '@/components/trace/Waterfall'
import { callTitle } from '@/data/replayScripts'
import { buildTrace } from '@/data/traceDetail'
import { traceUrl } from '@/utils/route'
import { clockText } from './replayText'
import { spanText, traceStory } from './traceStory'

// The calls by the names the events beside them have.
const traceOf = (id) => {
  const trace = buildTrace(id)
  return trace && { ...trace, spans: trace.spans.map(s => ({ ...s, name: callTitle(s.name) })) }
}

/**
 * The trace the session kept, over its events: how long the browser waited, who
 * made it wait and why, and the spans that show it. The span at fault is the one
 * picked to begin with; another pressed says what it was under the waterfall.
 *
 *   event      the event of the session the trace was kept from
 *   onClose()  back to the events
 *   onOpen()   the whole trace, on its own page
 */
export default function ReplayTrace({ event, onClose, onOpen }) {
  const trace = useMemo(() => traceOf(event.traceId), [event.traceId])
  const story = useMemo(() => trace && traceStory(trace, event), [trace, event])
  const [picked, setPicked] = useState(null)
  const [folds, setFolds] = useState(() => new Set())
  const toggle = useCallback((id) => {
    setFolds((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])
  const heading = story?.heading ?? 'Trace'
  const span = picked ?? story?.culprit

  return (
    <section className="rpl-trace" aria-label={heading}>
      <header className="rpl-trace-head">
        <h3>{heading}</h3>
        <span className="rpl-trace-at mono">{clockText(event.atMs)}</span>
        <button type="button" className="hbtn small" onClick={onClose}><X aria-hidden="true" />Close</button>
      </header>
      {trace ? (
        <>
          <p className="rpl-story">{story.story}</p>
          {story.wait && <p className="rpl-wait">{story.wait}</p>}
          <Waterfall trace={trace} selected={span} onSelect={setPicked} collapsed={folds} onToggle={toggle} />
          <div className="rpl-span">
            <div className="rpl-span-name mono">{span.name}</div>
            <div>{span.service}. {spanText(span)}.</div>
            {span.exception && <div className="rpl-span-error">{span.exception.type.split('.').at(-1)}: {span.exception.message}</div>}
          </div>
          <AppLink className="hbtn small rpl-open-trace" href={traceUrl(event.traceId)} onOpen={onOpen}>
            Open trace<ArrowUpRight aria-hidden="true" />
          </AppLink>
        </>
      ) : <EmptyState title="No spans recorded for this trace" />}
    </section>
  )
}
