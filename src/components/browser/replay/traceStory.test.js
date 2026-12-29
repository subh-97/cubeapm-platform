// A kept trace told in a sentence. Read from the sessions of the hour, so the
// words are checked against the traces the trace page shows.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTrace } from '@/data/traceDetail'
import { featuredReplay, replayFor, replaysForWindow } from '@/data/replays'
import { REFERENCE_WINDOW } from '@/data/timeWindow'
import { spanText, traceStory, waitText } from './traceStory.js'

const WEB = 'cubedemo-web'
const told = replay => {
  const event = replay.events.find(e => e.traceId)
  const trace = buildTrace(event.traceId)
  return { event, trace, ...traceStory(trace, event) }
}

test('the failed payment is followed to the Redis call that got no connection', () => {
  const { heading, wait, story, culprit, trace } = told(featuredReplay(REFERENCE_WINDOW, WEB))
  assert.equal(heading, 'Trace behind this call')
  assert.match(wait, /^The browser waited \d\.\d s for POST payment\.cubedemo\.com\/v1\/payments\.$/)
  assert.match(story, /^payment-service failed after \d\.\d s: could not get a Redis connection\.$/)
  assert.match(culprit.name, /^GET redis\.session:/)
  assert.equal(culprit.service, 'payment-service')
  assert.ok(trace.spans.includes(culprit))
})

test('every session\'s trace comes to whole sentences about one of its spans', () => {
  const { rows } = replaysForWindow(REFERENCE_WINDOW, WEB, {})
  const headings = new Set()
  for (let i = 0; i < rows.length; i += 7) {
    const { heading, wait, story, culprit, trace, event } = told(replayFor(rows[i].id))
    headings.add(heading)
    for (const text of [wait, story]) assert.match(text, /^$|^[^.].*[^.]\.$/, text)
    assert.doesNotMatch(story + wait, /(after|for|answered) (undefined|null)|NaN/, story)
    // A search by the name its event has, not by words nobody typed.
    assert.doesNotMatch(wait, /v1\/search\/\w/)
    assert.ok(trace.spans.includes(culprit), rows[i].id)
    assert.equal(wait === '', event.kind !== 'call')
  }
  assert.deepEqual([...headings].sort(), ['Trace behind this call', 'Trace behind this error', 'Trace of this page load'])
})

test('a slow call says whose wait it was', () => {
  const span = (over) => ({ service: 'payment-service', kind: 'server', status: 'ok', parentId: 'a', start: 10, ...over })
  const root = { id: 'a', service: WEB, kind: 'client', status: 'ok', httpStatus: 200, name: 'GET shop:443/v1', start: 0, duration: 2000 }
  const tell = duration => traceStory({ root, spans: [root, span({ duration })] }, { kind: 'call' }).story
  assert.equal(tell(1500), 'Most of the wait was payment-service: 1.5 s of 2.0 s.')
  assert.equal(tell(300), 'payment-service answered in 300 ms. The rest of the wait was the network.')
})

test('a wait and a span in words', () => {
  assert.deepEqual([240.4, 999, 1000, 1620].map(waitText), ['240 ms', '999 ms', '1.0 s', '1.6 s'])
  assert.match(spanText({ start: 0, duration: 1400 }), /^Took 1\.40 s$/)
  assert.match(spanText({ start: 53, duration: 1310 }), /^Began 53\.00 ms in, took 1\.31 s$/)
})
