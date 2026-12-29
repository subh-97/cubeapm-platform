// A way on from Mobile is a link when there is an address to give and a button
// when there is not, with one look.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import MobLink from './MobLink.jsx'

const html = el => renderToStaticMarkup(el)
const noop = () => {}

test('with an address it is a link to it', () => {
  assert.equal(html(<MobLink href="/mobile?tab=errors" onOpen={noop} className="mob-back" title="Every failure" label="All failures">All</MobLink>),
    '<a href="/mobile?tab=errors" class="mob-link mob-back" title="Every failure" aria-label="All failures">All</a>')
})

test('without one it is a button', () => {
  assert.equal(html(<MobLink onOpen={noop}>View these requests</MobLink>), '<button type="button" class="mob-link">View these requests</button>')
})
