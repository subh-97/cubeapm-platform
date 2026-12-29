// What the journey promises: its figures are the session list's own, counted.
// Everything is asked of generated data at the clock the tests run at, so what
// is held is how the figures relate, never what they are.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REFERENCE_WINDOW, resolveWindow } from './timeWindow.js'
import { previousWindow } from './errors.js'
import { replayFor, replaysForWindow } from './replays.js'
import { JOURNEY_STEPS, fmtShare, journeyForWindow, storyOf, storyText } from './replayJourney.js'
import { REPLAY_STEPS } from '@/utils/browserUrl'

const WEB = 'cubedemo-web'
const preset = v => (v === '1h' ? REFERENCE_WINDOW : resolveWindow({ kind: 'preset', value: v }))
const WINDOWS = ['5m', '15m', '1h', '3h', 'today', '24h', '7d'].map(v => [v, preset(v)])
// Two hours that ended a day ago: a range that does not end now.
const NOW_MS = REFERENCE_WINDOW.nowSec * 1000
const PAST = resolveWindow({ kind: 'absolute', from: NOW_MS - 26 * 3600e3, to: NOW_MS - 24 * 3600e3 })
// Past the retention, so nothing at any hour. Today is the same for its first
// seconds, before a session that started in it has ended.
const EXPIRED = resolveWindow({ kind: 'absolute', from: NOW_MS - 60 * 24 * 3600e3, to: NOW_MS - 60 * 24 * 3600e3 + 3600e3 })
const RANGES = [...WINDOWS, ['a past two hours', PAST], ['a range past the retention', EXPIRED]]
const mayBeEmpty = win => win === EXPIRED || win === WINDOWS.find(([v]) => v === 'today')[1]
const rowsIn = win => replaysForWindow(win, WEB).rows
const byId = j => Object.fromEntries(j.steps.map(s => [s.id, s]))

test('the steps are the address\'s, in its order, each with a name', () => {
  assert.deepEqual(JOURNEY_STEPS.map(s => s.id), REPLAY_STEPS)
  assert.deepEqual(JOURNEY_STEPS.map(s => s.label), ['Visit', 'Product', 'Cart', 'Checkout', 'Paid'])
})

for (const [name, win] of RANGES) {
  test(`${name}: the funnel is the list, counted`, () => {
    const rows = rowsIn(win)
    const j = journeyForWindow(win, WEB)
    assert.ok(rows.length || mayBeEmpty(win), 'there are sessions to count')
    assert.equal(j.on, true)
    assert.equal(j.total, rows.length)
    assert.equal(j.steps[0].reached, rows.length, 'everyone visited')
    // Every session is listed under one step and no other.
    assert.equal(j.steps.reduce((n, s) => n + s.rows.length, 0), rows.length)
    j.steps.forEach((s, i) => {
      const furtherOn = rows.filter(r => REPLAY_STEPS.indexOf(r.furthest) >= i).length
      assert.equal(s.reached, furtherOn, `${s.id} reached`)
      const next = j.steps[i + 1]
      if (!next) {
        assert.deepEqual([s.left, s.went, s.rows.length], [0, s.reached, s.reached], 'nobody leaves by paying')
        return
      }
      assert.ok(next.reached <= s.reached, `${next.id} is no larger than ${s.id}`)
      assert.equal(s.left + s.went, s.reached)
      assert.equal(s.went, next.reached)
      assert.equal(s.left, s.rows.length, 'the figure is the length of the list under it')
      assert.ok(s.rows.every(r => r.furthest === s.id))
      assert.ok(s.withError <= s.left && s.payFailed <= s.left)
      if (s.left) assert.ok(s.last.count >= 1 && s.last.count <= s.left)
    })
    assert.equal(j.steps[0].share, rows.length ? 100 : 0)
    if (!rows.length) assert.equal(storyOf(j), null, 'nobody, so nothing to say')
  })

  test(`${name}: the previous period is that window's own journey`, () => {
    const now = journeyForWindow(win, WEB)
    const before = journeyForWindow(previousWindow(win), WEB)
    assert.ok(before.total || mayBeEmpty(win), 'there is a period to compare with')
    assert.equal(now.hasPrev, before.total > 0)
    now.steps.forEach((s, i) => {
      const { reached, share, left, leftPct } = before.steps[i]
      assert.deepEqual(s.prev, before.total ? { reached, share, left, leftPct } : null)
    })
  })
}

