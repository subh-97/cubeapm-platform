// The budget charts' ⋮ (docs/slo/DESIGN.md 3.6). Risk: Create Alert making a
// rule on the error rate or the latency from a chart that is of neither. That
// the menu and the enlarged chart both go through this is checked in the page:
// a menu is drawn only once it is opened.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { budgetMenu } from './budgetMenu'

test('Create Alert goes to the burn-rate alerts, and Explore says why it cannot go anywhere', () => {
  let opened = 0
  const { onAction, blocked } = budgetMenu(() => { opened++ })
  onAction('Create Alert', 'Error budget spent')
  assert.equal(opened, 1)
  onAction('Explore', 'Error budget spent')
  assert.equal(opened, 1)
  assert.deepEqual(blocked, { Explore: 'A burn rate is worked out from the SLO. It is not stored as a metric.' })
})
