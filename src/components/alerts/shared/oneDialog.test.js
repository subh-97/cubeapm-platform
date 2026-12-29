// What a form keeps through things it did not do itself: one question on screen
// at a time, however many ask, and the item it is open on once that has gone.
//
// Rendered on the server, which runs no effects, so a dialog's are run here, and
// its clean-up when it is closed.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import React, { useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import AlertDialog from './AlertDialog'
import { useLastKnown } from './useLastKnown'

test('a dialog asked while another is open takes its place, and focus goes back to what opened the first', () => {
  const { useEffect } = React
  const focus = []
  const button = name => ({ focus: () => focus.push(name) })
  globalThis.document = { activeElement: button('Cancel in the drawer') }
  // Opens a dialog and returns what closes it.
  const open = (onCancel) => {
    const cleanUps = []
    React.useEffect = (effect) => { const undo = effect(); if (undo) cleanUps.push(undo) }
    renderToStaticMarkup(<AlertDialog title="Discard?" onCancel={onCancel} footer={null} />)
    return () => cleanUps.forEach(undo => undo())
  }
  try {
    const cancelled = []
    const closeFirst = open(() => { cancelled.push('first'); closeFirst() })
    globalThis.document.activeElement = button('Keep editing in the first')
    const closeSecond = open(() => cancelled.push('second'))
    assert.deepEqual(cancelled, ['first'], 'answered as Escape would answer it')
    assert.deepEqual(focus, [], 'and the second keeps the focus')
    closeSecond()
    assert.deepEqual(focus, ['Cancel in the drawer'])

    // Closed, it is no longer the one showing.
    globalThis.document.activeElement = button('Delete')
    const closeThird = open(() => cancelled.push('third'))
    closeThird()
    assert.deepEqual([cancelled, focus.at(-1)], [['first'], 'Delete'])
  } finally {
    React.useEffect = useEffect
    delete globalThis.document
  }
})

test('a form keeps the item it is open on after it has gone, and never another one\'s', () => {
  const docs = { id: 15, name: 'Docs' }
  const renamed = { ...docs, name: 'Handbook' }
  // Each step is what the store has, and the id asked for, at that render.
  const known = (...steps) => {
    const out = []
    renderToStaticMarkup(<Form />)
    function Form() {
      const [i, next] = useState(0)
      out[i] = useLastKnown(...steps[i])
      if (i < steps.length - 1) next(i + 1)
      return null
    }
    return out
  }
  assert.deepEqual(known([docs, '15'], [renamed, '15'], [undefined, '15'], [docs, '15']), [docs, renamed, renamed, docs])
  assert.deepEqual(known([undefined, '15'], [docs, '15']), [null, docs], 'not there on arrival')
  assert.deepEqual(known([docs, 15], [undefined, 20], [null, null]), [docs, null, null])
})
