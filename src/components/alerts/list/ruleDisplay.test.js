// What the Rules list's display helpers work out without drawing anything.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cappedHeight } from './ruleDisplay.js'

test('opened, a long alert list stops at its fifth row', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ offsetTop: i * 49, offsetHeight: 49 }))
  assert.equal(cappedHeight(rows), 245, 'the bottom of the fifth')
  assert.equal(cappedHeight(rows.slice(0, 5)), null, 'five or fewer fit')
  assert.equal(cappedHeight(null), null)
})
