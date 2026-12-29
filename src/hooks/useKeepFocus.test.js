// Where focus goes after a press. There is no DOM library here, so a page is a
// few plain objects: a control answers focus() by becoming activeElement, and
// `isConnected` says whether the press took it away. The listening half of the
// hook needs a browser and is checked in the running app.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepFocus } from './useKeepFocus.js'

const body = { name: 'body', isConnected: true }
const control = (name, isConnected = true) => {
  const el = { name, isConnected, focus: (options) => { el.options = options; globalThis.document.activeElement = el } }
  return el
}
// Where focus ends up after a press on `pressed`, which left it at `at`.
function after(pressed, at, fallback) {
  globalThis.document = { body, activeElement: at }
  keepFocus(pressed, fallback)
  return globalThis.document.activeElement?.name ?? null
}

const tab = control('tab')
const cleared = control('Show all endpoints', false)

test('a control that took itself away hands focus to the fallback, without a scroll', () => {
  assert.equal(after(cleared, body, { current: tab }), 'tab')
  assert.deepEqual(tab.options, { preventScroll: true })
  assert.equal(after(cleared, null, () => tab), 'tab', 'the fallback can be found when it is needed')
})

test('focus that is somewhere already stays there', () => {
  assert.equal(after(cleared, control('search box'), { current: tab }), 'search box')
})

test('a control still on the page is left alone, wherever focus is', () => {
  assert.equal(after(control('Next'), body, { current: tab }), 'body', 'a click on the page itself, after it')
})

test('with nothing pressed, or no fallback to be found, nothing moves', () => {
  assert.equal(after(null, body, { current: tab }), 'body')
  assert.equal(after(cleared, body, { current: null }), 'body')
  assert.equal(after(cleared, body, () => null), 'body')
  assert.equal(after(body, body, { current: tab }), 'body')
})
