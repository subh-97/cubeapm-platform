// The SLO page's URL: a production link opens the same view, a link of ours
// opens the whole view with its drawer, and the spelling settles.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SLO_STATES } from './sloState.js'
import { parseSloSearch, sloSearch, sloUrl, sloForService, SLO_TABS, SLO_PERIODS } from './sloUrl.js'

const DEFAULTS = { tab: 'latency', service: '', last: 7, per: 'days', state: '', endpoint: '', drawer: '', missing: '' }
const endpointsOf = id => (id === 'payment-service' ? [{ endpoint: 'POST /v1/payments' }] : [])

test('a bare address is every service, latency, the last 7 days', () => {
  assert.deepEqual(parseSloSearch(''), DEFAULTS)
  assert.equal(sloSearch(), '')
  assert.equal(sloUrl(DEFAULTS), '/slo')
})

test('production\'s links open: ALL is no service, and its other keys are read past', () => {
  assert.deepEqual(parseSloSearch('?env=UNSET&service=ALL&tab=latency&account=1&time=1h&refresh=1791403390990'), DEFAULTS)
  assert.deepEqual(parseSloSearch('?env=UNSET&service=order-service&tab=error&time=24h'), { ...DEFAULTS, tab: 'error', service: 'order-service' })
  assert.deepEqual(parseSloSearch('tab=downtime'), { ...DEFAULTS, tab: 'downtime' }, 'the leading ? is optional')
  assert.equal(sloSearch({ service: 'ALL' }), '')
})

test('the drawer of one endpoint is in the address, readable', () => {
  const url = sloUrl({ tab: 'error', service: 'payment-service', endpoint: 'POST /v1/payments' })
  assert.equal(url, '/slo?tab=error&service=payment-service&endpoint=POST+/v1/payments')
  const back = parseSloSearch(url.split('?')[1], endpointsOf)
  assert.deepEqual(back, { ...DEFAULTS, tab: 'error', service: 'payment-service', endpoint: 'POST /v1/payments' })
  assert.deepEqual(parseSloSearch('?tab=error&service=payment-service&endpoint=POST%20%2Fv1%2Fpayments', endpointsOf), back)
})

test('an endpoint nobody has is left out and named, so the page can say so', () => {
  const s = parseSloSearch('?service=payment-service&endpoint=GET+/nope', endpointsOf)
  assert.equal(s.endpoint, '')
  assert.equal(s.missing, 'GET /nope')
  assert.equal(sloSearch(s), '?service=payment-service', 'and saying it does not put it back')
  assert.equal(parseSloSearch(sloSearch(s), endpointsOf).missing, '', 'said once')
  // No service for it to belong to.
  assert.deepEqual(parseSloSearch('?endpoint=POST+/v1/payments', endpointsOf), { ...DEFAULTS, missing: 'POST /v1/payments' })
  assert.equal(sloSearch({ endpoint: 'POST /v1/payments' }), '')
  // A service this app does not know keeps its name.
  assert.equal(parseSloSearch('?service=gone-service', endpointsOf).service, 'gone-service')
})

test('the endpoint\'s drawer wins over the targets drawer', () => {
  const both = '?service=payment-service&endpoint=POST+/v1/payments&drawer=targets'
  assert.equal(parseSloSearch(both, endpointsOf).drawer, '')
  assert.equal(sloSearch({ service: 'payment-service', endpoint: 'POST /v1/payments', drawer: 'targets' }), '?service=payment-service&endpoint=POST+/v1/payments')
  assert.equal(parseSloSearch('?drawer=targets').drawer, 'targets')
  assert.equal(parseSloSearch('?service=payment-service&endpoint=GET+/nope&drawer=targets', endpointsOf).drawer, 'targets', 'an endpoint that is not there wins nothing')
})

test('last is a whole number from 1 to 40; anything else is the default', () => {
  for (const [given, read] of [['1', 1], ['40', 40], ['12', 12], ['0', 1], ['-3', 1], ['99', 40], ['3.9', 3], ['', 7], ['many', 7], ['Infinity', 7], ['7days', 7]]) {
    assert.equal(parseSloSearch(`?last=${given}`).last, read, given)
  }
  assert.equal(sloSearch({ last: 99 }), '?last=40')
  assert.equal(sloSearch({ last: '7' }), '', 'the default, however it is typed')
})

test('unknown values read as the default, prototype names among them', () => {
  for (const bad of ['constructor', 'toString', '', 'Latency']) {
    assert.deepEqual(parseSloSearch(`?tab=${bad}&per=${bad}&state=${bad}&drawer=${bad}`), DEFAULTS, bad)
    assert.equal(sloSearch({ tab: bad, per: bad, state: bad, drawer: bad }), '', bad)
  }
})

test('every state prints one address, in one order, that parses back to it', () => {
  for (const tab of SLO_TABS) for (const per of SLO_PERIODS) for (const state of ['', ...SLO_STATES.map(s => s.id)]) {
    for (const rest of [{}, { drawer: 'targets' }, { endpoint: 'POST /v1/payments' }]) {
      const s = { ...DEFAULTS, tab, per, state, service: 'payment-service', last: 12, ...rest }
      const url = sloSearch(s)
      assert.deepEqual(parseSloSearch(url, endpointsOf), s, url)
      assert.equal(sloSearch(parseSloSearch(url, endpointsOf)), url)
    }
  }
  assert.equal(sloSearch({ drawer: 'targets', state: 'missed', per: 'weeks', last: 4, service: 'a', tab: 'error' }),
    '?tab=error&service=a&last=4&per=weeks&state=missed&drawer=targets')
})

test('another service starts without the last one\'s filter and drawer', () => {
  const s = { ...DEFAULTS, tab: 'error', per: 'weeks', last: 4, service: 'payment-service', state: 'missed', endpoint: 'POST /v1/payments' }
  assert.equal(sloUrl(sloForService(s, 'order-service')), '/slo?tab=error&service=order-service&last=4&per=weeks')
  assert.equal(sloUrl(sloForService(s, '')), '/slo?tab=error&last=4&per=weeks')
})
