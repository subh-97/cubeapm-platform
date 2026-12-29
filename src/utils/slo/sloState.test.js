// An objective's state (docs/slo/DESIGN.md D2). Risks: a budget that is gone
// read as merely burning, a fast burn that looks like a slow one, and a list
// sorted by a word three states share.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { burnRateText, sloStateOf, SLO_STATES } from './sloState'

const fast = { speed: 'fast', rate: 62.4 }
const slow = { speed: 'slow', rate: 7.02 }

test('the six rows, worst first', () => {
  const rows = [
    sloStateOf({ spent: 100 }), sloStateOf({ spent: 27, burning: fast }), sloStateOf({ spent: 27, burning: slow }),
    sloStateOf({ spent: 75 }), sloStateOf({ spent: 74.99 }), sloStateOf({ spent: 300, burning: fast, counted: false }),
  ]
  assert.deepEqual(rows.map(r => [r.id, r.label, r.status, r.note]), [
    ['missed', 'Missed', 'critical', ''],
    ['at-risk', 'At risk', 'critical', 'Burning 62× too fast'],
    ['at-risk', 'At risk', 'warning', 'Burning 7× too fast'],
    ['at-risk', 'At risk', 'warning', ''],
    ['on-track', 'On track', 'healthy', ''],
    ['not-counted', 'Not counted', 'neutral', ''],
  ])
  assert.deepEqual(rows.map(r => r.rank), [0, 1, 2, 3, 4, 5])
  assert.deepEqual([...new Set(rows.map(r => r.id))], SLO_STATES.map(s => s.id), 'the page\'s order, and the address\'s values')
})

test('nothing left outranks how fast it is going, and a fast burn is critical however little is spent', () => {
  assert.equal(sloStateOf({ spent: 2000, burning: fast }).id, 'missed')
  assert.equal(sloStateOf({ spent: 0, burning: fast }).status, 'critical')
  assert.equal(sloStateOf({ spent: 90, burning: slow }).rank, 2)
})

test('a rate is whole, with one decimal under 10', () => {
  assert.deepEqual([62.4, 14.45, 9.96, 7.02, 6.44, 100.6].map(burnRateText), ['62×', '14×', '10×', '7×', '6.4×', '101×'])
})
