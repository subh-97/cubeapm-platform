// A kept answer per key, and only so many of them: the SLO tally keeps one pass
// per threshold, and a drawer asks for a threshold per keystroke (data/slo.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepRecent } from './keepRecent'

test('each answer is made once, and no more than the most are kept', () => {
  const kept = new Map()
  let made = 0
  const ask = key => keepRecent(kept, key, 9, () => { made++; return `answer ${key}` })
  assert.equal(ask(250), 'answer 250')
  assert.equal(ask(250), 'answer 250')
  assert.equal(made, 1)
  for (let ms = 1; ms <= 50; ms++) {
    ask(ms)
    assert.ok(kept.size <= 9, `${kept.size} kept`)
    // The one in force is asked for by the table however much is typed.
    ask(250)
  }
  assert.equal(made, 51, 'what is asked for all along is never made again')
  assert.deepEqual([...kept.keys()], [43, 44, 45, 46, 47, 48, 49, 50, 250], 'the one unused longest goes first')
})

test('an answer of nothing is an answer', () => {
  const kept = new Map([['a', undefined]])
  assert.equal(keepRecent(kept, 'a', 2, () => assert.fail('it was known')), undefined)
})
