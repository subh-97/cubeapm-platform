// What the addresses monitors check have answered, from where, and how fast:
// the ground monitors.js and monitorScripts.js both judge a check on.
//
// Two things fail a check. THE ADDRESS ITSELF (`stretchesOf`), which every
// location sees. And THE WAY THERE (`outagesOf`): now and then one location
// cannot reach an address that every other one can.

import { END, minuteBack, minutesAgo } from './monitorClock'
import { LOCATION_IDS, locationOf } from './monitorLocations'
import { INCIDENT_START_MIN, incidentWeight, noiseAt, valueAtWeight } from './timeWindow'
import { serviceProfile } from './services'
import { statusForErrorRate } from '@/utils/status'

/** An address's host, '' for something that is not an address. */
export function hostOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

// Seeds 21000 to 21999 are the monitors': here, 21000 to 21799.

// ---------- What each address answers ----------
//
// 200, but for the stretches below; `code: null` is no answer at all. The code
// is how the mock tells unhealthy from down. An address check does not record
// it, as production's does not, so it must never reach that check's screens.

// Spring's health endpoint answers 503 for as long as the Redis pool cannot
// hand out a connection, so it fails in the minutes payment-service's own error
// rate is critical. Derived from the shared incident rather than dated by hand:
// move the incident and this moves with it.
function paymentStretches() {
  const err = serviceProfile('payment-service').err
  let k = -1
  while (k < INCIDENT_START_MIN && statusForErrorRate(valueAtWeight(err, incidentWeight(k + 1))) === 'critical') k++
  return k < 0 ? [] : [{ from: minutesAgo(k), to: END, code: 503 }]
}

// The flapping monitor every team has: single failed minutes at irregular gaps,
// the shape of production's own (78 in a week, 2 to 602 minutes apart, half of
// them over 79). An exponential gap is what "at random" looks like; one dip in
// twenty-five gets no answer.
const DIP_SEED = 21018
function cloudflareStretches() {
  const out = []
  let k = 34
  for (let i = 0; k < 90 * 1440; i++) {
    out.push({ from: minutesAgo(k), to: minutesAgo(k - 1), code: noiseAt(DIP_SEED + 1, i) < 0.04 ? null : 403 })
    k += Math.min(602, Math.max(2, Math.round(-Math.log(1 - noiseAt(DIP_SEED, i)) * 129)))
  }
  return out.reverse()
}

const STRETCHES = {
  'payment.cubedemo.com': paymentStretches,
  // Yesterday's outage, resolved before anybody opens the page.
  'cubeapm.com': () => [{ from: minutesAgo(27 * 60 + 20), to: minutesAgo(27 * 60), code: null }],
  'www.cloudflare.com': cloudflareStretches,
}
const NO_ANSWER = [{ from: -Infinity, to: Infinity, code: null }]
const stretchesByHost = new Map()

/**
 * When an address answered something other than 200, `[{ from, to, code }]`,
 * oldest first. By host, so a monitor someone adds on a service we know fails
 * when that service does. A `.invalid` name never resolves (RFC 2606 reserves
 * it for exactly that), which gives anybody trying the form a way to see Down.
 */
export function stretchesOf(url) {
  const host = hostOf(url)
  if (!host || host === 'invalid' || host.endsWith('.invalid')) return NO_ANSWER
  if (!stretchesByHost.has(host)) stretchesByHost.set(host, Object.hasOwn(STRETCHES, host) ? STRETCHES[host]() : [])
  return stretchesByHost.get(host)
}

/** What an address answered at `tSec`: a status code, or null for nothing. */
export function answerAt(url, tSec) {
  const failing = stretchesOf(url).find(s => tSec >= s.from && tSec < s.to)
  return failing ? failing.code : 200
}

// ---------- When one location could not get there ----------

const OUTAGE_SEED = 21213
const hashOf = text => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0

