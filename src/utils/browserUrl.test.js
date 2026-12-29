// The Browser page's URL: what a link lands on, and what the page writes back.
//
// Two contracts. A link copied out of the production Browser page has to land
// on the same app, tab and Traces filters here, leftovers and all. And what
// the page writes has to read back to the same state, in one spelling, because
// the page holds no other copy: it parses the address bar on every render and
// corrects it to browserSearch's spelling, which only settles if parsing that
// spelling gives the same spelling again.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TIME_PRESETS } from '@/utils/timeRange'
import { sameSearch } from '@/utils/searchParams'
import {
  BROWSER_PATH, BROWSER_TABS, DEFAULT_BROWSER_TAB, BROWSER_VIEWS, BROWSER_KINDS,
  REPLAY_TAB, REPLAY_VIEWS, REPLAY_FILTERS, REPLAY_STEPS, REPLAY_SORTS, REPLAY_DIRS,
  parseBrowserSearch, browserSearch, browserUrl,
} from './browserUrl.js'

// The page's apps, most severe first, as the data module hands them out. Kept
// literal here so this test does not depend on the incident's current shape.
const APPS = ['cubedemo-web', 'cubedemo-admin']

const DEFAULTS = {
  service: 'cubedemo-web', tab: 'pageviews', view: 'graph', kind: 'server', endpoint: '', error: '', time: null,
}

// What Session Replay's own keys read as when an address names none of them.
const REPLAY_DEFAULTS = { session: '', replay: 'sessions', at: null, trace: false, q: '', filter: [], step: '', sort: 'started', dir: 'desc' }

// ---------- The user's link ----------

// Exactly as pasted out of production: the Errors page's `index` and `name`
// leaked into it, `refresh` is a timestamp, and `tab` comes near the end.
const USER_SEARCH = '?service=cubedemo-web&view=graph&index=cube%3Aerror&error=TypeError&name=POST+api.stripe.com%2Fv1%2Fpayment_intents&kind=server&time=7d&refresh=1791403390990&tab=pageviews&endpoint=%2Faccount%2F%3AuserId%2Fwishlist'

test('the production link lands on its app, tab, filters and range', () => {
  assert.deepEqual(parseBrowserSearch(USER_SEARCH, APPS), {
    service: 'cubedemo-web',
    tab: 'pageviews',
    view: 'graph',
    kind: 'server',
    endpoint: '/account/:userId/wishlist',
    error: 'TypeError',
    time: '7d',
  })
})

test('the leading ? is optional', () => {
  assert.deepEqual(parseBrowserSearch(USER_SEARCH.slice(1), APPS), parseBrowserSearch(USER_SEARCH, APPS))
})

test('name is the Errors page\'s span name, never the Traces endpoint', () => {
  const s = parseBrowserSearch('?service=cubedemo-web&tab=traces&name=POST+api.stripe.com%2Fv1%2Fpayment_intents', APPS)
  assert.equal(s.endpoint, '')
  assert.deepEqual(Object.keys(s), Object.keys(DEFAULTS))
})

// The Errors tab's ↗ on an Ajax row, as production writes it: the endpoint is
// the ajax call's span name, the error its HTTP status.
const AJAX_SEARCH = '?service=cubedemo-web&tab=traces&view=graph&kind=client&endpoint=GET+search.cubedemo.com%3A443%2Fv1%2Fsearch%2Fwealth&error=404&time=7d'
const AJAX_STATE = {
  service: 'cubedemo-web',
  tab: 'traces',
  view: 'graph',
  kind: 'client',
  endpoint: 'GET search.cubedemo.com:443/v1/search/wealth',
  error: '404',
  time: '7d',
}

test('an Ajax link lands on Traces, filtered to that call and status', () => {
  assert.deepEqual(parseBrowserSearch(AJAX_SEARCH, APPS), AJAX_STATE)
  // A space spelled %20 rather than + is the same endpoint.
  assert.deepEqual(parseBrowserSearch(AJAX_SEARCH.replace('GET+', 'GET%20'), APPS), AJAX_STATE)
})

// ---------- Fallbacks ----------

test('a bare URL is the most severe app on Page Views, Graph, Script, unfiltered', () => {
  assert.deepEqual(parseBrowserSearch('', APPS), DEFAULTS)
  assert.deepEqual(parseBrowserSearch('?', APPS), DEFAULTS)
  assert.deepEqual(parseBrowserSearch(undefined, APPS), DEFAULTS)
  assert.deepEqual(parseBrowserSearch(null, APPS), DEFAULTS)
})

