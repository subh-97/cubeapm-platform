// The one list of endpoints: which routes each service answers, and what each
// one carries of its service's traffic, latency and errors.
//
// The service page's Detail tab, SLO, the Endpoints column in Profiles and
// Mobile's backend names all read it, so the same request has the same name on
// every page and the link from one to another finds it. The names are not new:
// payment-service's five are the RED table's (services.js redEndpoints), and
// the rest are the routes the Errors page counts failures under (errors.js)
// and the span streams are named after.
//
// An endpoint is described by profiles, not by figures, so any minute and any
// window can be read from it. payment-service's own profiles are the RED
// table's, unscaled, and that table publishes five routes of a service that has
// more: they hold about three fifths of its requests and half of its failures,
// so they do not add up to its cards. Every other service publishes one set of
// figures for the whole of it, and its endpoints split that, a share of its
// requests and a share of its failures, so those do.

import { errorRateProfiles, latencyProfiles, redEndpointsForWindow, serviceProfile } from './services'
import { sampleAt, windowMean, windowQuantile } from './timeWindow'
import { SIGMA, lognormalFromP90 } from '@/utils/latencyBuckets'

const PAYMENT = 'payment-service'

/**
 * The route mix order- and shipment-service have everywhere in the mock layer
 * (eventsStore's, for every service): POST, GET, PATCH and a long-tail batch
 * route. The shares stop short of 1, the way eventsStore draws them.
 */
export const routeMix = route => [
  [`POST ${route}`, 0.46], [`GET ${route}`, 0.28], [`PATCH ${route}`, 0.13], [`POST ${route}/bulk-sync`, 0.013],
]

// The same mix scaled to add up, because in the catalogue these are all the
// endpoints the service has.
const wholeMix = (mix) => {
  const total = mix.reduce((a, [, share]) => a + share, 0)
  return mix.map(([endpoint, share]) => [endpoint, share / total])
}

// [endpoint, share of requests, share of failures (the same, when left out)].
const MIX = {
  'order-service': wholeMix(routeMix('/v1/order')),
  'shipment-service': wholeMix(routeMix('/v1/shipment')),
  // Bulk sends trip Twilio's rate limit far more than single ones do: a
  // sixtieth of the requests, a fifth of the failures (errors.js).
  'notify-service': [['POST /v1/notify', 0.985, 0.8], ['POST /v1/notify/bulk-sync', 0.015, 0.2]],
  'search-service': [['GET /v1/search', 0.62], ['POST /v1/search', 0.38]],
  'analytics-service': [['POST /v1/analytics', 0.65], ['GET /v1/analytics', 0.35]],
  'demo-nodejs-service': [['POST /v1/cart', 0.65], ['GET /v1/cart', 0.35]],
}

// A bulk-sync call is a batch: 5.1 s at p90 whatever its service does, which is
// the figure its spans carry in Traces and Explore (eventsStore.js). No
// incident of its own, so the pool failing does not slow it.
const BULK_P90_MS = 5100
const BULK_SEEDS = {
  'POST /v1/order/bulk-sync': 7000,
  'POST /v1/shipment/bulk-sync': 7001,
  'POST /v1/notify/bulk-sync': 7002,
}
// The mean that goes with that p90, for the spread one minute's latencies have
// in the Slow Requests panel: a log-normal's mean is exp(mu + σ² / 2).
const BULK_AVG_MS = (() => {
  const { mu, sigma } = lognormalFromP90(BULK_P90_MS, SIGMA)
  return Math.exp(mu + (sigma * sigma) / 2)
})()

function paymentEndpoints() {
  const latency = new Map(latencyProfiles('red').map(e => [e.endpoint, e]))
  return errorRateProfiles('red').map(({ endpoint, rpm, err }) => {
    const { p90, avg } = latency.get(endpoint)
    return { service: PAYMENT, endpoint, rpm, err, p90, avg, rpmShare: 1, errScale: 1 }
  })
}

function sharedEndpoints(service, mix) {
  const p = serviceProfile(service)
  return mix.map(([endpoint, share, failures]) => {
    const seed = BULK_SEEDS[endpoint]
    const own = base => ({ baseline: base, peak: 1, noise: 0.06, seed })
    return {
      service, endpoint,
      rpm: p.rpm, err: p.err,
      p90: seed ? own(BULK_P90_MS) : p.p90,
      avg: seed ? own(BULK_AVG_MS) : p.avg,
      rpmShare: share,
      errScale: failures == null ? 1 : failures / share,
    }
  })
}

