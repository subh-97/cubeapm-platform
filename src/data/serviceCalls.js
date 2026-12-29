// What one request of an endpoint calls: which database statement, which other
// service, which third party, how many times and for how long.
//
// The Detail tab reads it three times over: the Latency Drilldown's layers are
// these calls by what they call, Hits per request is their list, and the trace
// of a slow request is them one after another (requestLatency.js). One table,
// so the three cannot name different things.
//
// payment-service's calls are not written here, but for one. Its DB and External
// tabs list them with the endpoints that make each, so they are read from there
// (paymentCalls), hits, time, incident and all. Stripe is on neither tab, and
// the Errors page has the charges it timed out on and the cards it declined, so
// the two endpoints that charge a card call it here.
//
// No call here is new to the demo. Each is one that another page already shows
// this service making: an edge of Home's service map (services.js
// serviceEdges), the call its failures come out of or the read before it
// (errors.js), a statement its DB tab lists (postgres.js), or a target in
// Explore's client metrics. A page that leaves one out does not contradict it.
// Where two name different databases, the service map decides: notify-service
// is on MongoDB.

import {
  dbEndpointCallers, dbEndpoints, externalEndpointCallers, externalEndpoints, latencyProfiles, redEndpoints, serviceProfile,
} from './services'
import { valueAtWeight } from './timeWindow'

/** The layer a request's own work is: what is left once its calls are out. */
export const APP_LAYER = 'App / internal'

const MYSQL = { system: 'mysql', name: 'cubedemo', peer: 'cubedemo.abcdefgh.us-west-2.rds.amazonaws.com', port: '3306', user: 'cubedemo' }
const MONGODB = { system: 'mongodb', name: 'cubedemo', peer: 'cubedemo.abcdefgh.docdb.amazonaws.com', port: '27017' }
const POSTGRES = { system: 'postgresql', name: 'commerce', peer: 'aurora-pg-insights', port: '5432' }
const PAYMENTS_DB = { system: 'mysql', name: 'payments', peer: 'payments-primary.us-east-1.rds.amazonaws.com', port: '3306', user: 'payments' }
const REDIS = { system: 'redis', name: '0', peer: 'payments-cache.us-east-1.cache.amazonaws.com', port: '6379' }

const db = (layer, how) => ({ layer: `DB ${layer}`, db: how })
const http = (path, callee) => ({ layer: `HTTP External (${path})`, url: `https://${path}`, ...(callee ? { callee: { service: callee[0], endpoint: callee[1] } } : null) })

// The other ends, named as Overview's drilldown names payment-service's: a
// database by the host it is reached at, an HTTP call by its route.
const mysql = db(`mysql (${MYSQL.peer})`, MYSQL)
const mongodb = db(`mongodb (${MONGODB.peer})`, MONGODB)
const orderPg = db(`postgresql (${POSTGRES.peer})`, { ...POSTGRES, user: 'order_svc' })
const shipmentPg = db(`postgresql (${POSTGRES.peer})`, { ...POSTGRES, user: 'shipment_svc' })
const payment = http('payment.cubedemo.com/v1/payments', ['payment-service', 'POST /v1/payments'])
const notify = http('notify.cubedemo.com/v1/notify', ['notify-service', 'POST /v1/notify'])
const analytics = http('analytics.cubedemo.com/v1/analytics', ['analytics-service', 'POST /v1/analytics'])
const maps = http('maps.googleapis.com/v1/')
const twilio = http('api.twilio.com/v1/sendSMS')
const email = http('email.ap-south-1.amazonaws.com/v1/send')
const redis = db('redis', REDIS)
const paymentsDb = db(`mysql (${PAYMENTS_DB.peer})`, PAYMENTS_DB)
const messages = http('api.twilio.com/2010-04-01/Messages.json')
const accounts = http('api.twilio.com/2010-04-01/Accounts')
const geocode = http('maps.googleapis.com/maps/api/geocode')
const stripe = http('api.stripe.com/v1/charges')

const PAYMENT = 'POST payment.cubedemo.com/v1/payments'
const NOTIFY = 'POST notify.cubedemo.com/v1/notify'
const MAPS = 'GET maps.googleapis.com/v1/'
const SMS = 'POST api.twilio.com/v1/sendSMS'

