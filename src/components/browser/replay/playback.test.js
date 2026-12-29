// The player's clock, run by hand: what a frame moves, what it passes over, and
// where it stops.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { secondAfter } from '@/data/replays'
import { createPlayback, keyIsTaken, openingMs, ringAt } from './playback.js'

/** Frames a test draws itself: `run(n, ms)` draws n of them, ms apart. */
function handCranked() {
  let queued = null
  let now = 0
  return {
    frames: { request: (fn) => { queued = fn; return 1 }, cancel: () => { queued = null } },
    run(n, ms = 16) {
      for (let i = 0; i < n && queued; i++) {
        const fn = queued
        queued = null
        now += ms
        fn(now)
      }
    },
    get waiting() { return queued != null },
  }
}
const SESSION = { lengthMs: 60000, idle: [{ fromMs: 10000, toMs: 30000 }] }
const start = (options) => {
  const film = handCranked()
  return [createPlayback(SESSION, { frames: film.frames, ...options }), film]
}

test('it stands still until it is played, and moves by the time that passed', () => {
  const [playback, film] = start({ atMs: 5000 })
  film.run(5)
  assert.equal(playback.ms, 5000)
  playback.play()
  // The first frame only says when it began.
  film.run(11, 20)
  assert.equal(playback.ms, 5200)
  playback.pause()
  assert.equal(film.waiting, false)
  assert.deepEqual([playback.ms, playback.playing], [5200, false])
})

test('speed multiplies it, and is kept through a pause', () => {
  const [playback, film] = start({ speed: 8 })
  playback.play()
  film.run(2, 50)
  assert.equal(playback.ms, 400)
  playback.setPace({ speed: 2 })
  film.run(1, 50)
  assert.equal(playback.ms, 500)
  assert.deepEqual([playback.speed, playback.skipIdle], [2, false])
})

test('a tab left in the background goes on from where it was', () => {
  const [playback, film] = start()
  playback.play()
  film.run(1)
  film.run(1, 45000)
  assert.equal(playback.ms, 100)
})

test('idle stretches are passed over only when asked', () => {
  const [playback, film] = start({ atMs: 9990 })
  playback.play()
  film.run(3, 20)
  assert.equal(playback.ms, 10030)
  playback.setPace({ skipIdle: true })
  film.run(1, 20)
  assert.equal(playback.ms, 30000)
})

test('it stops at the end, and playing again starts over', () => {
  const [playback, film] = start({ atMs: 59990 })
  playback.play()
  film.run(5, 20)
  assert.deepEqual([playback.ms, playback.playing, playback.ended, film.waiting], [60000, false, true, false])
  playback.play()
  assert.deepEqual([playback.ms, playback.playing], [0, true])
})

test('seeking stays inside the session, and goes on playing if it was', () => {
  const [playback] = start()
  playback.seek(-10)
  assert.equal(playback.ms, 0)
  playback.play()
  playback.seek(20000)
  assert.deepEqual([playback.ms, playback.playing], [20000, true])
  playback.seek(99999)
  assert.deepEqual([playback.ms, playback.playing], [60000, false])
})

test('whoever subscribed is told of each change, until they leave', () => {
  const [playback, film] = start()
  let told = 0
  const leave = playback.subscribe(() => { told += 1 })
  playback.play()
  film.run(2)
  playback.pause()
  playback.pause()
  assert.equal(told, 4)
  leave()
  playback.seek(1)
  assert.equal(told, 4)
})

test('it opens at the moment named, else at the trace, else shortly before the first failure', () => {
  const replay = { openAtMs: 3000, events: [{ atMs: 100 }, { atMs: 41200, traceId: 'a' }] }
  assert.equal(openingMs(replay, { at: 0, trace: true }), 0)
  assert.equal(openingMs(replay, { at: null, trace: true }), 42000)
  assert.equal(openingMs(replay, { at: null, trace: false }), 3000)
})

test('an event is gone to at the first second its page has answered by', () => {
  // A page answers within 260 ms of a click.
  assert.deepEqual([0, 41000, 41200, 41740, 41741, 41999].map(secondAfter), [1000, 42000, 42000, 42000, 43000, 43000])
})

test('the player leaves alone the keys that what has focus uses itself', () => {
  const on = (...is) => ({ closest: list => list.split(', ').find(part => is.includes(part)) ?? null })
  const taken = el => [' ', 'ArrowUp', 'ArrowDown'].map(key => keyIsTaken(key, el))
  assert.deepEqual(taken(null), [false, false, false])
  // The player itself, which has focus when a session is opened from its link.
  assert.deepEqual(taken(on()), [false, false, false])
  // A tab, a button and a link answer Space, and have no use for Up and Down.
  for (const el of [on('button', '[role="tab"]'), on('button'), on('a')]) assert.deepEqual(taken(el), [true, false, false])
  for (const el of [on('[role="slider"]'), on('button', '[role="radio"]'), on('input')]) assert.deepEqual(taken(el), [true, true, true])
  // An event: Up and Down scroll the list it is in.
  assert.deepEqual(taken(on('button', '.rpl-side-body')), [true, true, true])
})

test('a click\'s ring spreads and goes; standing still it is one ring', () => {
  assert.equal(ringAt(null, false), null)
  assert.ok(ringAt(300, false).scale > ringAt(10, false).scale)
  assert.ok(ringAt(300, false).opacity < ringAt(10, false).opacity)
  assert.equal(ringAt(700, false), null)
  assert.deepEqual(ringAt(10, true), ringAt(700, true))
})
