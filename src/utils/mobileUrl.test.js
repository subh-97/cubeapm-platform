// The Mobile page's URL: what a production link lands on, what it could not
// bring with it, and what the page writes back.
//
// Two contracts, as on the Browser page. A link copied out of production lands
// on the same app, tab and filters, and a filter this page has no way to apply
// is named rather than dropped in silence. And what the page writes reads back
// to the same state in the same spelling, because the page holds no other copy.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sameSearch } from '@/utils/searchParams'
import {
  MOBILE_PATH, MOBILE_TABS, MOBILE_FILTER_FIELDS, MOBILE_FILTER_OPERATORS, MOBILE_VIEWS, MOBILE_ERROR_GROUPS,
  MOBILE_BREAKDOWNS, MOBILE_TRAILS, parseMobileSearch, mobileSearch, mobileUrl, mobileOnTab, mobileTracesFilters,
} from './mobileUrl.js'

const APPS = ['Cubedemo Shop', 'Cubedemo Rider']
const DEFAULTS = {
  service: 'Cubedemo Shop', tab: 'overview', sv: '', filters: [], section: '', endpoint: '',
  crash_location: '', anr_description: '', view: 'table', pick: '', group: 'status',
  by: 'device', sample: '', trail: 'newest', q: '', time: null,
}
const PIXEL = { field: 'device_model', operator: '=', values: ['Pixel 8'] }
const withFilters = list => `?service=Cubedemo%20Shop&tab=errors&filters=${encodeURIComponent(JSON.stringify(list))}`

// ---------- In ----------

test('a bare address opens the first app on Overview', () => {
  assert.deepEqual(parseMobileSearch('', APPS), { state: DEFAULTS, dropped: null })
  assert.equal(mobileUrl(parseMobileSearch('', APPS).state), '/mobile?service=Cubedemo+Shop&tab=overview')
  assert.equal(MOBILE_PATH, '/mobile')
})

test('a production link lands on its app, tab, filters, release and range', () => {
  const { state, dropped } = parseMobileSearch(`${withFilters([PIXEL])}&sv=4.2.1&time=24h&env=UNSET&account=1&refresh=1791403390990&section2=x&host=y`, APPS)
  assert.deepEqual(state, { ...DEFAULTS, tab: 'errors', filters: [PIXEL], sv: '4.2.1', time: '24h' })
  assert.equal(dropped, null)
})

test('the leading ? is optional, and an app the page does not have is the first', () => {
  const link = withFilters([PIXEL])
  assert.deepEqual(parseMobileSearch(link.slice(1), APPS), parseMobileSearch(link, APPS))
  assert.equal(parseMobileSearch('?service=gone', APPS).state.service, 'Cubedemo Shop')
  assert.equal(parseMobileSearch('?service=Cubedemo+Rider', APPS).state.service, 'Cubedemo Rider')
  assert.equal(parseMobileSearch('?service=gone', []).state.service, '')
  assert.equal(parseMobileSearch('?service=gone').state.service, 'gone', 'read as written when nobody says which apps there are')
})

test('unknown values read as the default, prototype names among them', () => {
  for (const bad of ['toString', 'constructor', '', 'Table']) {
    const link = `?tab=crashes&crash_location=x&view=${bad}&group=${bad}&by=${bad}&trail=${bad}&time=${bad}`
    assert.deepEqual(parseMobileSearch(link, APPS).state, { ...DEFAULTS, tab: 'crashes', crash_location: 'x' }, bad)
    assert.equal(parseMobileSearch(`?tab=${bad}`, APPS).state.tab, 'overview', bad)
  }
  const named = parseMobileSearch(withFilters([{ field: 'toString', operator: 'constructor', values: ['x'] }]), APPS)
  assert.deepEqual(named.state.filters, [])
  assert.deepEqual(named.dropped.fields, ['toString'])
})

