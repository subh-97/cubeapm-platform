// The order a table draws its rows in, and where a click takes it. The table
// and whatever has to follow it (its CSV) read the same two functions.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sortAfter, sortedBy } from './useSortedRows.js'

const ROWS = [
  { id: 'a', n: 9, name: 'pay' },
  { id: 'b', n: null, name: 'Order' },
  { id: 'c', n: 10, name: 'cart' },
  { id: 'd', n: 9, name: undefined },
]
const ids = sort => sortedBy(ROWS, sort).map(r => r.id).join('')

test('numbers sort as numbers, words as words, and a tie keeps the order given', () => {
  assert.equal(ids({ key: 'n', dir: 'desc' }), 'cadb')
  assert.equal(ids({ key: 'n', dir: 'asc' }), 'adcb')
  assert.equal(ids({ key: 'name', dir: 'asc' }), 'cbad')
  assert.equal(ids({ key: 'name', dir: 'desc' }), 'abcd')
})

test('a blank is last whichever way the column runs', () => {
  for (const dir of ['asc', 'desc']) assert.equal(ids({ key: 'n', dir }).at(-1), 'b')
  assert.equal(ids({ key: 'missing', dir: 'desc' }), 'abcd', 'a column of blanks moves nothing')
})

test('no sort hands back the rows themselves, and a sort leaves them as they were', () => {
  assert.equal(sortedBy(ROWS, null), ROWS)
  ids({ key: 'n', dir: 'desc' })
  assert.deepEqual(ROWS.map(r => r.id), ['a', 'b', 'c', 'd'])
})

test('a header goes largest, smallest, off, and another header starts again', () => {
  const first = sortAfter(null, 'n')
  assert.deepEqual(first, { key: 'n', dir: 'desc' })
  const second = sortAfter(first, 'n')
  assert.deepEqual(second, { key: 'n', dir: 'asc' })
  assert.equal(sortAfter(second, 'n'), null)
  assert.deepEqual(sortAfter(second, 'name'), { key: 'name', dir: 'desc' })
})
