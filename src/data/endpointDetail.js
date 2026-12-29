// Everything the Detail tab draws under its cards for one endpoint, over any
// window: the Latency Drilldown and its p90 view, the trend charts, Hits per
// request, Requests with Errors and Infrastructure Correlation.
//
// The cards read the endpoint's profiles (endpoints.js). So does this: every
// chart here samples the profile its card reduces, so a card and the chart
// under it are one reading. payment-service's service-wide panels are Overview's
// (services.js); here its endpoints are described as any other service's are
// (docs/decisions/service-detail-endpoint.md).

import { findEndpoint, roundShare } from './endpoints'
import { errorGroupsForWindow, errorSamplesFor } from './errors'
import { hostProfile } from './observability'
import { callsOf, hostOf, layerMsAt, layersOf } from './serviceCalls'
import { infraCorrelation, infraCorrelationForWindow, infraSeriesForWindow, versionBandsOf } from './services'
import { sampleAt, valueAtWeight, windowMean, windowQuantile, windowSeries } from './timeWindow'
import { SIGMA, lognormalFromP90, normalCdf } from '@/utils/latencyBuckets'
import { infraColor } from '@/utils/chartPalette'
import { formatLocal } from '@/utils/timeRange'

const PAYMENT = 'payment-service'

// The build the other six run everywhere else the demo names one: the Errors
// page's samples, Traces and Explore. One build, so one band on the trend
// charts, where payment-service has the deploys Overview gives it.
const VERSION = 'v9.10.1'

// Which of infraColor's slots each of payment-service's layers takes, in
// layersOf's order. Twilio is Overview's blue and MySQL a violet, as it is
// there; Redis and the service's own work are a red and a green on Overview,
// which are severities. Stripe is drawn between two blues and the indigo of the
// service's own work, last, and takes the mauve that stands apart from them.
const PAYMENT_SLOTS = [2, 0, 3, 1, 4, 6, 11, 5]

// The service settings' default Apdex threshold, ms.
const APDEX_T_MS = 300

const ERROR_ROWS = 5

const round = (v, places) => Math.round(v * 10 ** places) / 10 ** places

// `fn` read at every bucket, in the shape windowSeries returns: nothing drawn
// past now.
const seriesOf = (win, fn, places = 2) => win.buckets.map(b => ({
  m: b.m, t: b.t, label: b.label, exactTime: b.exactTime, value: b.future ? null : round(fn(b), places),
}))

// The window's mean of `fn`, each bucket counting for as long as it lasts, as
// windowMean takes a profile's.
function meanOf(win, fn) {
  const past = win.pastBuckets
  if (!past.length) return fn({ t: 0, w: 0 })
  const minutes = past.reduce((a, b) => a + b.durMin, 0)
  return past.reduce((a, b) => a + fn(b) * b.durMin, 0) / minutes
}

// Under 10 ms a tenth is told apart: a request of analytics-service is 14 ms.
const legendMs = v => (v < 10 ? round(v, 1) : Math.round(v))

/**
 * One minute's Apdex: the share of its requests that answered within the
 * threshold, and half of those within four times it. Out of the latencies Slow
 * Requests draws for that minute (log-normal, SIGMA), and a failed request
 * satisfies nobody.
 */
function apdexOf(p90, errPct) {
  const { mu, sigma } = lognormalFromP90(p90, SIGMA)
  const within = ms => normalCdf((Math.log(ms) - mu) / sigma)
  return (1 - errPct / 100) * (within(APDEX_T_MS) + within(4 * APDEX_T_MS)) / 2
}

/**
 * The hosts an endpoint is served from: `[{ host, share, latency, errors, cpu,
 * mem }]`. `share` is the host's part of the requests, `latency` and `errors`
 * how it compares with the endpoint as a whole, and `cpu` and `mem` its own
 * readings. One host is all of it.
 *
 * payment-service's three are Overview's, in the proportions published there,
 * so by request they average out to the endpoint's cards, as Overview's do to
 * the service's.
 */
function hostsOf(service) {
  const host = hostOf(service)
  if (host) return [{ host, share: 1, latency: 1, errors: 1, cpu: hostMetric(host, 'cpu'), mem: hostMetric(host, 'mem') }]
  const requests = infraCorrelation.reduce((a, h) => a + h.rpm, 0)
  const byRequest = key => infraCorrelation.reduce((a, h) => a + h.rpm * h[key], 0) / requests
  const [latency, errors] = [byRequest('latencyP90'), byRequest('errorRatePct')]
  const own = (h, key) => ({
    series: win => infraSeriesForWindow(win, h.host, key),
    of: win => infraCorrelationForWindow(win).find(r => r.host === h.host)[key],
  })
  return infraCorrelation.map(h => ({
    host: h.host, share: h.rpm / requests, latency: h.latencyP90 / latency, errors: h.errorRatePct / errors,
    cpu: own(h, 'cpuUsedPct'), mem: own(h, 'memUsedPct'),
  }))
}

/**
 * Where a layer's button goes, `{ title, link }`, or null for one the app has no
 * page about: the service's own work, a third party, MongoDB.
 *
 * To what answers the call, and never to a list the call is not in: the
 * External and DB tabs hold payment-service's calls whichever service is open,
 * so only its layers lead there, and not Stripe, which neither tab lists.
 */