test('what belongs to one tab is read there alone', () => {
  const all = 'section=HTTP+POST+api.stripe.com&endpoint=/v1/tokens&crash_location=CartView&anr_description=main&pick=Pixel+8&group=path&by=os&sample=mob_a_b_1&trail=oldest&q=pay'
  const on = tab => parseMobileSearch(`?tab=${tab}&${all}`, APPS).state
  assert.deepEqual(on('overview'), DEFAULTS)
  assert.deepEqual(on('external'), { ...DEFAULTS, tab: 'external', section: 'HTTP POST api.stripe.com', endpoint: '/v1/tokens', q: 'pay' })
  assert.deepEqual(on('crashes'), { ...DEFAULTS, tab: 'crashes', crash_location: 'CartView', by: 'os', sample: 'mob_a_b_1', trail: 'oldest', q: 'pay' })
  assert.deepEqual(on('anr'), { ...DEFAULTS, tab: 'anr', anr_description: 'main', by: 'os', sample: 'mob_a_b_1', trail: 'oldest', q: 'pay' })
  assert.deepEqual(on('errors'), { ...DEFAULTS, tab: 'errors', group: 'path', q: 'pay' })
  for (const tab of ['devices', 'os', 'release-versions']) assert.deepEqual(on(tab), { ...DEFAULTS, tab, pick: 'Pixel 8', q: 'pay' })
  // Inside nothing, there is nothing for these to be about.
  assert.deepEqual(parseMobileSearch('?tab=crashes&by=os&sample=mob_a_b_1&trail=oldest', APPS).state, { ...DEFAULTS, tab: 'crashes' })
  assert.deepEqual(parseMobileSearch('?tab=external&endpoint=/v1/tokens', APPS).state, { ...DEFAULTS, tab: 'external' })
})

test('production\'s older link to an endpoint opens it under the host that serves it', () => {
  const asked = []
  const sectionFor = (service, path) => {
    asked.push([service, path])
    return path === '/v1/tokens' ? 'HTTP POST api.stripe.com' : null
  }
  const open = q => parseMobileSearch(q, APPS, sectionFor).state
  assert.deepEqual(open('?service=Cubedemo+Shop&tab=detail&endpoint=/v1/tokens'),
    { ...DEFAULTS, tab: 'external', section: 'HTTP POST api.stripe.com', endpoint: '/v1/tokens' })
  assert.deepEqual(asked, [['Cubedemo Shop', '/v1/tokens']])
  assert.deepEqual(open('?tab=detail&endpoint=/nobody'), { ...DEFAULTS, tab: 'external' })
  assert.deepEqual(open('?tab=detail'), { ...DEFAULTS, tab: 'external' })
  assert.deepEqual(parseMobileSearch('?tab=detail&endpoint=/v1/tokens', APPS).state, { ...DEFAULTS, tab: 'external' })
})

// ---------- Filters ----------

test('another spelling of a field is the field, and a version is the release', () => {
  const { state, dropped } = parseMobileSearch(withFilters([
    { field: 'country_code', operator: '!in', values: ['IN', 'US', 'IN'] },
    { field: 'service.version', operator: '=', values: ['4.2.1'] },
  ]), APPS)
  assert.deepEqual(state.filters, [{ field: 'countryCode', operator: '!in', values: ['IN', 'US'] }])
  assert.equal(state.sv, '4.2.1')
  assert.equal(dropped, null)
  // A release the address already names, said twice, is one release.
  assert.equal(parseMobileSearch(`${withFilters([{ field: 'service.version', operator: 'in', values: ['4.2.1'] }])}&sv=4.2.1`, APPS).dropped, null)
})

test('a filter Mobile has no way to apply is named, and the rest still apply', () => {
  const { state, dropped } = parseMobileSearch(`${withFilters([
    PIXEL,
    { field: 'requestDomain', operator: '=', values: ['api.stripe.com'] },
    { field: 'statusCode', operator: 'in', values: [500, 502] },
    { field: 'requestDomain', operator: '!=', values: ['x'] },
  ])}&sv=4.2.1`, APPS)
  assert.deepEqual(state.filters, [PIXEL])
  assert.deepEqual(dropped, {
    unreadable: false,
    fields: ['requestDomain', 'statusCode'],
    known: [],
    // The link's whole filter, for the page that can apply it.
    filters: [
      { field: 'device_model', op: 'eq', value: 'Pixel 8' },
      { field: 'requestDomain', op: 'eq', value: 'api.stripe.com' },
      { field: 'statusCode', op: 'in', value: ['500', '502'] },
      { field: 'requestDomain', op: 'neq', value: 'x' },
      { field: 'service.version', op: 'eq', value: '4.2.1' },
    ],
  })
})

