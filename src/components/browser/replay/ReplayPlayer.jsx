import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, CircleHelp, Copy, List, ListTree, ShieldCheck } from 'lucide-react'
import AppLink from '@/components/shared/AppLink'
import EmptyState from '@/components/shared/EmptyState'
import ViewTabs from '@/components/shared/ViewTabs'
import { viewTabId, viewTabPanelId } from '@/components/shared/viewTabIds'
import { REPLAY_DEFAULTS } from '@/data/replayConfig'
import { journeyForWindow, storyOf } from '@/data/replayJourney'
import { replayFor, replayNeighbours, replayStateOf, replaysForWindow, secondAfter } from '@/data/replays'
import { useKeepFocus } from '@/hooks/useKeepFocus'
import { copyText } from '@/utils/clipboard'
import { shortId } from '@/utils/profileFormat'
import PrivacyTab from './PrivacyTab'
import ReplayAttributes from './ReplayAttributes'
import ReplayControls from './ReplayControls'
import ReplayEvents from './ReplayEvents'
import ReplayStage from './ReplayStage'
import ReplayTrace from './ReplayTrace'
import { createPlayback, keyIsTaken, openingMs } from './playback'
import { lengthText, rowsInOrder, startedText, whoText } from './replayText'
import './replay.css'

const TABS = [
  { id: 'events', label: 'Events', Icon: List },
  { id: 'attributes', label: 'Attributes', Icon: ListTree },
  { id: 'privacy', label: 'Privacy', Icon: ShieldCheck },
]
const TAB_PREFIX = 'rpl'
// Seeking comes in runs (an arrow held down, a drag), and each write to the
// address renders the page: the last of a run is the one worth keeping.
const SETTLE_MS = 200

const OVER_THE_PAGE = '[role="dialog"], [role="menu"], [role="listbox"]'

/** The sessions Previous and Next walk: the ones the player was opened from, in the order they stood in. */
function listOf({ appId, win, place }) {
  if (place.replay === 'journey') {
    const journey = journeyForWindow(win, appId)
    const step = journey.steps.find(s => s.id === place.step) ?? storyOf(journey)?.step
    if (step) return rowsInOrder(step.rows, place)
  }
  const { rows } = replaysForWindow(win, appId, { errors: place.filter.includes('errors'), mobile: place.filter.includes('mobile'), q: place.q })
  return rowsInOrder(rows, place)
}

/**
 * One recorded session, played back. It takes SessionReplay's props, all of
 * them; the session is `place.session`, the moment `place.at` in whole seconds,
 * and `place.trace` whether the trace it kept is open beside it.
 *
 * It fills the tab in place of the list, where production opens a drawer over
 * it: this one has an address, so Back closes it and a link opens it.
 */
export default function ReplayPlayer(props) {
  const { appId, place, onPlace, placeHref, setToast } = props
  const { session } = place
  const replay = useMemo(() => {
    const found = replayFor(session)
    return found?.appId === appId ? found : null
  }, [session, appId])

  const close = { session: '' }
  const back = (
    <AppLink className="alr-link rpl-back" href={placeHref(close)} onOpen={() => onPlace(close)}>
      <ArrowLeft aria-hidden="true" />{place.replay === 'journey' ? 'Back to journey' : 'Back to sessions'}
    </AppLink>
  )
  const onCopy = useCallback((text, said) => {
    copyText(text).then(ok => setToast?.(ok ? said : 'Couldn\'t copy it.'))
  }, [setToast])

  if (!replay) return <NoReplay session={session} appId={appId} back={back} />
  return <Player {...props} replay={replay} back={back} onCopy={onCopy} />
}

const MISSING = {
  off: appId => ['This session was not recorded', `Session replay is off for ${appId}, so its sessions cannot be played.`],
  expired: () => ['This recording has been deleted', `Recordings are kept for ${REPLAY_DEFAULTS.retentionDays} days, and this one is older.`],
  unknown: () => ['Session not found', 'No recorded session of this app has this id. The link may be cut short, or be for another app.'],
}

