// The leave guard as a form holds it (utils/leaveGuard.js has the history).
// Risks: a dialog that asks from under an open drawer, where it cannot be
// answered, and a form that saves again while it is on its way out.
//
// Rendered on the server, which runs no effects, so they are run as they come.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { useLeaveGuard } from './useLeaveGuard'

const noop = () => {}

function render(Form) {
  const { useEffect } = React
  React.useEffect = (effect) => { effect() }
  const entry = { state: { idx: 1 } }
  globalThis.window = {
    history: { get state() { return entry.state }, length: 3, pushState: (state) => { entry.state = state }, go: noop, back: noop },
    location: { pathname: '/alerts/501/edit', href: '/alerts/501/edit' },
    addEventListener: noop,
    removeEventListener: noop,
  }
  globalThis.document = { activeElement: null }
  try {
    return renderToStaticMarkup(createElement(Form))
  } finally {
    React.useEffect = useEffect
    delete globalThis.window
    delete globalThis.document
  }
}

test('it asks over whatever the form has open', () => {
  let asked = false
  const html = render(function Form() {
    const { leave, dialog } = useLeaveGuard({ dirty: true, title: 'Discard changes to this rule?', body: 'Nothing is saved.' })
    if (!asked) {
      asked = true
      leave(noop)
    }
    return dialog
  })
  // The layer a drawer's own dialogs are lifted by, or the drawer covers it.
  assert.match(html, /^<div class="cfg-dialog-layer"><div class="tw-modal-overlay"/)
  assert.match(html, /Discard changes to this rule\?/)
})

test('a form on its way out says so at once, to a second press of Save', () => {
  const said = []
  render(function Form() {
    const { finish, finished } = useLeaveGuard({ dirty: true, title: 'x' })
    said.push(finished())
    finish(noop, { back: true })
    said.push(finished())
    return null
  })
  assert.deepEqual(said, [false, true])
})
