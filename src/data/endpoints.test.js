// The endpoint catalogue (docs/slo/DESIGN.md 5.1). Risks: a name no other page
// uses, so a link lands on nothing; shares that do not add up to the service;
// figures for payment-service that part from the RED table's; and a catalogue
// that hands out jitter seeds and moves the tables built after it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endpointsOf, findEndpoint, endpointAt, endpointFiguresForWindow, isTraceShare, roundShare, routeMix, shareTick } from './endpoints'
import { errorSeriesForWindow } from './errors'
import { niceAxis } from '@/components/charts/chartDefaults'
import { redEndpoints, redEndpointsForWindow, services, servicesForWindow, serviceProfile } from './services'
import { BASE_TIME, REFERENCE_WINDOW, minuteInstant, resolveWindow, sampleAt, windowMean } from './timeWindow'

const NOW_MIN = Math.floor(BASE_TIME.getTime() / 60000) * 60
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} against ${b}`)

test('every service has endpoints, and only the services the app knows do', () => {
  for (const s of services) assert.ok(endpointsOf(s.id).length >= 2, s.id)
  for (const id of ['billing-legacy', '', undefined, 'constructor']) assert.deepEqual(endpointsOf(id), [], String(id))
  assert.equal(endpointsOf('order-service'), endpointsOf('order-service'), 'one list, built once')
  assert.equal(findEndpoint('order-service', 'POST /v1/payments'), null, 'an endpoint belongs to its own service')
  assert.equal(findEndpoint('order-service', 'POST /v1/order/bulk-sync').service, 'order-service')
})

test('the first is the one the Detail tab opens on', () => {
  const first = Object.fromEntries(services.map(s => [s.id, endpointsOf(s.id)[0].endpoint]))
  assert.equal(first['payment-service'], redEndpoints[0].endpoint)
  assert.equal(first['order-service'], 'POST /v1/order')
  assert.equal(first['search-service'], 'GET /v1/search')
})

test('every service\'s endpoints add up to it but payment-service\'s, whose table lists five routes of more', () => {
  for (const s of services.filter(x => x.id !== 'payment-service')) {
    const list = endpointsOf(s.id)
    near(list.reduce((a, e) => a + e.rpmShare, 0), 1, 1e-9, `${s.id}: shares of the requests`)
    near(list.reduce((a, e) => a + e.rpmShare * e.errScale, 0), 1, 1e-9, `${s.id}: shares of the failures`)
    const at = minuteInstant(NOW_MIN - 30 * 60)
    const p = serviceProfile(s.id)
    const all = list.map(e => endpointAt(e, at))
    near(all.reduce((a, m) => a + m.requests, 0), sampleAt(p.rpm, at), 1e-6, `${s.id}: a minute's requests`)
    near(all.reduce((a, m) => a + m.failed, 0), sampleAt(p.rpm, at) * sampleAt(p.err, at) / 100, 1e-6, `${s.id}: a minute's failures`)
  }
  // The other two fifths of its requests, and half its failures, are routes the
  // RED table does not list, so nothing may take these five for the service.
  const [payment] = servicesForWindow(REFERENCE_WINDOW).filter(s => s.id === 'payment-service')
  const five = endpointsOf('payment-service').map(e => endpointFiguresForWindow('payment-service', e.endpoint, REFERENCE_WINDOW))
  near(five.reduce((a, r) => a + r.rpm, 0) / payment.rpm, 0.61, 0.02, 'about three fifths of the requests')
  near(five.reduce((a, r) => a + r.rpm * r.errPct, 0) / (payment.rpm * payment.errorRatePct), 0.52, 0.06, 'and half of the failures')
})

test('one route mix, which the Errors page\'s catalogue takes from here', () => {
  assert.deepEqual(routeMix('/v1/order').map(([route]) => route), ['POST /v1/order', 'GET /v1/order', 'PATCH /v1/order', 'POST /v1/order/bulk-sync'])
  const share = Object.fromEntries(routeMix('/v1/order'))
  const total = Object.values(share).reduce((a, v) => a + v, 0)
  for (const e of endpointsOf('order-service')) near(e.rpmShare, share[e.endpoint] / total, 1e-9, e.endpoint)
})

test('the names are the ones the Errors page counts failures under', () => {
  for (const row of errorSeriesForWindow(REFERENCE_WINDOW, 'server')) {
    if (!services.some(s => s.id === row.service)) continue
    assert.ok(findEndpoint(row.service, row.endpoint), `${row.service} ${row.endpoint}`)
  }
})

test('payment-service\'s figures are the RED table\'s, row for row', () => {
  for (const win of [REFERENCE_WINDOW, resolveWindow({ kind: 'preset', value: '7d' })]) {
    for (const row of redEndpointsForWindow(win)) {
      const { errPct, ...figures } = endpointFiguresForWindow('payment-service', row.endpoint, win)
      const { errPct: said, ...rest } = row
      assert.deepEqual(figures, rest)
      // The table has one decimal; under 1% the Detail tab has two.
      near(errPct, said, said < 1 ? 0.0501 : 0, `${row.endpoint}: Error %`)
    }
  }
  assert.equal(endpointFiguresForWindow('payment-service', 'POST /v1/payments', REFERENCE_WINDOW).errPct, 5.8, 'the published figure')
})