const built = new Map()

/**
 * A service's endpoints: `[{ service, endpoint, rpm, err, p90, avg, rpmShare,
 * errScale }]`, `[]` for a service the app does not know. `rpm`, `err`, `p90`
 * and `avg` are timeWindow profiles; `rpmShare` is the endpoint's part of `rpm`,
 * and `errScale` what multiplies `err` (its share of the failures over its
 * share of the requests). The first is the one the Detail tab opens on.
 *
 * Built when first asked for, never on import: services.js hands out jitter
 * seeds in the order its tables are first built, so a module that built one as
 * it loaded would move the figures of every table built after it.
 */
export function endpointsOf(serviceId) {
  if (!built.has(serviceId)) {
    const list = serviceId === PAYMENT ? paymentEndpoints()
      : Object.hasOwn(MIX, serviceId ?? '') ? sharedEndpoints(serviceId, MIX[serviceId]) : null
    if (!list) return []
    built.set(serviceId, Object.freeze(list.map(e => Object.freeze(e))))
  }
  return built.get(serviceId)
}

/** One endpoint of a service, or null when the service does not have it. */
export const findEndpoint = (serviceId, endpoint) => endpointsOf(serviceId).find(e => e.endpoint === endpoint) ?? null

/**
 * One minute of an endpoint: how many requests, how many of them failed, and
 * the p90 of that minute in ms. `instant` is timeWindow's `minuteInstant`.
 * Not rounded: an endpoint with twenty requests a minute and a 0.05% error rate
 * fails a hundredth of a request in one, and a month of rounded zeros is zero.
 */
export function endpointAt(entry, instant) {
  const requests = Math.max(0, sampleAt(entry.rpm, instant)) * entry.rpmShare
  const share = Math.min(1, (Math.max(0, sampleAt(entry.err, instant)) * entry.errScale) / 100)
  return { requests, failed: requests * share, p90: sampleAt(entry.p90, instant) }
}

const round = (v, places) => Math.round(v * 10 ** places) / 10 ** places
const round1 = v => round(v, 1)

/**
 * An error share to two decimals, or to four where two would leave nothing: a
 * status read fails 0.003% of the time, and that is not 0 over a list of the
 * ones that did.
 */
export const roundShare = v => round(v, v < 0.005 ? 4 : 2)
/** Whether a share is above zero and still nothing to two decimals. */
export const isTraceShare = v => v > 0 && v < 0.005
/** A share as an axis tick: a scale that small must not repeat one label. */
export const shareTick = v => (v > 0 && v < 0.01 ? String(+v.toFixed(4)) : v.toFixed(2))

// Under 1% a tenth is most of the figure: 0.04% would read 0% over rows of
// failures. Two decimals there, as the host row under it and /slo have.
const errorShare = v => (v < 1 ? roundShare(v) : round1(v))
const compact = v => (v >= 1000 ? `${(v / 1000).toFixed(1)}K` : String(Math.round(v)))

/**
 * An endpoint's figures over a window, `{ endpoint, totalReq, rpm, p90, avg,
 * errPct }`, reduced the way the RED table reduces its rows; null for one the
 * service does not have. payment-service's are the table's own row, so the
 * Detail tab's cards and that table cannot read differently, but for the
 * decimal the table drops under 1%.
 */
export function endpointFiguresForWindow(serviceId, endpoint, win) {
  const entry = findEndpoint(serviceId, endpoint)
  if (!entry) return null
  const errPct = errorShare(windowMean(win, entry.err) * entry.errScale)
  if (serviceId === PAYMENT) {
    const row = redEndpointsForWindow(win).find(r => r.endpoint === endpoint)
    return row ? { ...row, errPct } : null
  }
  const rpm = round1(windowMean(win, entry.rpm) * entry.rpmShare)
  return {
    endpoint,
    totalReq: compact(rpm * win.pastMinutes),
    rpm,
    p90: Math.round(windowQuantile(win, entry.p90, 0.9, entry.rpm)),
    avg: Math.round(windowMean(win, entry.avg)),
    errPct,
  }
}