test('a known field with a value or an operator Mobile cannot use is named too', () => {
  const dropped = f => parseMobileSearch(withFilters([f]), APPS).dropped
  for (const f of [
    { field: 'os_version', operator: '=', values: [17] },
    { field: 'os_version', operator: '=~', values: ['17.*'] },
    { field: 'os_version', operator: 'in', values: [] },
    { field: 'os_version', operator: '=' },
    { field: 'country_code', operator: '=', values: [null] },
  ]) assert.deepEqual(dropped(f).fields, [f.field], JSON.stringify(f))
  assert.deepEqual(dropped({ field: 'os_version', operator: '=', values: [17] }).filters, [{ field: 'os_version', op: 'eq', value: '17' }])
  // The one Release control cannot say these.
  assert.deepEqual(dropped({ field: 'service.version', operator: '!=', values: ['4.2.1'] }).fields, ['service.version'])
  // They are told apart from a field this page has no filter for.
  assert.deepEqual(dropped({ field: 'service.version', operator: '!=', values: ['4.2.1'] }).known,
    [{ spelled: 'service.version', field: 'service.version', operator: '!=', values: ['4.2.1'] }])
  assert.deepEqual(dropped({ field: 'country_code', operator: '=~', values: ['I.*'] }).known.map(k => [k.spelled, k.field]), [['country_code', 'countryCode']])
  assert.deepEqual(dropped({ field: 'requestDomain', operator: '=', values: ['x'] }).known, [])
  assert.deepEqual(dropped({ field: 'service.version', operator: 'in', values: ['4.2.1', '4.2.0'] }).fields, ['service.version'])
  const two = parseMobileSearch(`${withFilters([{ field: 'service.version', operator: '=', values: ['4.2.0'] }])}&sv=4.2.1`, APPS)
  assert.equal(two.state.sv, '4.2.1')
  assert.deepEqual(two.dropped.fields, ['service.version'])
})

test('filters that are not a list of filters are said to be unreadable', () => {
  for (const raw of ['[{', '{}', '"x"', '7', 'null', '[null]', '["os_name"]', '[{"operator":"="}]', '[{"field":7}]']) {
    const { state, dropped } = parseMobileSearch(`?tab=errors&filters=${encodeURIComponent(raw)}`, APPS)
    assert.deepEqual(state, { ...DEFAULTS, tab: 'errors' }, raw)
    assert.deepEqual(dropped, { unreadable: true, fields: [], known: [], filters: [] }, raw)
  }
  for (const raw of ['', ' ', '[]']) assert.equal(parseMobileSearch(`?filters=${encodeURIComponent(raw)}`, APPS).dropped, null, raw)
})

test('the corrected address drops nothing when it is read again', () => {
  for (const link of [
    withFilters([PIXEL, { field: 'requestDomain', operator: '=', values: ['x'] }]),
    '?tab=errors&filters=%5B%7B',
    withFilters([{ field: 'country_code', operator: 'in', values: ['IN'] }, { field: 'service.version', operator: '=', values: ['4.2.1'] }]),
  ]) {
    const url = mobileSearch(parseMobileSearch(link, APPS).state)
    const again = parseMobileSearch(url, APPS)
    assert.equal(again.dropped, null, link)
    assert.equal(mobileSearch(again.state), url)
  }
})

test('Mobile Traces is asked in its own words', () => {
  assert.deepEqual(MOBILE_FILTER_OPERATORS.map(operator => mobileTracesFilters({ filters: [{ field: 'os_name', operator, values: ['iOS', 'Android'] }] })[0]), [
    { field: 'os_name', op: 'eq', value: 'iOS' },
    { field: 'os_name', op: 'neq', value: 'iOS' },
    { field: 'os_name', op: 'in', value: ['iOS', 'Android'] },
    { field: 'os_name', op: 'not_in', value: ['iOS', 'Android'] },
  ])
  assert.deepEqual(mobileTracesFilters({ sv: '4.2.1' }), [{ field: 'service.version', op: 'eq', value: '4.2.1' }])
  assert.deepEqual(mobileTracesFilters(), [])
})