test('an Error % under 1 keeps two decimals, as the SLO page and the host rows do, and one above', () => {
  const day = resolveWindow({ kind: 'preset', value: '24h' })
  for (const win of [REFERENCE_WINDOW, day]) {
    for (const s of services) {
      for (const e of endpointsOf(s.id)) {
        const { errPct } = endpointFiguresForWindow(s.id, e.endpoint, win)
        const exact = Math.min(100, windowMean(win, e.err) * e.errScale)
        near(errPct, exact, exact < 1 ? 0.0051 : 0.051, `${s.id} ${e.endpoint}`)
      }
    }
  }
  // Two of them told apart where one decimal had them both at 0.2 or 0.
  const status = endpointFiguresForWindow('payment-service', 'GET /v1/payments/:id/status', day).errPct
  assert.ok(status > 0 && status < 0.05, `0.02 and not 0: ${status}`)
  // And a day without the incident is 0.003%, not none.
  const quiet = resolveWindow({ kind: 'absolute', from: (NOW_MIN - 3 * 86400) * 1000, to: (NOW_MIN - 2 * 86400) * 1000 })
  const trace = endpointFiguresForWindow('payment-service', 'GET /v1/payments/:id/status', quiet).errPct
  assert.ok(trace > 0.002 && trace < 0.005 && isTraceShare(trace), String(trace))
  assert.deepEqual([0, 0.0031, 0.00494, 0.005, 0.014, 5.8].map(isTraceShare), [false, true, true, false, false, false])
  assert.deepEqual([0, 0.00312, 0.0049, 0.005, 0.014, 0.3].map(roundShare), [0, 0.0031, 0.0049, 0.01, 0.01, 0.3])
  // On a chart's scale each tick has a label of its own, and larger ones are as they were.
  for (const top of [0.0031, 0.0052, 0.008]) {
    const labels = niceAxis(top).ticks.map(shareTick)
    assert.equal(new Set(labels).size, labels.length, labels.join(', '))
  }
  assert.deepEqual([0, 0.01, 0.3, 18].map(shareTick), ['0.00', '0.01', '0.30', '18.00'])
})

test('the others read as their service does, split by request', () => {
  const [order] = servicesForWindow(REFERENCE_WINDOW).filter(s => s.id === 'order-service')
  const rows = endpointsOf('order-service').map(e => endpointFiguresForWindow('order-service', e.endpoint, REFERENCE_WINDOW))
  near(rows.reduce((a, r) => a + r.rpm, 0), order.rpm, 0.3, 'requests per minute')
  for (const r of rows.filter(x => !x.endpoint.endsWith('/bulk-sync'))) {
    assert.equal(r.p90, order.latencyP90, r.endpoint)
    assert.equal(r.errPct, 0.6, r.endpoint)
    assert.match(r.totalReq, /^\d+(\.\d)?K?$/)
  }
  const bulk = rows.at(-1)
  near(bulk.p90, 5200, 120, 'a batch call\'s own p90')
  assert.ok(bulk.avg > 2800 && bulk.avg < bulk.p90, `and an average that goes with it: ${bulk.avg}`)
  assert.equal(endpointFiguresForWindow('order-service', 'POST /v1/payments', REFERENCE_WINDOW), null)
  assert.equal(endpointFiguresForWindow('billing-legacy', 'GET /', REFERENCE_WINDOW), null)
})

test('bulk sends carry a fifth of notify-service\'s failures on a sliver of its requests', () => {
  const [one, bulk] = endpointsOf('notify-service').map(e => endpointFiguresForWindow('notify-service', e.endpoint, resolveWindow({ kind: 'preset', value: '24h' })))
  assert.ok(bulk.errPct > 10 * one.errPct || one.errPct === 0, `${bulk.errPct}% against ${one.errPct}%`)
  assert.ok(bulk.rpm < one.rpm / 50)
})

test('building it does not move the RED table, whichever is built first', () => {
  // The seeds are handed out once per session, so the order cannot be replayed
  // here. What can be pinned is that the profiles are the table's own and
  // nothing is calibrated a second time.
  const before = JSON.stringify(redEndpointsForWindow(REFERENCE_WINDOW))
  for (const s of services) endpointsOf(s.id)
  assert.equal(JSON.stringify(redEndpointsForWindow(REFERENCE_WINDOW)), before)
  assert.deepEqual(redEndpointsForWindow(REFERENCE_WINDOW).map(r => [r.rpm, r.p90, r.errPct]), redEndpoints.map(r => [r.rpm, r.p90, r.errPct]))
})
