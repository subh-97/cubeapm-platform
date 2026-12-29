import { useRef } from 'react'
import { Maximize, Minimize, Pause, Play } from 'lucide-react'
import { clsx } from 'clsx'
import { radioGroupKeyDown } from '@/components/alerts/shared/alertShared'
import { secondAfter } from '@/data/replays'
import { SPEEDS } from './playback'
import { usePlayback } from './usePlayback'
import { clockText, lengthText, spokenClock } from './replayText'

const STEP_MS = 5000
const PAGE_MS = 30000

/**
 * Under the page: the timeline, then play, the clock, the speed, Skip inactive
 * and Full screen.
 *
 *   onToggle()          play or pause
 *   onSeek(ms, how)     somewhere else in the session; `how` is 'moving' while
 *                       the timeline is dragged and nothing once it is let go
 *   onPace(pace)        another { speed } or { skipIdle }
 *   full, onFull()      whether the player has the whole screen, and changing it
 */
export default function ReplayControls({ replay, playback, onToggle, onSeek, onPace, full, onFull }) {
  const playing = usePlayback(playback, p => p.playing)
  const ended = usePlayback(playback, p => p.ended)
  const speed = usePlayback(playback, p => p.speed)
  const skipIdle = usePlayback(playback, p => p.skipIdle)
  const PlayIcon = playing ? Pause : Play
  const FullIcon = full ? Minimize : Maximize
  return (
    <div className="rpl-controls">
      <Timeline replay={replay} playback={playback} onSeek={onSeek} />
      <div className="rpl-buttons">
        <button type="button" className="hbtn small primary rpl-play" onClick={onToggle} title={ended ? 'Play from the start' : `${playing ? 'Pause' : 'Play'} (Space)`}>
          <PlayIcon aria-hidden="true" />{playing ? 'Pause' : 'Play'}
        </button>
        <Clock replay={replay} playback={playback} />
        <div className="seg-toggle rpl-speed" role="radiogroup" aria-label="Speed" onKeyDown={radioGroupKeyDown}>
          {SPEEDS.map(s => (
            <button
              key={s} type="button" role="radio" aria-checked={s === speed} tabIndex={s === speed ? 0 : -1}
              className={clsx('seg', s === speed && 'active')} onClick={() => onPace({ speed: s })}
            >
              {s}x
            </button>
          ))}
        </div>
        <label className="tw-toggle" title="Pass over the stretches where nothing moved">
          <input type="checkbox" role="switch" checked={skipIdle} onChange={e => onPace({ skipIdle: e.target.checked })} />
          <span className="tw-toggle-track" aria-hidden="true"><span className="tw-toggle-knob" /></span>
          Skip inactive
        </label>
        <button type="button" className="hbtn small rpl-full" onClick={onFull}>
          <FullIcon aria-hidden="true" />{full ? 'Exit full screen' : 'Full screen'}
        </button>
      </div>
    </div>
  )
}

function Clock({ replay, playback }) {
  const now = usePlayback(playback, p => clockText(p.ms))
  return <span className="rpl-clock mono"><b>{now}</b> / {clockText(replay.lengthMs)}</span>
}

/**
 * The session as a line: where it stands, what went wrong on the way, and the
 * stretches with nothing in them. A slider: the arrows move five seconds, Page
 * Up and Down thirty, and a mark pressed is gone to exactly.
 */
function Timeline({ replay, playback, onSeek }) {
  const { lengthMs, marks, idle } = replay
  const ms = usePlayback(playback, p => p.ms)
  const track = useRef(null)
  const at = pct => `${(pct / lengthMs) * 100}%`

  const msAt = (e) => {
    const { left, width } = track.current.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - left) / width)) * lengthMs
  }
  const onPointerDown = (e) => {
    if (e.button !== 0) return
    const mark = e.target.closest('[data-at]')
    if (mark) { onSeek(secondAfter(Number(mark.dataset.at))); return }
    e.currentTarget.setPointerCapture(e.pointerId)
    onSeek(msAt(e), 'moving')
  }
  const dragging = e => e.currentTarget.hasPointerCapture(e.pointerId)
  const onKeyDown = (e) => {
    const to = {
      ArrowRight: ms + STEP_MS, ArrowUp: ms + STEP_MS, ArrowLeft: ms - STEP_MS, ArrowDown: ms - STEP_MS,
      PageUp: ms + PAGE_MS, PageDown: ms - PAGE_MS, Home: 0, End: lengthMs,
    }[e.key]
    if (to == null || e.metaKey || e.ctrlKey || e.altKey) return
    e.preventDefault()
    onSeek(to)
  }

  return (
    <div
      className="rpl-timeline"
      role="slider"
      tabIndex={0}
      aria-label="Position in the session"
      aria-valuemin={0}
      aria-valuemax={Math.floor(lengthMs / 1000)}
      aria-valuenow={Math.floor(ms / 1000)}
      aria-valuetext={`${spokenClock(ms)} of ${spokenClock(lengthMs)}`}
      onPointerDown={onPointerDown}
      onPointerMove={(e) => { if (dragging(e)) onSeek(msAt(e), 'moving') }}
      onPointerUp={(e) => { if (dragging(e)) onSeek(msAt(e)) }}
      onKeyDown={onKeyDown}
    >
      <div className="rpl-track" ref={track}>
        <span className="rpl-played" style={{ width: at(ms) }} />
        {idle.map(s => (
          <span
            key={s.fromMs} className="rpl-idle" title={`Nothing moved for ${lengthText(s.toMs - s.fromMs)}`}
            style={{ left: at(s.fromMs), width: at(s.toMs - s.fromMs) }}
          />
        ))}
        {marks.map(m => (
          <span
            key={m.eventIndex} className={`rpl-mark ${m.tone}`} data-at={m.atMs}
            title={`${clockText(m.atMs)} ${m.label}: ${m.title}`} style={{ left: at(m.atMs) }}
          />
        ))}
        <span className="rpl-knob" style={{ left: at(ms) }} />
      </div>
    </div>
  )
}
