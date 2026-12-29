// Smart sampling's address, settings, form and words. Risks: a setting that is
// lost on a reload or undone over somebody else's, a half-typed number saved
// for a real one, and a share that rounds a part up to the whole.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SAMPLING_DEFAULTS, samplingBefore, samplingForWindow } from '@/data/sampling'
import { REFERENCE_WINDOW } from '@/data/timeWindow'
import { countProblem, formOf, settingsOf } from './samplingForm'
import { createSamplingStore, MAX_ERROR_COUNT } from './samplingSettings'
import { reasonMeta, samplingCards, share, whyText } from './samplingText'
import { parseSamplingSearch, samplingSearch, samplingUrl } from './samplingUrl'

test('the address says the service and the open drawer, and nothing it does not know', () => {
  for (const state of [{ service: '', drawer: '' }, { service: 'payment-service', drawer: '' }, { service: 'order-service', drawer: 'settings' }]) {
    assert.deepEqual(parseSamplingSearch(samplingSearch(state)), state)
  }
  assert.deepEqual(parseSamplingSearch('?drawer=targets&time=1h&service=%20foo%20'), { service: 'foo', drawer: '' })
  assert.equal(samplingUrl(), '/traces/sampling')
  assert.equal(samplingUrl({ service: 'a b' }), '/traces/sampling?service=a+b')
})

const memory = (raw = null) => {
  let kept = raw
  return { getItem: () => kept, setItem: (_, v) => { kept = v }, read: () => kept }
}

test('the settings are remembered, and an undo stands aside for a later change', () => {
  const storage = memory()
  const store = createSamplingStore({ storage })
  assert.deepEqual(store.getSnapshot(), SAMPLING_DEFAULTS)
  assert.equal(store.save({ disabled: false, errorCount: 0 }), null, 'nothing changed')
  let told = 0
  store.subscribe(() => { told++ })
  const undo = store.save({ disabled: false, errorCount: 25 })
  assert.equal(told, 1)
  assert.deepEqual(createSamplingStore({ storage }).getSnapshot(), { disabled: false, errorCount: 25 }, 'after a reload')
  const undoOff = store.save({ disabled: true, errorCount: 25 })
  assert.equal(undo(), false)
  assert.equal(store.getSnapshot().disabled, true)
  assert.equal(undoOff(), true)
  assert.deepEqual(store.getSnapshot(), { disabled: false, errorCount: 25 })
})

test('storage that is wrong, or throws, or changes in another tab', () => {
  for (const raw of ['{', '{"version":9}', '{"version":1,"disabled":"yes","errorCount":1}', '{"version":1,"disabled":false,"errorCount":-3}']) {
    assert.deepEqual(createSamplingStore({ storage: memory(raw) }).getSnapshot(), SAMPLING_DEFAULTS, raw)
  }
  const broken = createSamplingStore({ storage: { getItem() { throw new Error('no') }, setItem() { throw new Error('no') } } })
  broken.save({ disabled: true, errorCount: 0 })
  assert.equal(broken.getSnapshot().disabled, true, 'kept for the session')

  const storage = memory()
  let hear
  const store = createSamplingStore({ storage, win: { addEventListener: (_, fn) => { hear = fn } } })
  createSamplingStore({ storage }).save({ disabled: true, errorCount: 5 })
  hear({ key: 'cubeapm.sampling.settings' })
  assert.deepEqual(store.getSnapshot(), { disabled: true, errorCount: 5 })
})

test('the form: a number that is not one is said, and not saved', () => {
  for (const s of [SAMPLING_DEFAULTS, { disabled: false, errorCount: 25 }, { disabled: true, errorCount: 7 }]) {
    assert.deepEqual(settingsOf(formOf(s), s), s, 'opened and saved is unchanged')
  }
  const on = count => ({ on: true, fixed: true, count })
  for (const bad of ['', ' ', '0', '-1', '2.5', '1e3', 'ten', String(MAX_ERROR_COUNT + 1)]) assert.ok(countProblem(on(bad)), bad)
  for (const good of ['1', ' 25 ', String(MAX_ERROR_COUNT)]) assert.equal(countProblem(on(good)), null, good)
  assert.equal(countProblem({ on: true, fixed: false, count: 'x' }), null, 'dynamic has no number')
  assert.equal(countProblem({ on: false, fixed: true, count: 'x' }), null, 'nor has off')
  assert.deepEqual(settingsOf({ on: false, fixed: true, count: 'x' }, { disabled: false, errorCount: 12 }), { disabled: true, errorCount: 12 })
})

test('words: a part is never all or nothing, and a reason is said in full', () => {
  assert.equal(share(0, 100), '0.0%')
  assert.equal(share(1, 1_000_000), '<0.1%')
  assert.equal(share(999_999, 1_000_000), '>99.9%')
  assert.equal(share(5, 5), '100%')
  assert.equal(share(0, 0), '')
  assert.equal(whyText({ reason: 'error', exception: 'JedisPoolException', nth: 1, keptSoFar: 1 }), 'First JedisPoolException in 5 minutes')
  assert.equal(whyText({ reason: 'error', exception: 'JedisPoolException', nth: 58, keptSoFar: 28 }), 'JedisPoolException, 28 of 58 kept')
  assert.equal(whyText({ reason: 'repeat', exception: 'JedisPoolException', nth: 59, keptSoFar: 28 }), 'JedisPoolException again, 28 of 59 kept')
  assert.equal(whyText({ reason: 'slow', durationMs: 320, usualMs: 80 }), '4.0× its usual 80 ms')
  assert.equal(whyText({ reason: 'rare', nth: 95, keptSoFar: 10 }), 'Quiet endpoint, up to 10 kept every 5 minutes')
  assert.equal(whyText({ reason: 'ordinary', nth: 8872, keptSoFar: 177 }), '177 of 8,872 like it kept')
  for (const r of ['error', 'slow', 'rare', 'baseline', 'all']) {
    assert.ok(reasonMeta(r).hint, r)
    assert.doesNotMatch(reasonMeta(r).color, /critical|warning|healthy/, 'which one it is, not how bad')
  }
  // A sampled trace is one that was kept, so with sampling off none is "not sampled".
  assert.equal(reasonMeta('all').label, 'Sampling off')
  assert.equal(new Set(['error', 'slow', 'rare', 'baseline', 'all', 'ordinary'].map(r => reasonMeta(r).color)).size, 6)
})

test('the cards say what the setting in force does, and a share of nothing is None', () => {
  const cards = (settings, service = null) => samplingCards(samplingForWindow(REFERENCE_WINDOW, { settings, service }), samplingBefore(REFERENCE_WINDOW, { settings, service }), 'the previous hour')
  const off = cards({ disabled: true, errorCount: 0 })
  assert.deepEqual([off[1].val, off[1].unit], ['100', '%'])
  assert.match(off[2].title, /^Every trace is kept, an error that repeats included: ([\d,]+) of \1 failed requests\./)
  // One of each kind is still every kind: the card is not the share of requests.
  const one = cards({ disabled: false, errorCount: 1 })
  assert.match(one[2].val, /^(\d+) of \1$/)
  const [, kept, failed] = one[2].title.match(/([\d,]+) of ([\d,]+) failed requests/).map(x => Number(x.replaceAll(',', '')))
  assert.ok(kept < failed / 3)
  assert.deepEqual(cards(SAMPLING_DEFAULTS, 'nobody').slice(1).map(c => [c.val, c.unit]), [['None', null], ['None', null], ['None', null]])
})