function opensOf(entry, call) {
  if (!call) return null
  if (entry.service === PAYMENT) {
    if (!call.avg) return null
    const [subTab, name] = call.db ? ['db', 'DB'] : ['external', 'External']
    return { title: `Open the ${name} tab`, link: { view: 'service', serviceId: PAYMENT, subTab, endpoint: entry.endpoint } }
  }
  if (call.callee) {
    const { service: serviceId, endpoint } = call.callee
    return { title: `Open ${endpoint} on ${serviceId}`, link: { view: 'service', serviceId, subTab: 'detail', endpoint } }
  }
  if (call.db?.system === 'mysql') return { title: 'Open MySQL in Infrastructure', link: { view: 'infra', source: 'mysql' } }
  if (call.db?.system === 'postgresql') {
    return { title: `Open ${call.db.peer} in Query Insights`, link: { view: 'infra', source: 'postgres', resource: call.db.peer, tab: 'top-queries' } }
  }
  return null
}

function build(entry) {
  const { service, endpoint } = entry
  const calls = callsOf(service, endpoint)
  const layers = layersOf(service)
    .map((label, i) => ({
      label, color: infraColor(service === PAYMENT ? PAYMENT_SLOTS[i] : i), opens: opensOf(entry, calls.find(c => c.layer === label)),
    }))
    .filter((l, i, all) => i === all.length - 1 || calls.some(c => c.layer === l.label))

  const rpmAt = b => sampleAt(entry.rpm, b) * entry.rpmShare
  const errAt = b => Math.min(100, sampleAt(entry.err, b) * entry.errScale)
  // The average's own jitter, carried by every layer alike, so the stack's top
  // is the Total line.
  const layerAt = label => b => layerMsAt(calls, entry.avg, b.w).get(label) * sampleAt(entry.avg, b) / valueAtWeight(entry.avg, b.w)
  const bandsOf = service === PAYMENT ? versionBandsOf
    : (_, series) => Object.fromEntries(Object.entries(series).map(([key, s]) => [key, [{ label: VERSION, series: s }]]))

  // Each host's row and the chart behind each of its cells.
  const drawn = (at, of, places) => ({ series: win => seriesOf(win, at, places), of })
  const hosts = new Map(hostsOf(service).map(h => [h.host, {
    rpm: drawn(b => rpmAt(b) * h.share, win => round(windowMean(win, entry.rpm) * entry.rpmShare * h.share, 1)),
    latencyP90: drawn(b => sampleAt(entry.p90, b) * h.latency, win => Math.round(windowQuantile(win, entry.p90, 0.9, entry.rpm) * h.latency)),
    latencyAvg: drawn(b => sampleAt(entry.avg, b) * h.latency, win => Math.round(windowMean(win, entry.avg) * h.latency)),
    errorRatePct: drawn(b => Math.min(100, errAt(b) * h.errors), win => roundShare(windowMean(win, entry.err) * entry.errScale * h.errors), 3),
    cpuUsedPct: h.cpu,
    memUsedPct: h.mem,
  }]))

  return {
    drilldown: win => ({
      layers: layers.map(l => ({ ...l, ms: legendMs(meanOf(win, layerAt(l.label))) })),
      layerSeries: layers.map(l => ({ ...l, series: seriesOf(win, layerAt(l.label)) })),
      callerTotal: { ms: Math.round(windowMean(win, entry.avg)), series: windowSeries(win, entry.avg) },
      p90Series: windowSeries(win, entry.p90),
    }),
    bands: win => bandsOf(win, {
      rpm: seriesOf(win, rpmAt),
      errorRatePct: seriesOf(win, errAt, 3),
      apdex: seriesOf(win, b => apdexOf(sampleAt(entry.p90, b), errAt(b)), 3),
    }),
    hits: () => calls.map(c => ({ name: c.name, count: c.hits })),
    errors: win => failedRequests(service, endpoint, win),
    hosts: win => [...hosts].map(([host, metrics]) => ({ host, ...Object.fromEntries(Object.entries(metrics).map(([key, m]) => [key, m.of(win)])) })),
    hostSeries: (win, host, key) => hosts.get(host)?.[key]?.series(win) ?? [],
  }
}

// A host's CPU or memory, off the profile Infrastructure's row and chart read.
function hostMetric(host, key) {
  const profile = hostProfile(host, key)
  return { series: win => windowSeries(win, profile), of: win => round(windowMean(win, profile), 2) }
}

/**
 * The endpoint's newest failed requests in a window: the Errors tab's own
 * samples, so a row here is one that tab counts and its trace is that request.
 */
function failedRequests(service, endpoint, win) {
  return errorGroupsForWindow(win, { side: 'server', service })
    .filter(g => g.endpoint === endpoint)
    .flatMap(g => errorSamplesFor(g, win, ERROR_ROWS))
    .sort((a, b) => b.timeMs - a.timeMs)
    .slice(0, ERROR_ROWS)
    .map(s => ({
      endpoint: s.endpoint, service: s.service, traceId: s.traceId, status: Number(s.httpCode),
      latencyMs: s.durationMs, timeMs: s.timeMs, timestamp: formatLocal(s.timeMs, 'MMM DD, HH:mm:ss'),
    }))
}

const details = new Map()

/**
 * An endpoint's panels, as functions of a window, or null for an endpoint the
 * service does not have. One object per endpoint, kept, so a card's Compare can
 * hold on to a function of it.
 */
export function endpointDetail(serviceId, endpoint) {
  const entry = findEndpoint(serviceId, endpoint)
  if (!entry) return null
  if (!details.has(entry)) details.set(entry, build(entry))
  return details.get(entry)
}
