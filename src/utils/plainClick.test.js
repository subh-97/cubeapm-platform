// A link the app follows itself: a plain click is ours, one that asks for a new
// tab or window is the browser's, and neither is the row's it sits in.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPlainClick, openInPlace } from './plainClick.js'

const PLAIN = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }
const ASKS_FOR_MORE = [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]

function follow(over = {}) {
  const did = []
  openInPlace(() => did.push('open'))({
    ...PLAIN, ...over,
    stopPropagation: () => did.push('stop'),
    preventDefault: () => did.push('prevent'),
  })
  return did
}

test('only the main button with no modifier is a plain click', () => {
  assert.equal(isPlainClick(PLAIN), true)
  for (const over of ASKS_FOR_MORE) assert.equal(isPlainClick({ ...PLAIN, ...over }), false, JSON.stringify(over))
  assert.equal(isPlainClick(undefined), false)
})

test('a plain click opens in place, and any other is left to the browser', () => {
  assert.deepEqual(follow(), ['stop', 'prevent', 'open'])
  for (const over of ASKS_FOR_MORE) assert.deepEqual(follow(over), ['stop'], JSON.stringify(over))
})
