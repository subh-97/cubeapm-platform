// A thread dump read into its threads, and into the one sentence a reader
// wants: who the main thread is waiting for (docs/mobile/DESIGN.md 6).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REFERENCE_WINDOW, resolveWindow } from '@/data/timeWindow'
import { MOBILE_ANRS } from '@/data/mobileTracesExplorer'
import { mobileFatalEvents, mobileFatalSample } from '@/data/mobileSamples'
import { mobileAnrsForWindow, mobileFatalForWindow, mobileScope } from '@/data/mobile'
import { frameWords, readThreadDump } from './threadDump'

const day = resolveWindow({ kind: 'preset', value: '24h' })
// The dump of the newest freeze of each kind, as its record carries it.
const dumpOf = (description) => {
  const { events } = mobileFatalForWindow(day, mobileScope(), 'anr', description)
  return mobileFatalSample(events[0].id).row.tags.thread_dump
}
const input = MOBILE_ANRS.find(a => /^Input dispatching/.test(a.description)).description
const broadcast = MOBILE_ANRS.find(a => /^Broadcast/.test(a.description)).description
const service = MOBILE_ANRS.find(a => /^executing service/.test(a.description)).description

test('a day holds a freeze of every kind', () => {
  assert.deepEqual(mobileAnrsForWindow(day).rows.map(r => r.description).sort(), [input, broadcast, service].sort())
  assert.ok(mobileFatalEvents(REFERENCE_WINDOW, 'anr').length > 0)
})

test('a lock is read to the thread that holds it, and that thread comes right after main', () => {
  const dump = readThreadDump(dumpOf(input))
  assert.equal(dump.sentence,
    'The main thread is waiting for a lock held by "payment-retry" (thread 23), which is in PaymentRepository.fetchPreferences (PaymentRepository.kt:61).')
  assert.deepEqual(dump.threads.slice(0, 2).map(t => [t.name, t.role]), [['main', 'main'], ['payment-retry', 'holder']])
  assert.equal(dump.threads[1].tid, 23)
})

test('a main thread that waits for nobody is said to be where the app is', () => {
  for (const description of [broadcast, service]) {
    const { sentence, threads } = readThreadDump(dumpOf(description))
    assert.match(sentence, /^The main thread is in [A-Z]\w+\.\w+ \(\w+\.kt:\d+\)\.$/, description)
    assert.equal(threads[0].name, 'main')
    assert.ok(threads.slice(1).every(t => t.role === 'other'))
    // The system's own frames are above and below it; the app's is the one named.
    assert.doesNotMatch(sentence, /android\.|java\./)
  }
})

test('every thread keeps its own lines, and no thread is lost', () => {
  for (const { description } of MOBILE_ANRS) {
    const text = dumpOf(description)
    const { threads } = readThreadDump(text)
    assert.equal(threads.length, text.split(/\n\s*\n/).filter(b => /^"/.test(b.trim())).length, description)
    assert.ok(threads.every(t => t.state && t.text.trim()))
  }
})

test('text that is no dump is not made into one', () => {
  for (const text of [null, undefined, '', 'UNSET', 'java.lang.IllegalStateException: no', '"worker" thread', '{"a":1}']) {
    assert.equal(readThreadDump(text), null, String(text))
  }
})

test('a lock held by a thread the dump leaves out is still said', () => {
  const text = dumpOf(input).split(/\n\s*\n/).filter(b => !b.includes('payment-retry')).join('\n\n')
  assert.equal(readThreadDump(text).sentence, 'The main thread is waiting for a lock held by thread 23, which is not in this dump.')
})

test('a frame in words is its class, its method and where', () => {
  assert.equal(frameWords('com.cubedemo.shop.sync.PendingCartStore.markOnline(PendingCartStore.kt:9)'), 'PendingCartStore.markOnline (PendingCartStore.kt:9)')
  assert.equal(frameWords('not a frame'), 'not a frame')
  assert.equal(frameWords(null), '')
})