function NoReplay({ session, appId, back }) {
  const state = replayStateOf(session)
  const [title, description] = (MISSING[state] ?? MISSING.unknown)(appId)
  return (
    <section className="panel" aria-label={title}>
      <EmptyState icon={CircleHelp} title={title} description={description} action={back} />
    </section>
  )
}

function Player({ replay, back, onCopy, ...props }) {
  const { appId, win, place, onPlace } = props
  const { newer, older } = useMemo(
    () => replayNeighbours(listOf({ appId, win, place }), replay),
    [appId, win, place, replay],
  )
  const go = (row) => { if (row) onPlace({ session: row.id }) }
  // Kept from one session to the next: somebody going through them reads the
  // same thing in each, at the same pace.
  const [tab, setTab] = useState('events')
  const [pace, setPace] = useState({ speed: 1, skipIdle: false })

  useKeys((e) => {
    if (e.key === 'Escape') {
      // The trace first, when it is what is open.
      if (place.trace && tab === 'events') onPlace({ trace: false }, { replace: true })
      else onPlace({ session: '' })
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !document.fullscreenElement && !keyIsTaken(e.key, document.activeElement)) {
      e.preventDefault()
      go(e.key === 'ArrowUp' ? newer : older)
    }
  })

  const facts = [startedText(replay.startMs), lengthText(replay.lengthMs), replay.browser, replay.os, replay.device]
  return (
    // Never a Tab stop. It holds focus for a session opened with the keyboard, so
    // the player's keys work from there.
    <section className="rpl" aria-label={`Session of ${whoText(replay.user)}`} tabIndex={-1} data-takes-focus>
      <header className="rpl-head">
        {back}
        <h2>{whoText(replay.user)}</h2>
        <span className="rpl-facts">{facts.join(' · ')}</span>
        <span className="rpl-id">
          <span className="mono" title={replay.id}>{shortId(replay.id)}</span>
          <button type="button" className="rpl-copy" title="Copy the session's id" aria-label="Copy the session's id" onClick={() => onCopy(replay.id, 'Session ID copied.')}>
            <Copy aria-hidden="true" />
          </button>
        </span>
        <span className="rpl-steps">
          <Step to={newer} onGo={go} title="Previous session in the list (Up)"><ChevronLeft aria-hidden="true" />Previous</Step>
          <Step to={older} onGo={go} title="Next session in the list (Down)">Next<ChevronRight aria-hidden="true" /></Step>
        </span>
      </header>
      {/* Its own by session, so that Previous and Next keep focus and the rest starts afresh. */}
      <Session key={replay.id} {...props} replay={replay} tab={tab} setTab={setTab} pace={pace} setPace={setPace} onCopy={onCopy} />
    </section>
  )
}

// At the end of the list a step stays in the Tab order and says there is none.
function Step({ to, onGo, title, children }) {
  return (
    <button type="button" className="hbtn small" aria-disabled={!to || undefined} onClick={() => onGo(to)} title={to ? title : 'No more sessions this way'}>
      {children}
    </button>
  )
}

/** Keys pressed anywhere on the page, but not in something open over it. */
function useKeys(onKey) {
  const latest = useRef(onKey)
  useEffect(() => { latest.current = onKey })
  useEffect(() => {
    const listen = (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      if (document.querySelector(OVER_THE_PAGE)) return
      latest.current(e)
    }
    document.addEventListener('keydown', listen)
    return () => document.removeEventListener('keydown', listen)
  }, [])
}

