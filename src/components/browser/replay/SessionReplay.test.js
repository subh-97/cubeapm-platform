// The Session Replay tab as drawn: which of its screens an address opens, and
// what the list and the player say. Playing, seeking and the keys are the
// clock's (playback.test.js) and the browser's.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { featuredReplay, replayFor, replaysForWindow, secondAfter } from '@/data/replays'
import { REFERENCE_WINDOW, resolveWindow } from '@/data/timeWindow'
import { REPLAY_TAB, browserUrl, parseBrowserSearch } from '@/utils/browserUrl'
import SessionReplay from './SessionReplay.jsx'

const WEB = 'cubedemo-web'
const EXPECTED = /useLayoutEffect does nothing on the server/
const render = (search = '', { appId = WEB, ...props } = {}) => {
  const place = parseBrowserSearch(`service=${appId}&tab=${REPLAY_TAB}${search}`)
  const { error } = console
  console.error = (...args) => { if (!EXPECTED.test(String(args[0]))) error(...args) }
  try {
    return renderToStaticMarkup(createElement(SessionReplay, {
      appId, win: REFERENCE_WINDOW, timeRange: { kind: 'preset', value: '1h' }, place, onPlace() {},
      placeHref: patch => browserUrl({ ...place, ...patch }),
      agentConfig: null, onOpenTrace() {}, onOpenSettingsTab() {}, setToast() {}, ...props,
    }))
  } finally {
    console.error = error
  }
}
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
const all = replaysForWindow(REFERENCE_WINDOW, WEB, {})
const FEATURED = featuredReplay(REFERENCE_WINDOW, WEB)
const traced = FEATURED.events.find(e => e.traceId)