// [call, what it calls, hits per request, ms per hit].
//
// A call into another of our services has no time of its own here: it takes what
// that service takes, incident and all, which is the whole of order- and
// shipment-service's incident. Their hits on it are what makes their published
// average rise by as much as it does: 0.14 of payment-service's 78 to 876 ms is
// order-service's 72 to 186.
//
// PostgreSQL's hits are the DB tab's calls a minute over the endpoint's
// requests a minute (serviceCalls.test.js holds them to it).
//
// Stripe's are how the Errors page splits the cards it declined, 70 to 30:
// every capture charges one, and so do two creates in three, the ones that
// capture at once. Its time is the profile page's.
const CALLS = {
  'payment-service': {
    layers: [redis, messages, accounts, paymentsDb, geocode, email, stripe],
    calls: {
      'POST /v1/payments/:id/capture': [['POST api.stripe.com/v1/charges', stripe, 1, 24]],
      'POST /v1/payments': [['POST api.stripe.com/v1/charges', stripe, 0.68, 24]],
    },
  },
  'order-service': {
    layers: [payment, mysql, orderPg, notify],
    calls: {
      'POST /v1/order': [
        ['SELECT cubedemo.order', mysql, 1, 7], ['INSERT cubedemo.order', mysql, 1, 12], ['INSERT orders', orderPg, 0.26, 3.4],
        [PAYMENT, payment, 0.14], [NOTIFY, notify, 0.4],
      ],
      'GET /v1/order': [
        ['SELECT cubedemo.order', mysql, 1, 24], ['SELECT orders', orderPg, 0.87, 1.8], ['SELECT shipments', orderPg, 0.12, 2.6],
        [PAYMENT, payment, 0.14],
      ],
      'PATCH /v1/order': [
        ['SELECT cubedemo.order', mysql, 1, 7], ['UPDATE cubedemo.order', mysql, 1, 12],
        [PAYMENT, payment, 0.14], [NOTIFY, notify, 0.6],
      ],
      'POST /v1/order/bulk-sync': [
        ['SELECT cubedemo.order', mysql, 8, 190], ['INSERT cubedemo.order', mysql, 8, 120], [PAYMENT, payment, 0.05],
      ],
    },
  },
  'shipment-service': {
    layers: [payment, mysql, shipmentPg, maps, notify],
    calls: {
      'POST /v1/shipment': [
        ['SELECT cubedemo.shipment', mysql, 1, 7], ['SELECT orders', shipmentPg, 0.2, 1.8],
        [MAPS, maps, 1, 13], [PAYMENT, payment, 0.09], [NOTIFY, notify, 0.4],
      ],
      'GET /v1/shipment': [
        ['SELECT cubedemo.shipment', mysql, 1, 20], ['SELECT shipments', shipmentPg, 0.51, 2.6],
        [MAPS, maps, 0.3, 13], [PAYMENT, payment, 0.09],
      ],
      'PATCH /v1/shipment': [
        ['SELECT cubedemo.shipment', mysql, 1, 7], ['UPDATE shipments', shipmentPg, 0.69, 6.2],
        [MAPS, maps, 0.3, 13], [PAYMENT, payment, 0.09], [NOTIFY, notify, 0.6],
      ],
      'POST /v1/shipment/bulk-sync': [
        ['SELECT cubedemo.shipment', mysql, 8, 230], [MAPS, maps, 12, 13], [PAYMENT, payment, 0.05],
      ],
    },
  },
  'notify-service': {
    layers: [mongodb, analytics, twilio],
    calls: {
      'POST /v1/notify': [
        ['insert cubedemo.notify', mongodb, 1, 9], ['POST analytics.cubedemo.com/v1/analytics', analytics, 0.6], [SMS, twilio, 0.4, 24],
      ],
      'POST /v1/notify/bulk-sync': [
        ['find cubedemo.notify', mongodb, 1, 420], ['insert cubedemo.notify', mongodb, 4, 90],
        ['POST analytics.cubedemo.com/v1/analytics', analytics, 1], [SMS, twilio, 20, 24],
      ],
    },
  },
  'search-service': {
    layers: [mongodb],
    calls: {
      'GET /v1/search': [['find cubedemo.search', mongodb, 1, 33]],
      'POST /v1/search': [['find cubedemo.search', mongodb, 1, 26]],
    },
  },
  'analytics-service': {
    layers: [mysql],
    calls: {
      'POST /v1/analytics': [['INSERT cubedemo.analytics', mysql, 1, 8.5]],
      'GET /v1/analytics': [['SELECT cubedemo.analytics', mysql, 1, 7.7]],
    },
  },
  'demo-nodejs-service': {
    layers: [mysql, email],
    calls: {
      'POST /v1/cart': [
        ['SELECT cubedemo.cart', mysql, 1, 2.4], ['INSERT cubedemo.cart', mysql, 1, 3.1], ['GET email.ap-south-1.amazonaws.com/v1/send', email, 0.02, 41],
      ],
      'GET /v1/cart': [['SELECT cubedemo.cart', mysql, 1, 4.6]],
    },
  },
}