test('an unknown app falls back to the first, most severe one', () => {
  assert.equal(parseBrowserSearch('?service=no-such-app', APPS).service, 'cubedemo-web')
  assert.equal(parseBrowserSearch('?service=', APPS).service, 'cubedemo-web')
  assert.equal(parseBrowserSearch('?service=toString', APPS).service, 'cubedemo-web')
  assert.equal(parseBrowserSearch('?service=cubedemo-admin', APPS).service, 'cubedemo-admin')
  // Whatever the severity order, a known app stays the one the link names.
  assert.equal(parseBrowserSearch('?service=cubedemo-web', [...APPS].reverse()).service, 'cubedemo-web')
  assert.equal(parseBrowserSearch('?service=no-such-app', [...APPS].reverse()).service, 'cubedemo-admin')
})

test('without an app list the service is read as written', () => {
  assert.equal(parseBrowserSearch('?service=no-such-app').service, 'no-such-app')
  assert.equal(parseBrowserSearch('').service, '')
  assert.equal(parseBrowserSearch('?service=x', []).service, '')
})

test('every production tab is read; anything else is Page Views', () => {
  for (const tab of BROWSER_TABS) assert.equal(parseBrowserSearch(`?tab=${tab}`, APPS).tab, tab)
  for (const tab of ['', 'bogus', 'overview', 'constructor', '__proto__']) {
    assert.equal(parseBrowserSearch(`?tab=${tab}`, APPS).tab, 'pageviews')
  }
})

test('view is Graph unless it says table; kind is Script unless it says client', () => {
  assert.equal(parseBrowserSearch('?view=table', APPS).view, 'table')
  for (const v of ['graph', '', 'list', 'chart']) assert.equal(parseBrowserSearch(`?view=${v}`, APPS).view, 'graph')
  assert.equal(parseBrowserSearch('?kind=client', APPS).kind, 'client')
  for (const k of ['server', '', 'ajax', 'script']) assert.equal(parseBrowserSearch(`?kind=${k}`, APPS).kind, 'server')
})

test('time is kept only when it is a preset', () => {
  for (const { value } of TIME_PRESETS) assert.equal(parseBrowserSearch(`?time=${value}`, APPS).time, value)
  for (const t of ['', '90d', '1700000000000~1700003600000', 'now']) {
    assert.equal(parseBrowserSearch(`?time=${encodeURIComponent(t)}`, APPS).time, null)
  }
})

test('filter values lose their edges, not their insides', () => {
  const s = parseBrowserSearch('?endpoint=+GET+a.com:443/x++&error=%20404%20', APPS)
  assert.equal(s.endpoint, 'GET a.com:443/x')
  assert.equal(s.error, '404')
})

// ---------- What the page writes ----------

test('the production link is rewritten to one readable spelling', () => {
  const canon = browserSearch(parseBrowserSearch(USER_SEARCH, APPS))
  assert.equal(canon, '?service=cubedemo-web&endpoint=/account/:userId/wishlist&error=TypeError')
  assert.equal(browserUrl(parseBrowserSearch(USER_SEARCH, APPS)), `/browser${canon}`)
  assert.equal(browserSearch(parseBrowserSearch(AJAX_SEARCH, APPS)),
    '?service=cubedemo-web&tab=traces&kind=client&endpoint=GET+search.cubedemo.com:443/v1/search/wealth&error=404')
})

test('a bare /browser is pinned to its app', () => {
  assert.equal(browserUrl(parseBrowserSearch('', APPS)), '/browser?service=cubedemo-web')
})

test('defaults are left out, and time is never written', () => {
  assert.equal(browserSearch({ service: 'cubedemo-web' }), '?service=cubedemo-web')
  assert.equal(browserSearch({ ...DEFAULTS, time: '7d' }), '?service=cubedemo-web')
  assert.equal(browserSearch({ ...AJAX_STATE, tab: 'pageviews', kind: 'server', endpoint: '', error: '' }), '?service=cubedemo-web')
  assert.equal(browserSearch({ service: 'cubedemo-web', view: 'table' }), '?service=cubedemo-web&view=table')
  assert.equal(browserSearch({}), '')
  assert.equal(browserSearch(), '')
  assert.equal(browserUrl({}), BROWSER_PATH)
})

test('a value the page does not have is written as its default', () => {
  assert.equal(browserSearch({ service: 'a', tab: 'bogus', view: 'list', kind: 'ajax' }), '?service=a')
  assert.equal(browserSearch({ service: 'a', endpoint: null, error: undefined }), '?service=a')
})

test('keys are written in one order, whatever order the state has them in', () => {
  const state = { error: '500', endpoint: '/cart', kind: 'client', view: 'table', tab: 'traces', service: 'cubedemo-admin' }
  assert.equal(browserSearch(state), '?service=cubedemo-admin&tab=traces&view=table&kind=client&endpoint=/cart&error=500')
})