/** The page playing on the left, what it did on the right. */
function Session({ replay, tab, setTab, pace, setPace, place, onPlace, onOpenTrace, onOpenSettingsTab, onCopy, setToast }) {
  const [playback] = useState(() => createPlayback(replay, { atMs: openingMs(replay, place), ...pace }))
  const [picked, setPicked] = useState(null)
  const traced = replay.events.findIndex(e => e.traceId)
  const traceOpen = place.trace && traced >= 0

  // A link to a moment waits there, and so does somebody who asked for less motion.
  const [starts] = useState(() => place.at == null && !place.trace)
  useEffect(() => {
    if (starts && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) playback.play()
    return () => playback.pause()
  }, [playback, starts])

  /* the address: a whole second, written when the player comes to rest */

  const latest = useRef(onPlace)
  useEffect(() => { latest.current = onPlace })
  const settling = useRef(0)
  useEffect(() => () => clearTimeout(settling.current), [])
  const secondNow = useCallback(() => Math.floor(playback.ms / 1000), [playback])
  const write = useCallback((patch) => {
    clearTimeout(settling.current)
    latest.current({ at: secondNow(), ...patch }, { replace: true })
  }, [secondNow])
  const settle = useCallback(() => {
    clearTimeout(settling.current)
    // The second it came to rest at, which a session still playing has left by then.
    settling.current = setTimeout(write, SETTLE_MS, { at: secondNow() })
  }, [write, secondNow])

  const onToggle = useCallback(() => {
    if (playback.playing) { playback.pause(); settle() } else playback.play()
  }, [playback, settle])
  const onSeek = useCallback((ms, how) => {
    playback.seek(ms)
    if (how !== 'moving') settle()
  }, [playback, settle])
  const onPace = (patch) => {
    playback.setPace(patch)
    setPace(prev => ({ ...prev, ...patch }))
  }
  // The end is a stop like any other.
  useEffect(() => playback.subscribe(() => { if (playback.ended && !playback.playing) settle() }), [playback, settle])

  const stopAt = useCallback((ms) => {
    playback.pause()
    playback.seek(secondAfter(ms))
    settle()
  }, [playback, settle])
  const pick = useCallback((index) => {
    stopAt(replay.events[index].atMs)
    setPicked({ index, ms: playback.ms })
  }, [stopAt, playback, replay])
  const showTrace = useCallback((index) => {
    pick(index)
    write({ trace: true })
  }, [pick, write])

  useKeys((e) => {
    if (e.key !== ' ' || keyIsTaken(e.key, document.activeElement)) return
    e.preventDefault()
    onToggle()
  })
  // View trace, Close and an event's button can go when they are pressed.
  useKeepFocus(() => document.getElementById(viewTabId(TAB_PREFIX, tab)))

  /* the whole screen */

  const main = useRef(null)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const onChange = () => setFull(!!main.current && document.fullscreenElement === main.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  const onFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await main.current.requestFullscreen()
    } catch {
      setToast?.('This browser did not allow full screen.')
    }
  }

  return (
    <div className="rpl-body">
      <div className="rpl-main" ref={main}>
        <ReplayStage replay={replay} playback={playback} onCopyUrl={url => onCopy(url, 'Address copied.')} />
        <ReplayControls replay={replay} playback={playback} onToggle={onToggle} onSeek={onSeek} onPace={onPace} full={full} onFull={onFull} />
      </div>
      <div className="panel rpl-side">
        <ViewTabs tabs={TABS} active={tab} onSelect={setTab} ariaLabel="About this session" idPrefix={TAB_PREFIX} />
        {/* A view of its own each, so none opens scrolled to where another was left. */}
        <div key={tab === 'events' && traceOpen ? 'trace' : tab} className="rpl-side-body" role="tabpanel" id={viewTabPanelId(TAB_PREFIX)} aria-labelledby={viewTabId(TAB_PREFIX, tab)}>
          {tab === 'events' && traceOpen && (
            <ReplayTrace
              event={replay.events[traced]}
              onClose={() => write({ trace: false })}
              onOpen={() => onOpenTrace(replay.events[traced].traceId, { at: secondNow(), trace: true })}
            />
          )}
          {tab === 'events' && !traceOpen && <ReplayEvents replay={replay} playback={playback} picked={picked} onPick={pick} onTrace={showTrace} />}
          {tab === 'attributes' && <ReplayAttributes replay={replay} onCopy={onCopy} />}
          {tab === 'privacy' && <PrivacyTab replay={replay} onSeek={stopAt} onOpenSettingsTab={onOpenSettingsTab} />}
        </div>
      </div>
    </div>
  )
}