test('a session listed under a step ends on it, and never got to the next', () => {
  // What a recording shows, not what its row says of itself.
  const ON = {
    product: url => /^\/product\//.test(url),
    cart: url => url === '/cart',
    checkout: url => url === '/checkout',
  }
  const pagesOf = replay => replay.events.filter(e => e.kind === 'page').map(e => new URL(e.url).pathname)
  for (const { id, rows } of journeyForWindow(preset('1h'), WEB).steps) {
    const i = REPLAY_STEPS.indexOf(id)
    const later = Object.entries(ON).filter(([k]) => REPLAY_STEPS.indexOf(k) > i).map(([, is]) => is)
    // Every one that left at checkout, and one in nine of the rest.
    for (const row of rows.filter((_, k) => id === 'checkout' || k % 9 === 0)) {
      const replay = replayFor(row.id)
      const pages = pagesOf(replay)
      if (ON[id]) assert.ok(pages.some(ON[id]), `${row.id} was at ${id}: ${pages}`)
      if (id !== 'paid') {
        for (const is of later) assert.ok(!pages.some(is), `${row.id} left at ${id}: ${pages}`)
        const paid = replay.frames.some(f => f.screen === 'confirmed')
        assert.ok(!paid, `${row.id} left at ${id} and paid`)
      }
    }
  }
})

test('the last hour\'s news is the checkout, and the reason is the failed payments', () => {
  const j = journeyForWindow(preset('1h'), WEB)
  const story = storyOf(j)
  assert.equal(story.kind, 'worse')
  assert.equal(story.step.id, 'checkout')
  const { checkout } = byId(j)
  assert.ok(checkout.leftPct > checkout.prev.leftPct * 1.25)
  assert.ok(checkout.payFailed > checkout.left / 2, 'most of them saw one fail')
  assert.equal(checkout.payFailed, checkout.rows.filter(r => r.payFailures > 0).length)
  // Of everyone at the checkout, the ones that got through on another try too.
  const seen = rowsIn(preset('1h')).filter(r => r.payFailures > 0).length
  assert.equal(checkout.payFailedPct, (seen / checkout.reached) * 100)
  const said = storyText(story, 'the previous hour')
  assert.match(said.title, /^More people than usual left at Checkout: \d+(\.\d)?% of those who reached it, against \d+(\.\d)?% in the previous hour\.$/)
  assert.equal(said.reason, `Of the ${checkout.left} who left there, ${checkout.payFailed} saw a payment fail.`)
})

test('from half a day up there is no news, and it says where most leave instead', () => {
  for (const v of ['12h', '24h', '7d']) {
    const { kind, step } = storyOf(journeyForWindow(preset(v), WEB))
    assert.deepEqual([v, kind, step.id], [v, 'steady', 'product'])
  }
  const story = storyOf(journeyForWindow(preset('7d'), WEB))
  const said = storyText(story, 'the previous 7 days')
  assert.equal(said.title, 'No step lost noticeably more people than in the previous 7 days.')
  assert.match(said.reason, /^Most leave at Product: \d+% of those who reached it, \d+% in the previous 7 days\.$/)
})

test('news is a rise both in proportion and in people', () => {
  const step = (id, reached, left, wasPct, more) => ({
    id, label: id, reached, left, leftPct: (left / reached) * 100, went: reached - left, withError: 0, payFailed: 0,
    prev: wasPct == null ? null : { reached, share: 0, left: 0, leftPct: wasPct }, ...more,
  })
  const story = steps => storyOf({ total: 1000, steps: [...steps, step('paid', 50, 0, 0)] })
  // Three left where one did: tripled, and two people.
  assert.equal(story([step('visit', 100, 30, 30), step('cart', 10, 3, 10)]).kind, 'steady')
  // Fifty more people, and hardly a change.
  assert.equal(story([step('visit', 5000, 1550, 30)]).kind, 'steady')
  // Of two that got worse, the one that lost more people.
  const both = story([step('visit', 1000, 400, 30), step('cart', 100, 40, 20)])
  assert.deepEqual([both.kind, both.step.id], ['worse', 'visit'])
  // Nothing before it to compare with is not a rise.
  assert.deepEqual(storyText(story([step('visit', 1000, 400, null)]), 'x'), { title: 'Most leave at visit: 40% of those who reached it.', reason: '' })
  // The reason is given when enough of them share it: a payment before an error.
  const why = more => storyText(story([step('cart', 1000, 400, 20, more)]), 'the previous hour').reason
  assert.equal(why({ withError: 99, payFailed: 9 }), '')
  assert.equal(why({ withError: 100 }), 'Of the 400 who left there, 100 saw an error on that page.')
  assert.equal(why({ withError: 300, payFailed: 250 }), 'Of the 400 who left there, 250 saw a payment fail.')
})

test('an app nobody records, and a range with nothing before it, say so', () => {
  const off = journeyForWindow(preset('1h'), 'cubedemo-admin')
  assert.deepEqual([off.on, off.total, off.hasPrev], [false, 0, false])
  assert.equal(storyOf(off), null)
  // The month before the last one is past the retention.
  const month = journeyForWindow(preset('30d'), WEB)
  assert.equal(month.hasPrev, false)
  assert.ok(month.steps.every(s => s.prev === null))
  assert.equal(storyOf(month).kind, 'steady')
})

test('a share is whole from ten percent, and never nought for something', () => {
  assert.deepEqual([0, 0.04, 0.1, 6.24, 9.94, 9.96, 11.4, 100].map(fmtShare), ['0%', '<0.1%', '0.1%', '6.2%', '9.9%', '10%', '11%', '100%'])
  assert.equal(fmtShare(null), '')
})