// The one that is going on: São Paulo has lost the storefront, and nobody else has.
const OUT_NOW = { 'shop.cubedemo.com': { location: 'sa-east-1', minutes: 9 } }
const GAP_MIN = { least: 180, more: 2100 }
const outagesByHost = new Map()

/**
 * When a single location could not reach a host, `[{ location, from, to }]`,
 * oldest first and never two at once: two to nine minutes, about every day and
 * a half, at a location drawn by chance. The host decides, so two monitors on
 * one site lose it together. One location of three or more is less than half,
 * so on its own this never fails a monitor that has as many.
 */
export function outagesOf(host) {
  if (outagesByHost.has(host)) return outagesByHost.get(host)
  const seed = OUTAGE_SEED + (hashOf(host) % 100) * 3
  const out = []
  const now = OUT_NOW[host]
  if (now) out.push({ location: now.location, from: minutesAgo(now.minutes), to: END })
  let k = now?.minutes ?? 0
  for (let i = 0; k < 90 * 1440; i++) {
    k += Math.round(GAP_MIN.least - Math.log(1 - noiseAt(seed, i)) * GAP_MIN.more)
    const long = 2 + Math.floor(noiseAt(seed + 1, i) * 8)
    out.push({ location: LOCATION_IDS[Math.floor(noiseAt(seed + 2, i) * LOCATION_IDS.length)], from: minutesAgo(k + long), to: minutesAgo(k) })
    k += long
  }
  out.reverse()
  outagesByHost.set(host, out)
  return out
}

// ---------- How long an answer takes ----------

const SHOP_HOST = /(^|\.)cubedemo\.com$/i
/** A round trip between a location and a host, in ms: the shop runs in one place, other sites have an edge nearby. */
export const roundTripMs = (host, id) => locationOf(id)[SHOP_HOST.test(host) ? 'rtt' : 'edge']

/** The service that answers at a `cubedemo.com` host, by the peer names the traces carry; null for any other. */
export function serviceAt(host) {
  const id = `${/^([a-z0-9-]+)\.cubedemo\.com$/i.exec(host)?.[1].toLowerCase()}-service`
  return serviceProfile(id) ? id : null
}

/** What a service's profile reads at `tSec`, without its jitter: the incident is all that moves it. */
export const readingAt = (profile, tSec) => valueAtWeight(profile, incidentWeight(minuteBack(tSec)))
/** How far over its usual that is: for a service's time, the wait its incident adds. */
export const addedAt = (profile, tSec) => readingAt(profile, tSec) - profile.baseline

// How long the host itself takes once it has been asked, in ms.
const OWN_MS = { 'shop.cubedemo.com': 96, 'admin.cubedemo.com': 74 }
const HEALTH_MS = 26
const SITE_MS = 60
const ROUND_TRIPS = 3 // the connection, its encryption, the request
const ANSWER_SEED = 21520

/** The host's own part of an answer at `tSec`, in ms; a service's incident lengthens it. */
export function ownMs(host, tSec) {
  const service = serviceAt(host)
  return service ? HEALTH_MS + addedAt(serviceProfile(service).avg, tSec) : OWN_MS[host.toLowerCase()] ?? SITE_MS
}

/**
 * How long the check that ran at `tSec` waited for its answer, in ms: the way
 * there and back, and the host's own time. One check in seventy meets a slow
 * route. Whether it was answered at all is `stretchesOf`'s and `outagesOf`'s.
 */
export function responseMs(host, id, tSec) {
  const check = Math.floor(tSec / 30)
  const seed = ANSWER_SEED + (hashOf(host) % 16) * 8 + LOCATION_IDS.indexOf(id)
  const jitter = 0.95 + noiseAt(seed, check) * 0.1 + (noiseAt(seed + 135, check) < 1 / 70 ? 0.55 : 0)
  return Math.round((roundTripMs(host, id) * ROUND_TRIPS + ownMs(host, tSec)) * jitter)
}
