// The Mobile page as it is drawn, through its address: every tab, both detail
// pages, and what each says when there is nothing to show (docs/mobile/DESIGN.md
// 4 and 6). Clicks, focus and the toasts are checked in the running page.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { REFERENCE_WINDOW as win } from '@/data/timeWindow'
import { MOBILE_BACKENDS, mobileAnrsForWindow, mobileCrashesForWindow, mobileExternalForWindow, mobileFatalForWindow, mobileScope } from '@/data/mobile'
import { MOBILE_TABS, mobileUrl } from '@/utils/mobileUrl'
import { serviceUrl } from '@/utils/route'
import MobileView from '@/pages/MobileView.jsx'

const noop = () => {}
const HOUR = { kind: 'preset', value: '1h' }

// A server render has no size to draw a chart at and no layout effects.
const EXPECTED = /width\(-?\d+\) and height\(-?\d+\) of chart|useLayoutEffect does nothing on the server/
function quietly(fn) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try { return fn() } finally { Object.assign(console, { warn, error }) }
}

const at = (state, timeRange = HOUR) => quietly(() => renderToStaticMarkup(
  <MemoryRouter initialEntries={[typeof state === 'string' ? state : mobileUrl(state)]}>
    <MobileView goHome={noop} timeRange={timeRange} setTimeRange={noop} setToast={noop} onOpenLink={noop} onOpenTrace={noop} />
  </MemoryRouter>,
))
const words = html => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
const attr = (tag, name) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]
const ios = { field: 'os_name', operator: '=', values: ['iOS'] }

const [crash] = mobileCrashesForWindow(win).rows
const [anr] = mobileAnrsForWindow(win).rows
const SCREENS = {
  ...Object.fromEntries(MOBILE_TABS.map(tab => [tab, { tab }])),
  'External, a path': { tab: 'external', section: 'HTTP POST api.cubedemo.com', endpoint: '/v1/payments' },
  'External, graphs': { tab: 'external', view: 'graph' },
  'Errors by path': { tab: 'errors', group: 'path' },
  'Errors by kind': { tab: 'errors', group: 'kind' },
  'Devices, one picked': { tab: 'devices', pick: 'Apple iPad Air' },
  'Releases, graphs': { tab: 'release-versions', view: 'graph' },
  'a crash': { tab: 'crashes', crash_location: crash.location },
  'an ANR': { tab: 'anr', anr_description: anr.description },
  'one platform': { tab: 'overview', filters: [ios] },
}
const drawn = Object.fromEntries(Object.entries(SCREENS).map(([name, state]) => [name, at(state)]))