test('the constants match production', () => {
  assert.equal(BROWSER_PATH, '/browser')
  assert.deepEqual(BROWSER_TABS, ['pageviews', 'ajax-calls', 'web-vitals', 'errors', 'session-replay', 'traces'])
  assert.equal(DEFAULT_BROWSER_TAB, 'pageviews')
  assert.deepEqual(BROWSER_VIEWS, ['graph', 'table'])
  // Production's values, under the page's words; Script is the default.
  assert.deepEqual(BROWSER_KINDS, [{ id: 'server', label: 'Script' }, { id: 'client', label: 'Ajax' }])
  assert.equal(parseBrowserSearch('').kind, BROWSER_KINDS[0].id)
})

// ---------- Session Replay ----------

const replay = q => parseBrowserSearch(`?service=cubedemo-web&tab=session-replay${q}`, APPS)
const placeOf = state => Object.fromEntries(Object.keys(REPLAY_DEFAULTS).map(key => [key, state[key]]))
const written = place => browserSearch({ service: 'cubedemo-web', tab: REPLAY_TAB, ...place })
const REPLAY_BASE = '?service=cubedemo-web&tab=session-replay'

test('Session Replay opens on the list of sessions, newest first', () => {
  assert.deepEqual(replay(''), { ...DEFAULTS, tab: 'session-replay', ...REPLAY_DEFAULTS })
  assert.equal(written(REPLAY_DEFAULTS), REPLAY_BASE)
  assert.equal(written({}), REPLAY_BASE)
})

test('a link to a moment in a session opens on it', () => {
  assert.deepEqual(placeOf(replay('&session=8f2c1a90be44d713&at=72')), { ...REPLAY_DEFAULTS, session: '8f2c1a90be44d713', at: 72 })
  assert.equal(written({ session: '8f2c1a90be44d713', at: 72 }), `${REPLAY_BASE}&session=8f2c1a90be44d713&at=72`)
  // The first second is a moment, and none is not.
  assert.equal(replay('&session=a&at=0').at, 0)
  assert.equal(written({ session: 'a', at: 0 }), `${REPLAY_BASE}&session=a&at=0`)
  assert.equal(written({ session: 'a', at: null }), `${REPLAY_BASE}&session=a`)
  assert.equal(written({ session: 'a', at: 72.9 }), `${REPLAY_BASE}&session=a&at=72`, 'whole seconds, as the clock shows them')
})

test('the trace beside a session is in its address, and only a session has one', () => {
  assert.deepEqual(placeOf(replay('&session=8f2c1a90be44d713&at=134&trace=1')), { ...REPLAY_DEFAULTS, session: '8f2c1a90be44d713', at: 134, trace: true })
  assert.equal(written({ trace: true, session: 'a', at: 134, q: 'x' }), `${REPLAY_BASE}&session=a&at=134&trace=1&q=x`)
  assert.equal(written({ trace: true, session: 'a' }), `${REPLAY_BASE}&session=a&trace=1`)
  assert.equal(written({ trace: false, session: 'a' }), `${REPLAY_BASE}&session=a`)
  assert.equal(written({ trace: true }), REPLAY_BASE)
  for (const q of ['&trace=1', '&session=a&trace=0', '&session=a&trace=true', '&session=a&trace=']) assert.equal(replay(q).trace, false, q)
})

test('Session Replay\'s keys are written in one order, whatever order the state has them in', () => {
  assert.equal(
    written({ dir: 'asc', sort: 'length', step: 'checkout', filter: ['mobile', 'errors'], q: 'user:cus_7f', at: 9, replay: 'journey', session: 'a' }),
    `${REPLAY_BASE}&session=a&replay=journey&at=9&q=user:cus_7f&filter=errors,mobile&step=checkout&sort=length&dir=asc`,
  )
  assert.equal(browserSearch({ ...DEFAULTS, tab: REPLAY_TAB, kind: 'client', view: 'table', session: 'a' }),
    `${REPLAY_BASE}&view=table&kind=client&session=a`)
})

test('what Session Replay does not have is read as not there', () => {
  for (const q of [
    '&replay=list', '&replay=constructor', '&at=5', '&session=&at=5', '&filter=', '&filter=slow,ERRORS', '&filter=toString',
    '&step=cart', '&sort=started', '&sort=user', '&sort=__proto__', '&dir=up', '&dir=desc', '&q=++',
  ]) assert.deepEqual(placeOf(replay(q)), REPLAY_DEFAULTS, q)
  for (const at of ['-1', '1.5', '1e3', 'NaN', '0x10', '1234567', '12s']) assert.equal(replay(`&session=a&at=${at}`).at, null, at)
  assert.deepEqual(replay('&filter=mobile,bogus, errors,mobile').filter, ['errors', 'mobile'])
  assert.equal(replay('&replay=journey&step=refund').step, '')
  for (const at of [-1, NaN, Infinity, 'soon', {}]) assert.equal(written({ session: 'a', at }), `${REPLAY_BASE}&session=a`, String(at))
  assert.equal(written({ replay: 'list', filter: 'errors', sort: 'user', step: 'cart' }), `${REPLAY_BASE}&filter=errors`)
})