// The order a payment request makes its calls in, which the DB and External
// tabs do not say: who is asking, whether it has asked before, the payment and
// its money, then what is written down after. Reads of Redis come first, so the
// wait for its pool does.
const PAYMENT_ORDER = [
  'GET redis.session:*', 'GET redis.token:*', 'INCR redis.ratelimit:*', 'EXPIRE redis.ratelimit:*', 'GET redis.idem:*',
  'SELECT payments.idempotency_keys', 'INSERT payments.idempotency_keys', 'HGET redis.merchant:*',
  'SELECT payments.transactions', 'SELECT payments.payment_methods', 'SELECT payments.refunds', 'SELECT payments.ledger_entries',
  'POST maps.googleapis.com/maps/api/geocode', 'SET redis.lock:payment:*',
  'INSERT payments.transactions', 'POST api.stripe.com/v1/charges', 'UPDATE payments.transactions', 'UPDATE payments.refunds', 'INSERT payments.ledger_entries',
  'POST api.twilio.com/2010-04-01/Messages.json', 'GET api.twilio.com/2010-04-01/Accounts', 'GET email.ap-south-1.amazonaws.com/v1/send',
  'INSERT payments.audit_log', 'INSERT payments.webhooks_outbox', 'UPDATE payments.webhooks_outbox',
  'SETEX redis.session:*', 'SET redis.idem:*', 'DELETE payments.idempotency_keys', 'DEL redis.session:*',
]

/**
 * What one request of a payment-service endpoint calls, off the DB and External
 * tabs: every row the endpoint is listed under as a caller, as often as it calls
 * it over its own requests, and for as long as the row's average says, a caller
 * a little over or under the row as the tab has it. `written` is what neither
 * tab lists.
 */
function paymentCalls(endpoint, written) {
  const own = redEndpoints.find(e => e.endpoint === endpoint)
  if (!own) return []
  const read = (table, rows, callersOf) => {
    const avg = new Map(latencyProfiles(table).map(p => [p.endpoint, p.avg]))
    return rows.flatMap((row) => {
      const caller = callersOf[row.endpoint]?.find(c => c.endpoint === endpoint)
      if (!caller) return []
      const target = row.kind === 'redis' ? redis
        : row.kind === 'mysql' ? paymentsDb
          : CALLS['payment-service'].layers.find(t => t.url === `https://${row.endpoint.split(' ')[1]}`)
      return [{
        name: row.endpoint, hits: Math.round((caller.rpm / own.rpm) * 100) / 100,
        avg: avg.get(row.endpoint), part: caller.avg / row.avg, pooled: row.kind === 'redis', ...target,
      }]
    })
  }
  const place = c => (PAYMENT_ORDER.indexOf(c.name) + 1 || PAYMENT_ORDER.length + 1)
  return [...read('db', dbEndpoints, dbEndpointCallers), ...read('external', externalEndpoints, externalEndpointCallers), ...written]
    .sort((a, b) => place(a) - place(b))
}

const built = new Map()

/**
 * The calls one request of an endpoint makes, in the order it makes them:
 * `[{ name, hits, layer, ms?, avg?, part?, pooled?, callee?, db?, url? }]`.
 * `hits` is per request and can be a fraction (one request in seven calls
 * payment-service). `avg` is on a call read off payment-service's DB or External
 * tab, and only on one. `pooled` is a call that needs a connection from the pool the
 * incident empties. `[]` for an endpoint the service does not have.
 */
