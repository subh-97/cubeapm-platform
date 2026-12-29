// A place's link: ours on a plain click, the browser's when it is asked for a
// new tab, and never also the row's it sits in.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeLink, beforeText } from './infraPlace'

const PLACE = { source: 'kafka', section: 'my-kafka-cluster', section2: 'test-topic' }

function click(over = {}) {
  const went = []
  let prevented = false
  let stopped = false
  const link = placeLink(PLACE, place => went.push(place))
  link.onClick({
    button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false,
    preventDefault: () => { prevented = true },
    stopPropagation: () => { stopped = true },
    ...over,
  })
  return { went, prevented, stopped }
}

test('a place links to its own address', () => {
  assert.equal(placeLink(PLACE).href, '/infrastructure?tab=kafka&section=my-kafka-cluster&section2=test-topic')
  assert.equal(placeLink({ source: 'nginx' }).href, '/infrastructure?tab=nginx')
})

test('a plain click goes there once, without the row under it hearing', () => {
  assert.deepEqual(click(), { went: [PLACE], prevented: true, stopped: true })
})

test('a click that asks for a new tab or window is left to the browser, and still is not the row\'s', () => {
  for (const over of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    assert.deepEqual(click(over), { went: [], prevented: false, stopped: true }, JSON.stringify(over))
  }
})

test('a figure\'s hover text is what it was, and nothing when there was no reading', () => {
  const fmt = v => v.toFixed(2)
  assert.equal(beforeText(8.666, fmt, 'the previous hour'), '8.67 in the previous hour')
  assert.equal(beforeText(0, fmt, 'the previous hour'), '0.00 in the previous hour')
  assert.equal(beforeText(null, fmt, 'the previous hour'), undefined)
  assert.equal(beforeText(undefined, fmt, 'the previous hour'), undefined)
})
