// The calls each endpoint makes. Risks: a call another page never shows the
// service making, or a database it is not on; a name the RED catalogue does not
// have; PostgreSQL hits that part from the DB tab's; a target that changes
// colour between endpoints; and a request whose calls take longer than it did.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { APP_LAYER, callMsAt, callsOf, hostOf, layerMsAt, layersOf, poolWaitMsAt } from './serviceCalls'
import { endpointsOf, endpointFiguresForWindow } from './endpoints'
import { errorGroupsForWindow, errorSamplesFor } from './errors'
import { labelValues } from './explore/metricsStore'
import { HOST_NAMES } from './observability'
import { pgServiceDbCallsForWindow } from './postgres'
import {
  dbEndpointCallers, dbEndpoints, externalEndpointCallers, externalEndpoints, latencyDrilldownForWindow, redEndpoints,
  serviceEdges, services,
} from './services'
import { REFERENCE_WINDOW, resolveWindow, valueAtWeight } from './timeWindow'
import { buildTrace } from './traceDetail'

const OTHERS = services.map(s => s.id).filter(id => id !== 'payment-service')
const PAYMENT = endpointsOf('payment-service')
const STRIPE = 'POST api.stripe.com/v1/charges'
const ENDPOINTS = [...OTHERS.flatMap(endpointsOf), ...PAYMENT]

test('every endpoint of every service has calls, and each is a layer of the drilldown', () => {
  for (const e of ENDPOINTS) {
    const calls = callsOf(e.service, e.endpoint)
    assert.ok(calls.length > 0, `${e.service} ${e.endpoint}`)
    assert.equal(callsOf(e.service, e.endpoint), calls, 'one list, built once')
    assert.equal(new Set(calls.map(c => c.name)).size, calls.length, 'a row each')
    for (const c of calls) {
      assert.ok(c.hits > 0 && callMsAt(c, 0) > 0, c.name)
      assert.ok(layersOf(e.service).includes(c.layer), `${c.name}: ${c.layer} is one of the service's layers`)
      if (c.callee) assert.ok(endpointsOf(c.callee.service).some(x => x.endpoint === c.callee.endpoint), `${c.callee.service} answers ${c.callee.endpoint}`)
    }
  }
  assert.deepEqual(callsOf('payment-service', 'GET /v1/order'), [], 'an endpoint of its own only')
  assert.deepEqual(callsOf('billing-legacy', 'GET /'), [])
  for (const id of ['payment-service', 'constructor', undefined]) assert.equal(hostOf(id), null, String(id))
})

test('payment-service\'s calls are its DB and External tabs\', each as often as its caller row says', () => {
  const tabs = [[dbEndpoints, dbEndpointCallers], [externalEndpoints, externalEndpointCallers]]
  const said = []
  for (const [rows, callersOf] of tabs) {
    for (const row of rows) for (const c of callersOf[row.endpoint] ?? []) said.push([`${c.endpoint} calls ${row.endpoint}`, c.rpm, c.avg])
  }
  const own = Object.fromEntries(redEndpoints.map(r => [r.endpoint, r.rpm]))
  const listed = said.filter(([name]) => own[name.split(' calls ')[0]])
  assert.ok(listed.length > 40)
  // Stripe is on neither tab; the next test holds it.
  const here = new Map(PAYMENT.flatMap(e => callsOf(e.service, e.endpoint).filter(c => c.name !== STRIPE).map(c => [`${e.endpoint} calls ${c.name}`, c])))
  assert.deepEqual([...here.keys()].sort(), listed.map(([name]) => name).sort())
  for (const [name, rpm, avg] of listed) {
    const c = here.get(name)
    const mine = c.hits * own[name.split(' calls ')[0]]
    assert.ok(Math.abs(mine - rpm) <= 0.6, `${name}: ${mine} a minute here, ${rpm} there`)
    assert.ok(c.avg && c.part > 0 && avg > 0, name)
  }
})