export function callsOf(serviceId, endpoint) {
  const key = `${serviceId} ${endpoint}`
  if (!built.has(key)) {
    const written = (CALLS[serviceId]?.calls?.[endpoint] ?? []).map(([name, target, hits, ms]) => ({ name, hits, ms, ...target }))
    built.set(key, serviceId === 'payment-service' ? paymentCalls(endpoint, written) : written)
  }
  return built.get(key)
}

/**
 * The drilldown's layers for a service, in one order whichever endpoint is
 * open, so a layer keeps its place and with it its colour. Its own work is last.
 */
export const layersOf = serviceId => [...(CALLS[serviceId]?.layers ?? []).map(t => t.layer), APP_LAYER]

/** How long one hit takes, in ms, at an incident weight (timeWindow). */
export const callMsAt = (call, w) => (
  call.callee ? valueAtWeight(serviceProfile(call.callee.service).avg, w)
    : call.avg ? valueAtWeight(call.avg, w) * call.part : call.ms
)

// What an average request's calls leave of its time.
const leftAt = (calls, avg, w) => calls.reduce((left, c) => left - c.hits * callMsAt(c, w), valueAtWeight(avg, w))

/**
 * How long an average request waits for a Redis connection at an incident
 * weight, on top of what its calls take once they have one. The DB tab's
 * averages are of the commands, a few ms each, so the wait is on no row there.
 * It is what the endpoint's average gained that its calls do not account for:
 * the pool is what gave out, and a request's own work did not change. 0 before
 * that, and for an endpoint that takes nothing from the pool.
 */
export const poolWaitMsAt = (calls, avg, w) => (
  calls.some(c => c.pooled) ? leftAt(calls, avg, w) - leftAt(calls, avg, 0) : 0
)

/**
 * Where an average request's time goes at an incident weight: ms per layer,
 * adding up to the endpoint's own average there (`avg`, its profile). The wait
 * for a Redis connection is Redis's, and a request's own work is what is left.
 */
export function layerMsAt(calls, avg, w) {
  const out = new Map()
  const add = (layer, ms) => out.set(layer, (out.get(layer) ?? 0) + ms)
  for (const c of calls) add(c.layer, c.hits * callMsAt(c, w))
  const wait = poolWaitMsAt(calls, avg, w)
  if (wait) add(calls.find(c => c.pooled).layer, wait)
  out.set(APP_LAYER, leftAt(calls, avg, w) - wait)
  return out
}

// Where each service runs and what its code is called. The hosts are the ones
// Infrastructure and the Errors page put it on; order-service has no host row
// of its own, and shares shipment-service's, where its pod is.
const RUNS = {
  'order-service': ['ip-10-0-143-40', 'order'],
  'shipment-service': ['ip-10-0-143-40', 'shipment'],
  'notify-service': ['ip-10-0-130-150', 'notify'],
  'search-service': ['ip-10-0-144-12', 'search'],
  'analytics-service': ['ip-10-0-129-151', 'analytics'],
  'demo-nodejs-service': ['minikube', 'cart'],
}

/** The one host a service runs on, or null for payment-service, which has several. */
export const hostOf = serviceId => RUNS[serviceId]?.[0] ?? null

/** The controller method that answers an endpoint, spelled as the Errors page's traces do. */
export function handlerOf(serviceId, endpoint) {
  const name = RUNS[serviceId]?.[1] ?? 'request'
  const [method, route = ''] = endpoint.split(' ')
  const op = { 'bulk-sync': 'bulkSync', capture: 'capture', status: 'status' }[route.split('/').pop()]
    ?? { POST: 'create', GET: 'get', PATCH: 'update' }[method] ?? 'handle'
  if (serviceId === 'payment-service') return { op, span: `PaymentsController.${op}`, namespace: 'com.cubedemo.payment.PaymentsController' }
  return { op, span: `${name}Controller.${op}`, namespace: `com.cubedemo.${name}.${name[0].toUpperCase()}${name.slice(1)}Controller` }
}
