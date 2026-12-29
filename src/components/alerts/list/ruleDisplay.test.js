// What the Rules list's display helpers work out without drawing anything.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cappedHeight, instanceLabels, seriesTrend } from './ruleDisplay.js'

test('opened, a long alert list stops at its fifth row', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ offsetTop: i * 49, offsetHeight: 49 }))
  assert.equal(cappedHeight(rows), 245, 'the bottom of the fifth')
  assert.equal(cappedHeight(rows.slice(0, 5)), null, 'five or fewer fit')
  assert.equal(cappedHeight(null), null)
})

test('an alert of a monitor\'s rule shows the monitor\'s own labels, over that monitor\'s line', () => {
  const labels = { id: '20', group: 'Synthetics', name: 'Cubedemo Shop' }
  const view = { id: 7, tags: { kind: 'synthetic' }, instances: [{ labels }] }
  assert.deepEqual(instanceLabels(view, view.instances[0]).map(l => `${l.key}=${l.value}`), ['id=20', 'group=Synthetics', 'name=Cubedemo Shop'])
  const line = (own, value) => ({ labels: own, points: [{ t: 0, value }] })
  const seriesFor = () => [line({ id: '12', group: 'Synthetics', name: 'Payment API health' }, 1), line({ ...labels }, 0)]
  assert.equal(seriesTrend(view, seriesFor, labels).last, 0, 'not the first monitor the rule reads')
})