test('the endpoints that charge a card at Stripe are the ones the Errors page has Stripe failing', () => {
  const week = resolveWindow({ kind: 'preset', value: '7d' })
  const failed = errorGroupsForWindow(week, { side: 'client', service: 'payment-service' }).filter(g => g.spanName === STRIPE)
  assert.deepEqual(new Set(failed.map(g => g.exceptionShort)), new Set(['TimeoutException', 'CardDeclinedException']))
  const charges = new Map(PAYMENT.flatMap(e => callsOf(e.service, e.endpoint).filter(c => c.name === STRIPE).map(c => [e.endpoint, c])))
  assert.deepEqual([...charges.keys()].sort(), [...new Set(failed.map(g => g.endpoint))].sort())
  // As many charges a minute at each as the page has cards declined there.
  const rpm = Object.fromEntries(redEndpoints.map(r => [r.endpoint, r.rpm]))
  const share = of => { const all = [...charges.keys()].map(of); return all[0] / (all[0] + all[1]) }
  const declined = ep => failed.find(g => g.endpoint === ep && g.exceptionShort === 'CardDeclinedException').count
  const [here, there] = [share(ep => charges.get(ep).hits * rpm[ep]), share(declined)]
  assert.ok(Math.abs(here - there) < 0.05, `${here.toFixed(2)} of the charges here, ${there.toFixed(2)} of the declines there`)
  // It answers as fast in the incident as before it: the pool is not Stripe's.
  for (const c of charges.values()) assert.equal(callMsAt(c, 1), callMsAt(c, 0))
})

test('payment-service\'s calls run in a request\'s order, every one of them placed', () => {
  // A row of either tab this file does not know would sort to the end.
  for (const e of PAYMENT) {
    const names = callsOf(e.service, e.endpoint).map(c => c.name)
    const at = name => names.findIndex(n => n.startsWith(name))
    if (at('INCR redis.ratelimit') >= 0) assert.ok(at('INCR redis.ratelimit') < 4, `${e.endpoint}: the rate limit is checked first`)
    assert.ok(at('SETEX redis.session') < 0 || at('SETEX redis.session') > at('SELECT payments'), `${e.endpoint}: the session is written back last`)
    assert.match(names[0], /^(GET redis\.session|INCR redis\.ratelimit)/, e.endpoint)
    if (at(STRIPE) >= 0) assert.ok(at(STRIPE) > at('SELECT payments') && at(STRIPE) < at('POST api.twilio.com'), `${e.endpoint}: the charge, then what is told about it`)
  }
})

test('Overview\'s layers are among the endpoints\', by the same names', () => {
  const own = layersOf('payment-service')
  for (const l of latencyDrilldownForWindow(REFERENCE_WINDOW)) assert.ok(own.includes(l.label), l.label)
})

// What another page shows each service calling, by the far side's name.
//
//   - Home's service map: one of our services, or a third party by its host.
//   - The Errors page: every call in the traces of its failures.
//   - The DB tab's PostgreSQL rows.
//   - The targets of Explore's client metrics.
function shownElsewhere(id) {
  const shown = new Set()
  for (const [from, to] of serviceEdges) if (from === id) shown.add(to)
  for (const target of labelValues('group_name', [`cube_apm_calls_total{service="${id}",span_kind="client"}`])) shown.add(target)
  const week = resolveWindow({ kind: 'preset', value: '7d' })
  for (const g of errorGroupsForWindow(week, { side: 'server', service: id })) {
    for (const s of errorSamplesFor(g, week, 2)) {
      for (const span of buildTrace(s.traceId).spans.filter(x => x.service === id)) shown.add(span.name)
    }
  }
  if (pgServiceDbCallsForWindow(REFERENCE_WINDOW, id).length) shown.add('postgresql')
  return shown
}

test('no call is one the rest of the app does not show that service making', () => {
  for (const id of OTHERS) {
    const shown = shownElsewhere(id)
    for (const e of endpointsOf(id)) {
      for (const c of callsOf(id, e.endpoint)) {
        const names = c.callee ? [c.callee.service]
          : c.db?.system === 'postgresql' ? ['postgresql']
            : c.db ? [`${c.db.system}.cubedemo`, `${c.name.split(' ')[0]} cubedemo.${c.name.split('.')[1]}`, `SELECT cubedemo.${c.name.split('.')[1]}`]
              : [c.url.split('/')[2], c.name]
        assert.ok(names.some(n => shown.has(n)), `${id}: ${c.name}, against ${[...shown].join(', ')}`)
      }
    }
  }
})

test('a service on the map\'s MongoDB is never given MySQL', () => {
  for (const id of OTHERS) {
    const on = serviceEdges.filter(([from]) => from === id).map(([, to]) => to)
    if (!on.includes('mongodb.cubedemo')) continue
    for (const e of endpointsOf(id)) for (const c of callsOf(id, e.endpoint)) assert.notEqual(c.db?.system, 'mysql', `${id} ${c.name}`)
  }
})

