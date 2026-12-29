import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { featuredReplay } from '@/data/replays'
import { slowRequestsForWindow } from '@/data/services'
import { REFERENCE_WINDOW } from '@/data/timeWindow'
import WatchReplay from './WatchReplay.jsx'

const draw = traceId => renderToStaticMarkup(createElement(WatchReplay, { traceId, onOpenLink() {} }))

test('a browser trace leads to its session, at the second it is about', () => {
  const { id, traceId, events } = featuredReplay(REFERENCE_WINDOW, 'cubedemo-web')
  const at = Math.ceil(events.find(e => e.traceId).atMs / 1000)
  const html = draw(traceId)
  assert.match(html, /Watch replay<\/a>$/)
  assert.ok(html.includes(`href="/browser?service=cubedemo-web&amp;tab=session-replay&amp;session=${id}&amp;at=${at}"`), html)
})

test('a trace no recorded session kept has nothing to watch', () => {
  assert.equal(draw(slowRequestsForWindow(REFERENCE_WINDOW)[0].traceId), '')
  assert.equal(draw('nonsense'), '')
})
