// The player's clock: where a session is and whether it is moving.
//
// It is kept outside React on purpose. A playing session moves sixty times a
// second, and only the picture, the clock and the slider follow it; each of them
// reads what it draws through usePlayback, and the page around them does not
// render at all until something is pressed.
//
// The address holds a moment only while the player stands still, in whole
// seconds, so nothing here writes to it: the player does, when it is told to
// stop or to go somewhere.

import { secondAfter } from '@/data/replays'

export const SPEEDS = [1, 2, 4, 8]

// A tab in the background gets no frames. It goes on from where it was, not from
// where it would have been.
const LONGEST_FRAME_MS = 100

const browserFrames = {
  request: fn => window.requestAnimationFrame(fn),
  cancel: id => window.cancelAnimationFrame(id),
}

/**
 * A session's playback, standing still at `atMs`, at the pace given. `frames` is what calls it as
 * time passes ({ request, cancel }), the browser's own unless a test brings one.
 *
 *   ms, playing, speed, skipIdle   how it stands; read them, do not set them
 *   play()          from the start again once it has ended
 *   pause()
 *   seek(ms)        goes on playing if it was
 *   setPace({ speed, skipIdle })   either or both; speed is one of SPEEDS
 *   subscribe(fn)   told of every change, playing or not; returns its undoing
 */
export function createPlayback({ lengthMs, idle }, { atMs = 0, speed = 1, skipIdle = false, frames = browserFrames } = {}) {
  const held = ms => Math.min(Math.max(0, ms), lengthMs)
  const listeners = new Set()
  const tell = () => listeners.forEach(fn => fn())
  let request = null
  let last = null

  const stop = () => {
    if (request != null) frames.cancel(request)
    request = null
    last = null
    playback.playing = false
  }
  const step = (now) => {
    const passed = last == null ? 0 : Math.min(Math.max(0, now - last), LONGEST_FRAME_MS)
    last = now
    playback.ms = held(playback.ms + passed * playback.speed)
    if (playback.skipIdle) {
      const still = idle.find(s => playback.ms >= s.fromMs && playback.ms < s.toMs)
      if (still) playback.ms = held(still.toMs)
    }
    if (playback.ms >= lengthMs) stop()
    else request = frames.request(step)
    tell()
  }

  const playback = {
    ms: held(atMs),
    playing: false,
    speed,
    skipIdle,
    get ended() { return playback.ms >= lengthMs },
    play() {
      if (playback.playing) return
      if (playback.ended) playback.ms = 0
      playback.playing = true
      request = frames.request(step)
      tell()
    },
    pause() {
      if (!playback.playing) return
      stop()
      tell()
    },
    seek(ms) {
      playback.ms = held(ms)
      if (playback.ended && playback.playing) stop()
      tell()
    },
    setPace(pace) {
      Object.assign(playback, pace)
      tell()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  return playback
}

// Controls with a use of their own for the player's keys, which it leaves alone.
// A strip of tabs lies along Left and Right, so Up and Down are still the player's.
const HAS_SPACE = 'button, a, input, textarea, select, summary, [contenteditable], [role="slider"], [role="tab"], [role="radio"], [role="button"]'
const HAS_ARROWS = 'input, textarea, select, [contenteditable], [role="slider"], [role="radio"], .rpl-side-body'

/** Whether `key` (' ', or 'ArrowUp' and 'ArrowDown') is for what has focus, and not for the player. */
export const keyIsTaken = (key, focused) => !!focused?.closest(key === ' ' ? HAS_SPACE : HAS_ARROWS)

/** Where a player opens: the moment its address names, the trace it is open beside, or shortly before the first failure. */
export function openingMs(replay, { at, trace }) {
  if (at != null) return at * 1000
  const traced = trace && replay.events.find(e => e.traceId)
  return traced ? secondAfter(traced.atMs) : replay.openAtMs
}

// How long a click's ring takes to spread and go.
const RING_MS = 600

/** The click ring's look `age` ms after a click, or null once it is over. Standing still, or with motion reduced, it is one still ring. */
export function ringAt(age, still) {
  if (age == null || age > (still ? 1000 : RING_MS)) return null
  if (still) return { scale: 0.8, opacity: 0.8 }
  const t = age / RING_MS
  return { scale: 0.3 + 0.9 * t, opacity: 0.9 * (1 - t) }
}