test('no other tab reads or writes Session Replay\'s keys', () => {
  const all = '&session=a&replay=journey&at=9&trace=1&q=x&filter=errors&step=cart&sort=length&dir=asc'
  for (const tab of BROWSER_TABS.filter(t => t !== REPLAY_TAB)) {
    const state = parseBrowserSearch(`?service=cubedemo-web&tab=${tab}${all}`, APPS)
    assert.deepEqual(state, { ...DEFAULTS, tab }, tab)
    assert.equal(browserSearch({ ...replay(all), tab }), browserSearch({ service: 'cubedemo-web', tab }), tab)
  }
})

test('every Session Replay address reads back to the same place, and settles in one write', () => {
  let n = 0
  for (const session of ['', '8f2c1a90be44d713', 'a b&c=d']) {
    for (const view of REPLAY_VIEWS) {
      for (const at of [null, 0, 194]) {
        for (const q of ['', 'user:cus_7f31c2a9 AND page:"/cart"', '50% off, x+y']) {
          for (const filter of [[], ['errors'], ['mobile'], REPLAY_FILTERS]) {
            for (const step of ['', ...REPLAY_STEPS]) {
              for (const sort of REPLAY_SORTS) {
                for (const dir of REPLAY_DIRS) {
                  const place = { session, replay: view, at, trace: at === 194, q, filter, step, sort, dir }
                  const search = written(place)
                  const read = parseBrowserSearch(search, APPS)
                  assert.deepEqual(placeOf(read), { ...place, at: session ? at : null, trace: !!session && at === 194, step: view === 'journey' ? step : '' }, search)
                  assert.equal(browserSearch(read), search)
                  n++
                }
              }
            }
          }
        }
      }
    }
  }
  assert.ok(n > 3000)
})

// ---------- Round trips ----------

// Real endpoints of both kinds, plus the characters a query string cares
// about, so nothing the page can hold gets lost or reshaped on the way out.
const ENDPOINTS = [
  '', '/', '/account/:userId/wishlist', '/product/:sku', 'https://shop.cubedemo.com/checkout',
  'GET search.cubedemo.com:443/v1/search/wealth', 'POST payment.cubedemo.com:443/v1/payments',
  'a&b=c', '50% off', 'x+y', 'q?x=1', '#frag', 'é/ü, ok', "it's \"quoted\"",
]
const ERRORS = ['', 'TypeError', 'NetworkError', '404', '500']

function* states() {
  for (const service of APPS) {
    for (const tab of BROWSER_TABS) {
      for (const view of BROWSER_VIEWS) {
        for (const kind of ['server', 'client']) {
          for (const endpoint of ENDPOINTS) {
            for (const error of ERRORS) yield { service, tab, view, kind, endpoint, error }
          }
        }
      }
    }
  }
}

test('everything the page writes reads back to the same state', () => {
  let n = 0
  for (const s of states()) {
    const search = browserSearch(s)
    assert.deepEqual(parseBrowserSearch(search, APPS), { ...s, time: null, ...(s.tab === REPLAY_TAB ? REPLAY_DEFAULTS : null) }, search)
    assert.equal(browserUrl(s), BROWSER_PATH + search)
    n++
  }
  assert.ok(n > 1000)
})

test('the written spelling is a fixed point, so the page\'s correction settles', () => {
  const messy = [
    USER_SEARCH, AJAX_SEARCH, '', '?tab=errors&service=cubedemo-admin&kind=client',
    '?endpoint=%2Fcart&service=nope&view=table&view=graph&refresh=1', '?error=404&error=500&tab=traces',
  ]
  for (const raw of messy) {
    const once = browserSearch(parseBrowserSearch(raw, APPS))
    assert.equal(browserSearch(parseBrowserSearch(once, APPS)), once, raw)
  }
})

test('the browser\'s own re-escaping of a written URL is not a difference', () => {
  for (const s of states()) {
    if (s.view !== 'graph' || s.kind !== 'server') continue
    const written = browserSearch(s)
    const shown = new URL(`https://example.test${browserUrl(s)}`).search
    assert.ok(sameSearch(written, shown), `${written} vs ${shown}`)
  }
})