test('the list is every session of the window, twenty to begin with', () => {
  const html = render()
  assert.match(text(html), new RegExp(`Sessions ${all.rows.length.toLocaleString('en-US')} sessions`))
  assert.equal(html.match(/title="Watch this session"/g).length, 20)
  const columns = [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map(([, th]) => text(th).trim())
  assert.deepEqual(columns, ['User', 'Started', 'Length', 'Pages', 'Errors', 'Device', 'Browser', 'Entry → exit'])
  assert.ok(html.includes(`session=${all.rows[0].id}`))
})

test('the filters and the search are the address\'s', () => {
  const html = render('&filter=errors,mobile&q=page:checkout')
  assert.deepEqual([...html.matchAll(/class="chip[^>]*aria-pressed="true"[^>]*>([^<]+)/g)].map(m => m[1]), ['Has errors', 'Mobile'])
  const { rows } = replaysForWindow(REFERENCE_WINDOW, WEB, { errors: true, mobile: true, q: 'page:checkout' })
  assert.ok(rows.length > 0 && rows.every(r => r.errors > 0 && r.isMobile))
  assert.match(text(html), new RegExp(`${rows.length} of [\\d,]+ sessions`))
})

const drawnIds = html => [...html.matchAll(/class="rpl-user"[^>]*href="[^"]*session=(\w+)|href="[^"]*session=(\w+)[^"]*" class="rpl-user"/g)].map(m => m[1] ?? m[2])

test('a list returned to has the row it was left for, marked and with focus', () => {
  const { id } = all.rows[30]
  const html = render('', { watched: id })
  const ids = drawnIds(html)
  assert.ok(ids.includes(id), 'drawn, though it is past the first twenty')
  assert.equal(html.match(/data-takes-focus/g).length, 1)
  assert.match(html, new RegExp(`<tr class="selected">(?:(?!</tr>).)*session=${id}(?:(?!</tr>).)*data-takes-focus`))
  // Turned round, the same row is near the end, and still there.
  assert.match(render('&sort=started&dir=asc&filter=errors', { watched: all.rows.find(r => r.errors).id }), /<tr class="selected">/)
  // One the list does not have, or has far down: as if it had been told of none.
  const day = resolveWindow({ kind: 'preset', value: '1d' })
  const far = replaysForWindow(day, WEB, {}).rows[1500].id
  for (const props of [{ watched: 'nonsense' }, { win: day, timeRange: { kind: 'preset', value: '1d' }, watched: far }]) {
    const plain = render('', props)
    assert.equal(drawnIds(plain).length, 20)
    assert.doesNotMatch(plain, /class="selected"|data-takes-focus/)
  }
})

test('Previous and Next walk the list as it stands, turned round or not', () => {
  const ends = (search, id) => ['Previous', 'Next'].map((name) => {
    const button = render(`${search}&session=${id}`).match(new RegExp(`<button[^>]*>(?:<svg(?:(?!</svg>).)*</svg>)?${name}`))[0]
    return !/aria-disabled/.test(button)
  })
  for (const search of ['&q=error:503', '&q=error:503&sort=length', '&q=error:503&sort=length&dir=asc', '&replay=journey&step=checkout&sort=length&dir=asc']) {
    const ids = drawnIds(render(search))
    assert.deepEqual(ends(search, ids[0]), [false, true], search)
    assert.deepEqual(ends(search, ids[1]), [true, true], search)
  }
  const [first] = drawnIds(render('&sort=length&dir=asc'))
  assert.equal(replayFor(first).lengthMs, Math.min(...all.rows.map(r => r.lengthMs)))
})

test('an app that is not recorded says so, and where to change it', () => {
  for (const search of ['', '&replay=journey']) {
    const html = render(search, { appId: 'cubedemo-admin' })
    assert.match(text(html), /Session replay is off for cubedemo-admin/)
    assert.match(html, />Open Agent Configuration</)
    assert.doesNotMatch(html, /<table/)
  }
})

test('the player stands at the moment the address names', () => {
  const at = secondAfter(traced.atMs) / 1000
  const html = render(`&session=${FEATURED.id}&at=${at}`)
  assert.match(html, new RegExp(`role="slider"[^>]*aria-valuenow="${at}"`))
  assert.match(html, /<button[^>]*class="[^"]*rpl-play[^>]*>.*?Play<\/button>/)
  assert.ok(html.includes(FEATURED.user))
  assert.match(text(html), /shop\.cubedemo\.com\/checkout/)
  assert.equal(html.match(/>View trace</g).length, 1)
  assert.equal(html.match(/aria-current="true"/g).length, 1)
})

test('a session opened takes focus itself, so that its keys work', () => {
  const html = render(`&session=${FEATURED.id}`)
  assert.match(html, /<section class="rpl"[^>]*tabindex="-1"[^>]*data-takes-focus/)
  assert.equal(html.match(/data-takes-focus/g).length, 1)
})

test('View trace stands beside an event that has no second line, and under one that has', () => {
  const kinds = { 'has-trace-under': 0, 'has-trace-beside': 0 }
  for (const row of all.rows.slice(0, 40)) {
    const html = render(`&session=${row.id}&at=0`)
    const [, kind, event] = html.match(/<li class="[^"]*(has-trace-\w+)[^"]*">(.*?)<\/li>/)
    assert.equal(/rpl-event-detail/.test(event), kind === 'has-trace-under', row.id)
    kinds[kind]++
  }
  assert.ok(Object.values(kinds).every(n => n > 0), JSON.stringify(kinds))
})

test('a call with no trace of its own says why on hover', () => {
  assert.match(render(`&session=${FEATURED.id}&at=1`), /title="No trace kept: one is kept from each session"/)
})

test('trace=1 opens the trace over the events', () => {
  const html = render(`&session=${FEATURED.id}&at=134&trace=1`)
  const words = text(html)
  assert.match(words, /Trace behind this call/)
  assert.match(words, /payment-service failed after \d\.\d s: could not get a Redis connection\./)
  assert.match(words, /GET redis\.session:\*/)
  assert.match(html, new RegExp(`href="/trace/${traced.traceId}"[^>]*>Open trace`))
  assert.doesNotMatch(html, />View trace</)
})

test('a session that cannot be played says which it is, with a way back', () => {
  for (const [id, said] of [['nonsense', /Session not found/], [FEATURED.id.slice(0, 20), /Session not found/]]) {
    const html = render(`&session=${id}`)
    assert.match(text(html), said)
    assert.match(html, /Back to sessions<\/a>/)
  }
  // Another app's session is not this one's.
  assert.match(text(render(`&session=${FEATURED.id}`, { appId: 'cubedemo-admin' })), /Session not found/)
})

test('a session opened from the journey goes back to it', () => {
  const html = render(`&replay=journey&step=checkout&session=${FEATURED.id}&at=3`)
  assert.match(html, /<a href="[^"]*replay=journey&amp;step=checkout" class="alr-link rpl-back">.*?Back to journey<\/a>/)
})
