// The drawer of saved queries is opened by people who have none, on Logs and on
// every trace explorer. Its empty shelf once named an icon the file did not
// import, which took the whole app down with it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import MyQueriesDrawer from './MyQueriesDrawer.jsx'

const noop = () => {}
const drawer = saved => renderToStaticMarkup(<MyQueriesDrawer saved={saved} onClose={noop} onApply={noop} onDelete={noop} />)

test('with nothing saved it says so, and how a query gets here', () => {
  const out = drawer([])
  assert.match(out, /<span class="sq-empty-icon"><svg/)
  assert.match(out, /No saved queries yet/)
  assert.match(out, /Save Query/)
  assert.doesNotMatch(out, /Search saved queries/, 'there is nothing to search')
})

test('with a query saved it lists it, and offers the search', () => {
  const out = drawer([{ id: 'q1', name: 'Slow checkouts', chips: [], pipes: [] }])
  assert.match(out, /Slow checkouts/)
  assert.match(out, /Search saved queries/)
  assert.doesNotMatch(out, /No saved queries yet/)
})
