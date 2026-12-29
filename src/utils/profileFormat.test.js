// How amounts, shares, changes and times are printed.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  amountAxis, contextOf, formatAmount, formatDelta, formatMoment, formatShare, formatSpan, missingText, sampleTypeLabel, shortChange,
  shortId, wholePercent,
} from './profileFormat'

// Local on purpose: every time in the product is the reader's own.
const at = (day, h, m, s) => new Date(2026, 11, day, h, m, s).getTime()
const NOW = at(28, 14, 2, 26)

test('measured time keeps two decimals up to a minute, then says the seconds, and one decimal from ten', () => {
  const said = v => formatAmount(v, 'ns')
  assert.deepEqual([0, 640, 1500, 1.8e6, 4e8, 2.159e10, 1.07e10, 5.9997e10, 1.32e11, 5.04e12].map(said),
    ['0 ns', '640 ns', '1.5 µs', '1.8 ms', '400 ms', '21.59 s', '10.7 s', '1 min', '2 min 12 s', '1.4 h'])
  assert.deepEqual([5.96e10, 6.04e10, 6.8e10, 1.2e11, 5.994e11, 5.996e11, 6.3e11, 3.6e12].map(said),
    ['59.6 s', '1 min', '1 min 8 s', '2 min', '9 min 59 s', '10 min', '10.5 min', '1 h'])
  assert.equal(formatDelta(-8.4e10, 'ns'), '-1 min 24 s')
  assert.equal(formatDelta(1.32e11, 'ns'), '+2 min 12 s')
  // What the page says next to it: two totals 5% apart are two figures.
  assert.notEqual(said(6.8e10), said(6.8e10 / 1.05))
})

test('bytes are 1,024 to the next, counts are separated', () => {
  assert.deepEqual([0, 512, 20378, 198390579, 1395864371].map(v => formatAmount(v, 'bytes')), ['0 B', '512 B', '19.9 KB', '189.2 MB', '1.3 GB'])
  assert.deepEqual([13282, 132, 0, 17.732].map(v => formatAmount(v, 'count')), ['13,282', '132', '0', '17.73'])
  assert.equal(formatAmount(NaN, 'ns'), '')
  assert.equal(formatDelta(2.119e10, 'ns'), '+21.19 s')
  assert.equal(formatDelta(-4e8, 'ns'), '-400 ms')
  assert.equal(formatDelta(0, 'ns'), '0 ns')
})

test('shares', () => {
  assert.deepEqual([formatShare(163, 1000), formatShare(0, 1000), formatShare(1, 1), formatShare(1, 1e5), formatShare(1, 0)], ['16.3%', '0%', '100%', '<0.1%', '0%'])
  assert.deepEqual([wholePercent(44.2), wholePercent(0.53)], ['44%', '0.5%'])
})

test('a change in a column', () => {
  assert.deepEqual([[173, 100], [280, 100], [94, 100], [101, 100], [40, 100], [5, 0]].map(([a, b]) => shortChange(a, b)),
    ['↑ 73%', '↑ 2.8×', '↓ 6%', 'No change', '↓ 2.5× lower', 'New'])
  assert.equal(shortChange(1, undefined), null)
})

test('times are local, with the date in front, month first, when it is not today', () => {
  assert.equal(formatMoment(at(28, 13, 52, 26), NOW), '13:52:26')
  assert.equal(formatMoment(at(27, 13, 52, 26), NOW), 'Dec 27, 13:52:26')
  assert.equal(formatSpan(at(28, 13, 52, 26), at(28, 13, 57, 26), NOW), '13:52:26 to 13:57:26 (5m)')
  assert.equal(formatSpan(at(27, 13, 52, 26), at(27, 13, 57, 26), NOW), 'Dec 27, 13:52:26 to 13:57:26 (5m)')
  assert.equal(formatSpan(at(27, 23, 57, 0), at(28, 0, 2, 0), NOW), 'Dec 27, 23:57:00 to 00:02:00 (5m)')
})

test('what a total is out of', () => {
  assert.equal(contextOf('cpu', 1.32e11, 300), '44% of a core')
  assert.equal(contextOf('cpu', 1.6e9, 300), '0.5% of a core')
  assert.equal(contextOf('cpu', 4.5e11, 300), '1.5 cores')
  assert.equal(contextOf('wall_time', 5.8e11, 300), '1.9 requests in flight on average')
  assert.equal(contextOf('alloc_space', 1.41e9, 300), '4.5 MB/s')
  assert.equal(contextOf('lock_time', 3.2e9, 300), '0.01 threads waiting on average')
  assert.equal(contextOf('heap', 1, 300), 'at the end of the capture')
  assert.equal(contextOf('mutex', 5.4e8, 300), '1.8 ms of waiting per second')
})

test('ids, sample types, and why there is no profile', () => {
  assert.equal(shortId('e46f2399792ea701266f5ec2a82cb3ab'), 'e46f2399…')
  assert.equal(sampleTypeLabel({ name: 'cpu', unit: 'ns' }), 'cpu (time)')
  assert.equal(sampleTypeLabel({ name: 'inuse_space', unit: 'bytes' }), 'inuse_space (bytes)')
  const why = (reason, where) => missingText({ service: 'payment-service', reason, atMs: at(28, 13, 48, 26) }, NOW, where)
  assert.equal(why('started'), 'payment-service started on this host at 13:48:26')
  assert.equal(why('restarted', 'on ip-10-0-142-2'), 'payment-service restarted on ip-10-0-142-2 at 13:48:26, so the profile of that time was lost')
  assert.equal(missingText({ service: 'payment-service', reason: 'dropped', days: 30 }, NOW), 'Profiles are kept for 30 days')
  assert.equal(why('future'), 'Still being recorded. It will be uploaded at 13:48:26')
})

test('an axis is round in the unit it is printed in', () => {
  const said = (max, unit) => amountAxis(max, unit).ticks.map(t => formatAmount(t, unit))
  assert.deepEqual(said(1.32e11, 'ns').slice(1), ['2 min', '4 min'].map(t => t), 'minutes, not 50 s, 1.7 min')
  assert.ok(said(1.9e8, 'bytes').slice(1).every(t => /^\d+(\.\d)? MB$/.test(t)))
  for (const [max, unit] of [[1.32e11, 'ns'], [3.4e7, 'ns'], [1.9e8, 'bytes'], [132, 'count'], [0, 'ns']]) {
    const { top, ticks } = amountAxis(max, unit)
    assert.ok(top >= max && top > 0, `${max} ${unit} fits under ${top}`)
    assert.equal(ticks[0], 0)
    assert.ok(ticks.every(t => t <= top))
  }
})