test('every tab is drawn at an hour, with its strip, and nothing in it is a missing value', () => {
  for (const [name, html] of Object.entries(drawn)) {
    assert.match(html, /role="tabpanel"/, name)
    assert.equal((html.match(/role="tab" aria-selected="true"[^>]*class="view-tab active"/g) ?? []).length, 1, name)
    assert.doesNotMatch(html, /undefined|UNSET|NaN|\[object/, name)
    assert.doesNotMatch(words(html), /\bnull\b|Infinity/, name)
  }
})

test('every control has a name, and none is called "See"', () => {
  for (const [name, html] of Object.entries(drawn)) {
    for (const [, tag, body] of html.matchAll(/<(?:button|a)( [^>]*)>([\s\S]*?)<\/(?:button|a)>/g)) {
      const said = (attr(tag, 'aria-label') ?? words(body)).trim() || attr(tag, 'title')
      assert.ok(said, `${name}: ${tag.slice(0, 90)}`)
      assert.doesNotMatch(said, /^See\b/, name)
    }
  }
})

test('no colour is written into the page by hand', () => {
  for (const [name, html] of Object.entries(drawn)) {
    // A legend's swatches are its lines', off the chart palette.
    const rest = html.replace(/<span class="drill2-swatch"[^>]*>/g, '')
    assert.deepEqual(rest.match(/style="[^"]*#[0-9a-f]{3,8}\b[^"]*"/gi) ?? [], [], name)
  }
})

test('Overview is its twelve cards, which open the tab they are about', () => {
  assert.match(drawn.overview, /href="\/mobile\?[^"]*tab=crashes[^"]*"/)
  assert.equal((drawn.overview.match(/class="score-fig brw-sum-val"/g) ?? []).length, 12)
})

test('a path with a service of ours says how the service itself did; one without does not', () => {
  assert.match(words(drawn['External, a path']), /payment-service itself failed [\d.]+% of the calls it handled\. Phones also count calls that never reached it\./)
  const other = mobileExternalForWindow(win).rows.flatMap(r => r.paths).find(p => !p.backend)
  const html = at({ tab: 'external', section: `HTTP ${other.endpoint}`, endpoint: other.path })
  assert.match(words(html), new RegExp(`Showing ${other.endpoint.replace(/\./g, '\\.')}`))
  assert.doesNotMatch(words(html), /itself failed/)
})

test('an address the app never calls says so, with no figures and nothing to open', () => {
  for (const [section, endpoint] of [['HTTP GET nope.com', '/x'], ['HTTP GET api.cubedemo.com', '/v1/nope']]) {
    const html = at({ tab: 'external', section, endpoint })
    const said = words(html)
    assert.match(said, /Showing GET \S+ The app does not call this address, so there is nothing to show for it\. Show all endpoints/)
    assert.doesNotMatch(said, /Open its failed requests|View these requests in Mobile Traces(?!:)/)
    const cards = [...html.matchAll(/class="score-fig brw-sum-val"[^>]*>([\s\S]*?)<\/div>/g)].map(m => words(m[1]).trim())
    assert.deepEqual(cards, ['—', '—', '—'])
  }
  // One it calls, that did not fail here, has no failed requests to open.
  const fine = mobileExternalForWindow(win, mobileScope({ sv: '4.2.0', filters: [ios] })).rows.flatMap(r => r.paths).find(p => !p.errors)
  if (fine) {
    const said = words(at({ tab: 'external', section: `HTTP ${fine.endpoint}`, endpoint: fine.path, sv: '4.2.0', filters: [ios] }))
    assert.doesNotMatch(said, /Open its failed requests/)
    assert.match(said, /View these requests in Mobile Traces/)
  }
})

test('with a path picked, the graph is that endpoint\'s paths, and the line picked out is the cards\' own', () => {
  const { paths } = mobileExternalForWindow(win).rows.find(r => r.endpoint === 'POST api.cubedemo.com')
  const pay = paths.find(p => p.path === '/v1/payments')
  const legend = state => [...at({ tab: 'external', view: 'graph', section: 'HTTP POST api.cubedemo.com', ...state })
    .matchAll(/class="drill2-item[^"]*" aria-pressed="(true|false)"[\s\S]*?class="drill2-label">([^<]*)<\/span><span class="drill2-val">([^<]*)</g)]
    .map(([, pressed, label, value]) => [pressed === 'true', `${label} ${value}`])
  const byPath = legend({ endpoint: '/v1/payments' })
  assert.equal(byPath.length, 3 * paths.length)
  assert.ok(byPath.every(([, said]) => said.startsWith('/')), JSON.stringify(byPath.slice(0, 3)))
  assert.deepEqual(byPath.filter(([on]) => on).map(([, said]) => said)[0], `/v1/payments ${pay.requests.toLocaleString()}`)
  // Without one it is every endpoint, as it was.
  assert.ok(legend({}).every(([, said]) => !said.startsWith('/')))
})

test('the two judged rates of a phone are marked in its row as they are on its card', () => {
  for (const tab of ['devices', 'os']) {
    const rows = [...drawn[tab].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => m[1]).filter(r => r.includes('mob-name'))
    assert.ok(rows.length > 3)
    for (const r of rows) assert.equal((r.match(/class="mob-rated"><span[^>]*rounded-full/g) ?? []).length, 2, words(r))
  }
})

test('a link to a service is that endpoint\'s own page, the same address everywhere', () => {
  const allowed = new Set([...MOBILE_BACKENDS.values()].map(b => serviceUrl(b.service, 'detail', b.endpoint).replace(/&/g, '&amp;')))
  let seen = 0
  for (const [name, html] of Object.entries(drawn)) {
    for (const [, href] of html.matchAll(/href="(\/service\/[^"]*)"/g)) {
      assert.ok(allowed.has(href), `${name}: ${href}`)
      seen++
    }
  }
  assert.ok(seen >= 6)
})

test('a crash\'s page: what, how many, whom it hits, one sample, its stack and its events', () => {
  const said = words(drawn['a crash'])
  const f = mobileFatalForWindow(win, mobileScope(), 'crash', crash.location)
  assert.match(said, /All crashes/)
  assert.ok(said.includes(crash.location))
  assert.ok(said.includes(`${f.count} crashes`))
  assert.ok(said.includes(`1 of ${f.count}`))
  for (const part of ['Who it hits', 'What came before it', 'Stack trace', 'Event trail', 'only 4.2.8']) assert.ok(said.includes(part), part)
  assert.match(drawn['a crash'], /is-app/)
})

test('an ANR\'s page reads its thread dump', () => {
  const said = words(drawn['an ANR'])
  assert.match(said, /The main thread is waiting for a lock held by "payment-retry" \(thread 23\)/)
  assert.ok(said.includes('Thread dump'))
  assert.ok(!said.includes('Event trail'))
})

test('a sample named in the address is the one shown, and one that is gone gives the newest', () => {
  const f = mobileFatalForWindow(win, mobileScope(), 'crash', crash.location)
  assert.ok(words(at({ ...SCREENS['a crash'], sample: f.events[2].id })).includes(`3 of ${f.count}`))
  assert.ok(words(at({ ...SCREENS['a crash'], sample: 'mob_1_1_1' })).includes(`1 of ${f.count}`))
})

test('nothing to show is said, and the way out is beside it', () => {
  const none = words(at({ tab: 'overview', filters: [ios, { field: 'device_model', operator: '=', values: ['Pixel 8'] }] }))
  assert.match(none, /No devices match these filters .*Clear filters/)
  const anrs = words(at({ tab: 'anr', filters: [ios] }))
  assert.match(anrs, /iOS has no ANRs .*Show Android/)
  assert.match(words(drawn['one platform']), /iOS has no ANRs/)
  assert.doesNotMatch(words(drawn.overview), /iOS has no ANRs/)
  assert.match(words(at({ tab: 'crashes', crash_location: 'Nope.swift line 1' })), /No such crash location .*All crashes/)
  assert.match(words(at({ tab: 'crashes', crash_location: crash.location, sv: '4.2.1' })), /No crash at this location matches the filters .*Clear filters/)
  const later = { kind: 'absolute', from: Date.now() + 86_400_000, to: Date.now() + 90_000_000 }
  assert.match(words(at({ tab: 'overview' }, later)), /No mobile data in this time range/)
  const quiet = words(at({ tab: 'crashes', crash_location: 'OrderCache.kt line 54 in x' }))
  assert.match(quiet, /No such crash location/)
})

test('a search says how much of the list it leaves', () => {
  assert.match(words(at({ tab: 'devices', q: 'Redmi' })), /1 of 7 devices/)
  assert.match(words(at({ tab: 'crashes', q: 'nothing like it' })), /No crash locations match "nothing like it"/)
})

test('a link production makes opens here: an app that is not one, an older path link, filters it cannot use', () => {
  assert.ok(words(at('/mobile?service=notify-service&tab=crashes')).includes('Cubedemo Shop'))
  assert.match(words(at('/mobile?tab=detail&endpoint=/v1/tokens')), /Showing POST api\.stripe\.com\/v1\/tokens/)
  assert.match(at('/mobile?filters=%7Bnope'), /class="score-fig brw-sum-val"/)
})
