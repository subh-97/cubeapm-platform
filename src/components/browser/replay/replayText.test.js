import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clockText, errorsText, lengthText, orderOf, rowsInOrder, sessionsText, spokenClock } from './replayText.js'

test('a moment and a length count the same whole seconds', () => {
  assert.equal(clockText(134999), '02:14')
  assert.equal(lengthText(134999), '2m 14s')
  assert.equal(lengthText(59999), '59s')
  assert.equal(clockText(-5), '00:00')
  assert.equal(clockText(3661000), '61:01')
})

test('the clock read aloud leaves out what is nothing', () => {
  assert.equal(spokenClock(0), '0 seconds')
  assert.equal(spokenClock(61000), '1 minute 1 second')
  assert.equal(spokenClock(120000), '2 minutes')
})

test('what went wrong is named by kind', () => {
  assert.equal(errorsText({ jsErrors: 1, failedCalls: 2 }), '1 JS error, 2 failed calls')
  assert.equal(errorsText({ jsErrors: 0, failedCalls: 1 }), '1 failed call')
  assert.equal(errorsText({ jsErrors: 0, failedCalls: 0 }), '')
})

test('counts', () => {
  assert.equal(sessionsText(1), '1 session')
  assert.equal(sessionsText(20787), '20,787 sessions')
})

test('a table\'s order is named as the address has it, and back again', () => {
  assert.deepEqual(orderOf({ key: 'lengthMs', dir: 'asc' }), { sort: 'length', dir: 'asc' })
  assert.deepEqual(orderOf({ key: 'startMs', dir: 'desc' }), { sort: 'started', dir: 'desc' })
  assert.deepEqual(orderOf(null), { sort: 'started', dir: 'desc' })
  const rows = [{ startMs: 3, lengthMs: 5 }, { startMs: 2, lengthMs: 9 }, { startMs: 1, lengthMs: 1 }]
  const starts = (sort, dir) => rowsInOrder(rows, { sort, dir }).map(r => r.startMs)
  assert.deepEqual(starts('started', 'desc'), [3, 2, 1])
  assert.deepEqual(starts('started', 'asc'), [1, 2, 3])
  assert.deepEqual(starts('length', 'desc'), [2, 3, 1])
  assert.deepEqual(starts('length', 'asc'), [1, 3, 2])
})
