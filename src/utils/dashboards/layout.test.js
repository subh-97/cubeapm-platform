// Arranging from the keyboard and placing a dropped panel. Risks: a move the
// grid would silently undo (vertical compaction pulls a panel straight back
// up), a resize past the grid's edge or below a type's minimum, and a stored
// layout that differs from the one drawn.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compactLayout, nudgeLayout, withPanelAt, describeLayout } from './layout.js'

const L = (i, x, y, w, h, extra = {}) => ({ i, x, y, w, h, ...extra })
const at = (layout, i) => {
  const l = layout.find(o => o.i === i)
  return [l.x, l.y, l.w, l.h]
}

// Two scorecards side by side over a wide chart:
//   [a a a][b b b]
//   [c c c c c c c c c c c c]
const base = () => [L('a', 0, 0, 3, 4), L('b', 3, 0, 3, 4), L('c', 0, 4, 12, 8)]

test('compaction floats a panel up into empty space, as the grid draws it', () => {
  assert.deepEqual(at(compactLayout([L('a', 0, 10, 3, 4)]), 'a'), [0, 0, 3, 4])
})

test('left and right move a column, never off the grid', () => {
  assert.deepEqual(at(nudgeLayout(base(), 'b', 'right'), 'b'), [4, 0, 3, 4])
  assert.equal(nudgeLayout(base(), 'a', 'left'), null, 'already at the left edge')
  assert.equal(nudgeLayout(base(), 'c', 'right'), null, 'a full-width panel has nowhere to go')
})

test('up and down swap past the neighbouring panel, so compaction cannot undo them', () => {
  const down = nudgeLayout(base(), 'a', 'down')
  assert.deepEqual(at(down, 'c'), [0, 0, 12, 8], 'the chart comes up')
  assert.deepEqual(at(down, 'a'), [0, 8, 3, 4], 'the scorecard goes below it')
  const up = nudgeLayout(down, 'a', 'up')
  assert.deepEqual(at(up, 'a'), [0, 0, 3, 4], 'and back')
  assert.equal(nudgeLayout(base(), 'a', 'up'), null, 'nothing above the top row')
})

test('resizing keeps to the grid and to the type\'s minimum', () => {
  assert.deepEqual(at(nudgeLayout(base(), 'b', 'wider'), 'b'), [3, 0, 4, 4])
  assert.deepEqual(at(nudgeLayout([L('z', 9, 0, 3, 4)], 'z', 'wider'), 'z'), [8, 0, 4, 4], 'at the right edge it grows leftward')
  assert.equal(nudgeLayout([L('z', 0, 0, 12, 4)], 'z', 'wider'), null)
  assert.equal(nudgeLayout([L('z', 0, 0, 2, 3, { minW: 2, minH: 3 })], 'z', 'narrower'), null)
  assert.equal(nudgeLayout([L('z', 0, 0, 2, 3, { minW: 2, minH: 3 })], 'z', 'shorter'), null)
  const taller = nudgeLayout(base(), 'a', 'taller')
  assert.deepEqual(at(taller, 'a'), [0, 0, 3, 5])
  assert.deepEqual(at(taller, 'c'), [0, 5, 12, 8], 'the panel below makes room')
})

test('a dropped panel lands where it was dropped, then floats up as drawn', () => {
  const out = withPanelAt(base(), L('n', 6, 0, 6, 4))
  assert.deepEqual(at(out, 'n'), [6, 0, 6, 4], 'into the free top-right corner')
  assert.deepEqual(at(out, 'c'), [0, 4, 12, 8], 'nothing else moves')
  const onto = withPanelAt(base(), L('n', 0, 4, 6, 4))
  assert.deepEqual(at(onto, 'n'), [0, 4, 6, 4], 'dropped onto the chart, it takes that spot')
  assert.deepEqual(at(onto, 'c'), [0, 8, 12, 8], 'and the chart moves down, as it did under the placeholder')
  const low = withPanelAt(base(), L('n', 0, 40, 4, 4))
  assert.deepEqual(at(low, 'n'), [0, 12, 4, 4], 'dropped far below, it rises to the last row')
  assert.deepEqual(at(withPanelAt([], L('n', 10, 0, 6, 4)), 'n'), [6, 0, 6, 4], 'kept inside the grid')
})

test('a position reads as words for a screen reader', () => {
  assert.equal(describeLayout(L('a', 3, 0, 6, 8)), '6 of 12 columns wide and 8 rows tall, at column 4, row 1')
})