test('PostgreSQL statements are called as often as the DB tab says', () => {
  for (const id of ['order-service', 'shipment-service']) {
    const tab = new Map()
    for (const r of pgServiceDbCallsForWindow(REFERENCE_WINDOW, id)) tab.set(r.endpoint, (tab.get(r.endpoint) ?? 0) + r.rpm)
    const here = new Map()
    for (const e of endpointsOf(id)) {
      const { rpm } = endpointFiguresForWindow(id, e.endpoint, REFERENCE_WINDOW)
      for (const c of callsOf(id, e.endpoint)) if (c.db?.system === 'postgresql') here.set(c.name, (here.get(c.name) ?? 0) + c.hits * rpm)
    }
    for (const [name, rpm] of here) {
      const [label, said] = [...tab].find(([k]) => k.toLowerCase().includes(name.toLowerCase())) ?? []
      assert.ok(label, `${id}: the DB tab lists ${name}, in ${[...tab.keys()].join(' | ')}`)
      assert.ok(Math.abs(rpm - said) / said < 0.08, `${id} ${name}: ${rpm} a minute here, ${said} there`)
    }
  }
})

test('a request\'s layers add up to its average, with time of its own left, at any point of the incident', () => {
  for (const e of ENDPOINTS) {
    const calls = callsOf(e.service, e.endpoint)
    for (let w = 0; w <= 1.0001; w += 0.1) {
      const avg = valueAtWeight(e.avg, w)
      const layers = layerMsAt(calls, e.avg, w)
      const sum = [...layers.values()].reduce((a, v) => a + v, 0)
      assert.ok(Math.abs(sum - avg) < 1e-6)
      assert.ok(layers.get(APP_LAYER) > avg * 0.025, `${e.service} ${e.endpoint} at ${w.toFixed(1)}: ${layers.get(APP_LAYER).toFixed(1)} of ${avg.toFixed(1)} ms is its own`)
    }
  }
})

test('payment-service slows down waiting for a Redis connection, and its own work does not', () => {
  for (const e of PAYMENT) {
    const calls = callsOf(e.service, e.endpoint)
    assert.equal(poolWaitMsAt(calls, e.avg, 0), 0, `${e.endpoint}: no wait before it`)
    const [quiet, failing] = [0, 1].map(w => layerMsAt(calls, e.avg, w))
    const [redis] = layersOf(e.service)
    assert.match(redis, /redis/)
    const rise = valueAtWeight(e.avg, 1) - valueAtWeight(e.avg, 0)
    const part = layer => (failing.get(layer) - quiet.get(layer)) / rise
    // An update and a status read are mostly MySQL, and the DB tab has those
    // statements slow in the incident too, so there Redis is a good third of it.
    const mostlyMysql = /^PATCH |\/status$/.test(e.endpoint)
    assert.ok(part(redis) > (mostlyMysql ? 0.35 : 0.65), `${e.endpoint}: Redis is ${part(redis).toFixed(2)} of the rise`)
    for (const [layer, ms] of failing) if (layer !== redis) assert.ok(failing.get(redis) / quiet.get(redis) > 3 * (ms / quiet.get(layer)), `${e.endpoint}: nothing grows as Redis does, ${layer}`)
    assert.ok(Math.abs(failing.get(APP_LAYER) - quiet.get(APP_LAYER)) < 1e-6, `${e.endpoint}: its own work`)
  }
  const quiet = ENDPOINTS.filter(e => e.service !== 'payment-service')
  for (const e of quiet) assert.equal(poolWaitMsAt(callsOf(e.service, e.endpoint), e.avg, 1), 0, `${e.service} takes nothing from that pool`)
})

test('order- and shipment-service slow down because payment-service does', () => {
  for (const [id, endpoint] of [['order-service', 'POST /v1/order'], ['shipment-service', 'POST /v1/shipment']]) {
    const e = endpointsOf(id).find(x => x.endpoint === endpoint)
    const calls = callsOf(id, endpoint)
    const at = w => layerMsAt(calls, e.avg, w)
    const [quiet, failing] = [at(0), at(1)]
    const [paymentLayer] = layersOf(id)
    assert.match(paymentLayer, /payment\.cubedemo\.com/)
    const rise = valueAtWeight(e.avg, 1) - valueAtWeight(e.avg, 0)
    assert.ok((failing.get(paymentLayer) - quiet.get(paymentLayer)) / rise > 0.85, `${id}: the wait on payment-service is the rise`)
  }
})

test('every service has a host Infrastructure lists', () => {
  for (const id of OTHERS) assert.ok(HOST_NAMES.includes(hostOf(id)), `${id} on ${hostOf(id)}`)
})