// ---------- Out ----------

test('every key round-trips, and each tab prints one spelling', () => {
  const filters = MOBILE_FILTER_FIELDS.map((field, i) => ({ field, operator: MOBILE_FILTER_OPERATORS[i % 4], values: i % 4 < 2 ? ['a "b" & c'] : ['x', 'y/z'] }))
  const states = []
  for (const tab of MOBILE_TABS) for (const view of MOBILE_VIEWS) states.push({ ...DEFAULTS, tab, view, sv: '4.2.1', filters, q: tab === 'overview' ? '' : "it's 100%" })
  states.push({ ...DEFAULTS, tab: 'external', section: 'HTTP POST api.stripe.com', endpoint: '/v1/tokens/:id' })
  for (const by of MOBILE_BREAKDOWNS) for (const trail of MOBILE_TRAILS) {
    states.push({ ...DEFAULTS, tab: 'crashes', crash_location: 'CheckoutViewModel.kt:142 in pay()', by, trail, sample: 'mob_4f_1a2b_3' })
    states.push({ ...DEFAULTS, tab: 'anr', anr_description: 'Input dispatching timed out', by, trail, sample: 'mob_4f_1a2b_3' })
  }
  for (const group of MOBILE_ERROR_GROUPS) states.push({ ...DEFAULTS, tab: 'errors', group })
  for (const tab of ['devices', 'os', 'release-versions']) states.push({ ...DEFAULTS, tab, pick: 'Galaxy S24 Ultra (5G)' })
  for (const s of states) {
    const url = mobileSearch(s)
    const back = parseMobileSearch(url, APPS)
    assert.deepEqual(back, { state: s, dropped: null }, url)
    assert.equal(mobileSearch(back.state), url)
    assert.ok(sameSearch(url, new URL(url, 'http://x/mobile').search), 'whatever the address bar re-escapes')
  }
})

test('keys are written in one order, with the defaults left out', () => {
  assert.equal(mobileSearch(DEFAULTS), '?service=Cubedemo+Shop&tab=overview')
  assert.equal(mobileSearch({ ...DEFAULTS, time: '24h' }), '?service=Cubedemo+Shop&tab=overview', 'the range is App\'s')
  const crash = { q: 'x', trail: 'oldest', sample: 'mob_1_2_3', by: 'os', view: 'graph', crash_location: 'A.kt:1', sv: '4.2.1', tab: 'crashes', service: 'Cubedemo Shop' }
  assert.equal(mobileSearch(crash), '?service=Cubedemo+Shop&tab=crashes&sv=4.2.1&crash_location=A.kt:1&view=graph&by=os&sample=mob_1_2_3&trail=oldest&q=x')
})

test('a link from another page names only what it knows', () => {
  assert.equal(mobileUrl({ tab: 'crashes', crash_location: 'CartView.swift:88' }), '/mobile?tab=crashes&crash_location=CartView.swift:88')
  assert.equal(parseMobileSearch('?tab=crashes&crash_location=CartView.swift:88', APPS).state.service, 'Cubedemo Shop')
  assert.equal(mobileUrl({}), '/mobile?tab=overview')
  assert.equal(mobileUrl(), '/mobile?tab=overview')
  assert.equal(mobileUrl({ tab: 'toString' }), '/mobile?tab=overview')
})

test('changing tab keeps the app, the release, the filters and the view, and nothing else', () => {
  const s = { ...DEFAULTS, tab: 'crashes', sv: '4.2.1', filters: [PIXEL], view: 'graph', crash_location: 'A.kt:1', sample: 'mob_1_2_3', q: 'x' }
  assert.deepEqual(parseMobileSearch(mobileSearch(mobileOnTab(s, 'devices')), APPS).state,
    { ...DEFAULTS, tab: 'devices', sv: '4.2.1', filters: [PIXEL], view: 'graph' })
})
