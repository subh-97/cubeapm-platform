import { useLayoutEffect, useRef } from 'react'
import { clsx } from 'clsx'
import { frameAt } from '@/data/replays'
import { usePlayback } from './usePlayback'
import { clockText } from './replayText'
import { waitText } from './traceStory'

// How an event's word is coloured: what went wrong as the timeline marks it,
// and everything else as text.
const TONES = { call: 'critical', error: 'critical', action: 'warning' }
const toneOf = e => (e.label === 'Slow' ? 'warning' : e.label === 'Call' ? '' : TONES[e.kind] ?? '')

const detailOf = e => (e.kind === 'call' ? `${e.status} after ${waitText(e.durationMs)}` : '')

/**
 * What happened, in order. The event the player is at is marked and kept in
 * view, unless the reader is in the list: the pointer over it, or focus inside.
 * An event is a button that goes to it and stops there.
 *
 *   picked            { index, ms } of the event last gone to. Several can share
 *                     a second, and while the player stands there it is that one
 *                     that is marked, not the last of them
 *   onPick(index)     goes to an event
 *   onTrace(index)    goes to it and opens its trace
 */
export default function ReplayEvents({ replay, playback, picked, onPick, onTrace }) {
  const current = usePlayback(playback, p => (picked?.ms === p.ms ? picked.index : frameAt(replay, p.ms).eventIndex))
  const list = useRef(null)
  const drawn = useRef(false)
  useLayoutEffect(() => {
    const ol = list.current
    const scroller = ol.parentElement
    const row = ol.children[current]
    const inUse = drawn.current && (ol.matches(':hover') || ol.contains(document.activeElement))
    drawn.current = true
    if (!row || inUse) return
    const top = row.offsetTop - scroller.scrollTop
    // Out of sight, or about to be: to the middle, so what comes next shows too.
    if (top < 0 || top + row.offsetHeight * 2 > scroller.clientHeight) {
      scroller.scrollTop = row.offsetTop - (scroller.clientHeight - row.offsetHeight) / 2
    }
  }, [current])

  return (
    <ol className="rpl-events" ref={list} aria-label="What happened in this session">
      {replay.events.map((e, i) => {
        const detail = detailOf(e)
        return (
          <li key={i} className={clsx('rpl-event', i === current && 'is-current', e.traceId && (detail ? 'has-trace-under' : 'has-trace-beside'))}>
            <button type="button" className="rpl-event-main" aria-current={i === current || undefined} onClick={() => onPick(i)} title={e.traceNote || undefined}>
              <span className="rpl-event-at mono">{clockText(e.atMs)}</span>
              <span className={clsx('rpl-event-kind', toneOf(e))}>{e.label}</span>
              <span className="rpl-event-what">
                <span className="rpl-event-title">{e.title}</span>
                {detail && <span className="rpl-event-detail">{detail}</span>}
              </span>
            </button>
            {e.traceId && <button type="button" className="hbtn small rpl-event-trace" onClick={() => onTrace(i)}>View trace</button>}
          </li>
        )
      })}
    </ol>
  )
}
