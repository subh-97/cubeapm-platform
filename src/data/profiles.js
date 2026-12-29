// Continuous profiles: every service that runs a profiler uploads one capture
// after another, five minutes each, one profile per type (docs/profiles/
// DESIGN.md 5). Nothing is stored. A capture is worked out from what the rest of
// the app already says about those five minutes, so each figure here is another
// page's figure:
//
//   - payment-service's CPU is the Runtime tab's CPU Used % for that host.
//   - wall time is the requests served times the service's average latency, and
//     splits between endpoints as the Overview's Time consumed does.
//   - lock wait is the wall profile's own pool waits, to the sample.
//   - a request's trace, cut out of a profile, is as long as its span.
//
// Which code that time was spent in is data/profileStacks.js: each type's total
// is shared out over its stacks, in whole samples, so a flame graph always adds
// up to the figure above it.
//
// A profile is a moment and never changes with the page's time range; the range
// only says which profiles are listed.

import { BASE_TIME, REFERENCE_WINDOW, bucketIndexOf, incidentWeightOver, minuteInstant, noiseAt, sampleAt } from '@/data/timeWindow'
import { redEndpointsForWindow, runtimeProfile, serviceProfile } from '@/data/services'
import { endpointsOf } from '@/data/endpoints'
import { RUNTIME_HOSTS, livesOf } from '@/data/runtimeHosts'
import { decodeRequestId, endpointModel, requestHost, requestSample } from '@/data/requestLatency'
import { hostOf } from '@/data/serviceCalls'
import { PROCESS_ID, containerIdOf, runtimeOf, runtimeVersionOf } from '@/data/serviceProcess'
import { spanRows } from '@/data/tracesExplorer'
import { resolveTrace } from '@/data/traceResolvers'
import { STACKS } from '@/data/profileStacks'
import { largestRemainder } from '@/utils/apportion'
import { fnv1a, treeOf } from '@/utils/flame'
import { NO_ENDPOINT } from '@/utils/profilesUrl'

const BASE_SEC = Math.floor(BASE_TIME.getTime() / 1000)
/** How long a capture is, and how long after its end it has been uploaded. */
export const CAPTURE_SEC = 300
export const UPLOAD_SEC = 20
/** A wanted time finds the capture that started this near to it, so at most one. */
const SLOT_SEC = 150
const HOUR_SEC = 3600
/** How long a profile is kept. Nothing on these pages reaches further back. */
export const KEPT_DAYS = 30
/** The oldest start a kept profile can have. */
export const KEPT_FROM_MS = (BASE_SEC - KEPT_DAYS * 86400) * 1000
const PAYMENT = 'payment-service'

/* ---------- who runs a profiler, and what it records ---------- */

// The hosts payment-service is on are the Runtime tab's; where the others run,
// and in what language, is serviceProcess.js's. `phase` is where in its five
// minutes an old process stands, so hosts do not upload in step; `cpuMs` is the
// CPU a request costs and `bgSec` what a capture spends outside requests.
// No other module in src/data uses seeds 22000 to 22015.
const INSTANCES = [
  ...RUNTIME_HOSTS.map((h, i) => ({ service: PAYMENT, host: h.id, seed: 22000 + i, phase: [47, 131, 203, 0][i], runs: h })),
  { service: 'order-service', seed: 22010, phase: 88, cpuMs: 17, bgSec: 24 },
  { service: 'shipment-service', seed: 22011, phase: 166, cpuMs: 15, bgSec: 19 },
  { service: 'notify-service', seed: 22012, phase: 112, cpuMs: 3.1, bgSec: 4.5 },
  { service: 'search-service', seed: 22013, phase: 219, cpuMs: 11.5, bgSec: 5.5 },
  { service: 'analytics-service', seed: 22014, phase: 64, cpuMs: 4.6, bgSec: 5.8 },
  { service: 'demo-nodejs-service', source: 'opentelemetry', seed: 22015, phase: 251, cpuMs: 3.6, bgSec: 1.1 },
].map(i => ({ host: hostOf(i.service), runtime: runtimeOf(i.service), ...i }))

const RUNTIME = {
  java: { types: ['cpu', 'wall_time', 'alloc_space', 'lock_time'], agent: 'Datadog v1.38.0' },
  go: { types: ['cpu', 'heap', 'goroutine', 'block', 'mutex'], agent: 'Datadog v1.64.1' },
  nodejs: { types: ['cpu', 'heap'], agent: 'Datadog v5.12.0' },
  python: { types: ['cpu', 'wall_time'], agent: 'Datadog v2.8.5' },
}
const typesOf = inst => (inst.source === 'opentelemetry' ? ['cpu'] : RUNTIME[inst.runtime].types)
const VERSION = 'v9.10.1'

const count = (name, label) => ({ name, unit: 'count', label })
const bytes = (name, label) => ({ name, unit: 'bytes', label })
const time = name => ({ name, unit: 'ns' })
const IN_USE = [bytes('inuse_space'), count('inuse_objects', 'Objects in use')]

/**
 * What a profile can be of, in the order types are always listed. `hue` is a
 * place in the Browser palette, the type's identity wherever it is drawn. The
 * first sample type is the profile's own total and goes by the type's name, the
 * others by their own; `sampleTypes.go` is where Go's
 * agent records more than the others.
 */
export const PROFILE_TYPES = {
  cpu: { label: 'CPU time', unit: 'ns', hue: 0, sampleTypes: [time('cpu'), count('samples', 'CPU samples')] },
  wall_time: { label: 'Wall time', unit: 'ns', hue: 1, sampleTypes: [time('wall'), count('samples', 'Wall time samples')] },
  alloc_space: { label: 'Allocations', unit: 'bytes', hue: 2, sampleTypes: [bytes('alloc_space'), count('alloc_samples', 'Allocation samples')] },
  lock_time: { label: 'Lock wait', unit: 'ns', hue: 4, sampleTypes: [time('lock'), count('samples', 'Lock wait samples')] },
  heap: { label: 'Heap in use', unit: 'bytes', hue: 3, sampleTypes: IN_USE, go: [...IN_USE, bytes('alloc_space', 'Allocated'), count('alloc_objects', 'Objects allocated')] },
  goroutine: { label: 'Goroutines', unit: 'count', hue: 8, sampleTypes: [count('goroutine')] },
  block: { label: 'Blocking', unit: 'ns', hue: 10, sampleTypes: [time('delay'), count('contentions', 'Times blocked')] },
  mutex: { label: 'Mutex contention', unit: 'ns', hue: 11, sampleTypes: [time('delay'), count('contentions', 'Contentions')] },
}
const TYPE_IDS = Object.keys(PROFILE_TYPES)

/** The sample types of a profile, its own total's first: `[{ name, unit }]`. */
export const sampleTypesOf = ({ type, runtime }) => PROFILE_TYPES[type][runtime] ?? PROFILE_TYPES[type].sampleTypes

/** What a profile measures as one of its sample types, '' for the first: `Heap in use`, `Allocated`. */
export const measureOf = (profile, sampleType) => (
  sampleTypesOf(profile).find(t => t.name === sampleType)?.label ?? PROFILE_TYPES[profile.type].label
)

/** The services that run a profiler. */
export const profiledServices = () => [...new Set(INSTANCES.map(i => i.service))]

/** The hosts a profiled service runs on. */
export const profiledHosts = service => INSTANCES.filter(i => i.service === service).map(i => i.host)

/** The types a profiled service records. */
export const profiledTypes = service => typesOf(INSTANCES.find(i => i.service === service) ?? INSTANCES[0])

/* ---------- captures ---------- */

// The stretches a process of this instance ran for. A service with no lifeline
// of its own has been running since before the demo has any history.
const RUNS = new Map(INSTANCES.map(i => [i, i.runs ? livesOf(i.runs, BASE_SEC) : [{ from: -Infinity, to: BASE_SEC, running: true }]]))
const runsOf = inst => RUNS.get(inst)

/**
 * The starts of an instance's captures in [asked, to), oldest first. A process
 * begins its first capture when it starts, so the capture it was killed in is
 * lost and none ever spans a restart; one older than the demo has a fixed phase.
 * A capture is dropped once it is KEPT_DAYS old, here and so everywhere.
 */
function capturesOf(inst, asked, to) {
  const from = Math.max(asked, KEPT_FROM_MS / 1000)
  const out = []
  for (const run of runsOf(inst)) {
    const known = Number.isFinite(run.from)
    const origin = known ? run.from : (run.running ? BASE_SEC : run.to) - inst.phase - UPLOAD_SEC
    const end = run.running ? BASE_SEC - UPLOAD_SEC : run.to
    const first = Math.ceil(((known ? Math.max(from, run.from) : from) - origin) / CAPTURE_SEC)
    for (let t = origin + first * CAPTURE_SEC; t < to && t + CAPTURE_SEC <= end; t += CAPTURE_SEC) out.push(t)
  }
  return out
}

const captureCovering = (inst, sec) => capturesOf(inst, sec - CAPTURE_SEC, sec + 1).find(t => t <= sec && sec < t + CAPTURE_SEC) ?? null

/* ---------- how much ---------- */

const minutesAgo = t => (BASE_SEC - t) / 60
const weightOver = t => incidentWeightOver(minutesAgo(t), CAPTURE_SEC / 60)
const lerp = ([quiet, peak], w) => quiet + (peak - quiet) * w
const jitter = (seed, t, spread) => 1 + (noiseAt(seed, t) - 0.5) * spread

// A service's profile over a capture: the mean of its five minutes, each with
// its own share of the incident.
function mean5(profile, t) {
  let sum = 0
  for (let k = 0; k < 5; k++) sum += sampleAt(profile, minuteInstant(t + k * 60))
  return sum / 5
}

const upFor = (host, t) => livesOf(host, BASE_SEC)
  .reduce((s, l) => s + Math.max(0, Math.min(t + CAPTURE_SEC, l.to) - Math.max(t, l.from)), 0) / CAPTURE_SEC

// This host's part of the service's traffic: its load over that of the hosts up.
function trafficShare(inst, t) {
  if (!inst.runs) return 1
  return inst.runs.load / RUNTIME_HOSTS.reduce((s, h) => s + h.load * upFor(h, t), 0)
}
const requestsIn = (inst, t) => Math.round(mean5(serviceProfile(inst.service).rpm, t) * 5 * trafficShare(inst, t))

// The Runtime tab's CPU line is the fleet's times a host factor: the host's load
// over the mean load of the hosts that were up.
function paymentCpuNs(inst, t) {
  const up = RUNTIME_HOSTS.filter(h => livesOf(h, BASE_SEC).some(l => l.from <= t && l.to >= t + CAPTURE_SEC))
  const mean = up.reduce((s, h) => s + h.load, 0) / up.length
  return (mean5(runtimeProfile('cpuPct'), t) / 100) * CAPTURE_SEC * 1e9 * (inst.runs.load / mean)
}

const MB = 1e6
const HEAP_BYTES = { 'search-service': 186 * MB, 'notify-service': 78 * MB }

function exactTotal(inst, type, t) {
  const n = requestsIn(inst, t)
  const w = weightOver(t)
  const payment = !!inst.runs
  switch (type) {
    case 'cpu': {
      if (payment) return paymentCpuNs(inst, t)
      const busier = inst.runtime === 'java' ? 1 + 0.08 * w : 1
      return (n * inst.cpuMs * 1e6 + inst.bgSec * 1e9) * busier * jitter(inst.seed, t, 0.06)
    }
    case 'wall_time': return n * mean5(serviceProfile(inst.service).avg, t) * 1e6
    case 'alloc_space': return payment
      ? n * 1.05 * MB * (1 + 0.55 * w) + 360 * MB
      : n * 0.7 * MB * (1 + 0.04 * w) + 160 * MB
    case 'heap': return HEAP_BYTES[inst.service] * jitter(inst.seed + 5, t, 0.14)
    case 'goroutine': return 128 * jitter(inst.seed + 6, t, 0.12)
    case 'block': return n * 0.21e6 * jitter(inst.seed + 7, t, 0.2)
    default: return n * 0.038e6 * jitter(inst.seed + 8, t, 0.25)
  }
}

// A profiler counts whole samples: one every 10 ms for time, whole microseconds
// for Go's two waits, and bytes and goroutines as they are.
const SAMPLE_NS = 1e7
const UNIT = { cpu: SAMPLE_NS, wall_time: SAMPLE_NS, lock_time: SAMPLE_NS, alloc_space: 1, heap: 1, goroutine: 1, block: 1e3, mutex: 1e3 }

const totals = new Map()
function totalOf(inst, type, t) {
  const key = `${inst.seed}:${type}:${t}`
  if (!totals.has(key)) {
    const unit = UNIT[type]
    const exact = type === 'lock_time' ? totalOf(inst, 'wall_time', t) * lockShare(inst, t) : exactTotal(inst, type, t)
    totals.set(key, Math.round(exact / unit) * unit)
  }
  return totals.get(key)
}

/* ---------- where it went ---------- */

const stackLists = new Map()
function stacksOf(service) {
  if (!stackLists.has(service)) stackLists.set(service, STACKS[service]())
  return stackLists.get(service)
}

// payment-service's traffic and time by endpoint, as the catalogue and the
// Overview's Time consumed give them. Looked up on first use and never on
// import: services.js hands out jitter seeds in the order its tables are built,
// and Profiles must not be the module that changes it.
let shares = null
function shareOf(endpoint) {
  if (!shares) {
    const list = endpointsOf(PAYMENT)
    const requests = list.reduce((s, e) => s + e.rpm.baseline, 0)
    const consumed = new Map(redEndpointsForWindow(REFERENCE_WINDOW).map(r => [r.endpoint, r.timeConsumedPct]))
    shares = new Map(list.map(e => [e.endpoint, { requests: e.rpm.baseline / requests, time: consumed.get(e.endpoint) }]))
  }
  return shares.get(endpoint)
}

const WEIGHT = { cpu: 'cpu', wall_time: 'wall', alloc_space: 'alloc', heap: 'heap', goroutine: 'goroutine', block: 'block', mutex: 'mutex' }

// payment-service's request stacks, scaled so that each endpoint gets its own
// share: of the time on the wall, and of the requests for work and memory.
function endpointScale(inst, type, w) {
  if (!inst.runs) return () => 1
  if (type !== 'wall_time') return s => (s.ep ? shareOf(s.ep).requests : 1)
  const sums = new Map()
  for (const s of stacksOf(inst.service)) if (s.ep && s.wall) sums.set(s.ep, (sums.get(s.ep) ?? 0) + lerp(s.wall, w))
  return s => (s.ep ? shareOf(s.ep).time / sums.get(s.ep) : 1)
}

function weightsOf(inst, type, t) {
  const w = weightOver(t)
  const scale = endpointScale(inst, type, w)
  return stacksOf(inst.service).map((s, i) => {
    const weight = s[WEIGHT[type]]
    return weight ? lerp(weight, w) * scale(s) * jitter(inst.seed * 131 + i, t, 0.12) : 0
  })
}

// How much of the wall time is a wait for a pool.
function lockShare(inst, t) {
  const w = weightOver(t)
  const scale = endpointScale(inst, 'wall_time', w)
  let lock = 0
  let all = 0
  for (const s of stacksOf(inst.service)) {
    if (!s.wall) continue
    const v = lerp(s.wall, w) * scale(s)
    all += v
    if (s.lock) lock += v
  }
  return lock / all
}

// What each of the service's stacks holds of a profile, in the type's own unit.
// Wall time is shared in two parts, the pool waits first, so that a lock profile
// is exactly those stacks of the wall profile beside it.
function leavesOf(inst, type, t) {
  const unit = UNIT[type]
  if (type !== 'wall_time' && type !== 'lock_time') {
    return largestRemainder(weightsOf(inst, type, t), totalOf(inst, type, t) / unit).map(v => v * unit)
  }
  const stacks = stacksOf(inst.service)
  const weights = weightsOf(inst, 'wall_time', t)
  const waits = totalOf(inst, 'lock_time', t) / unit
  const lock = largestRemainder(weights.map((v, i) => (stacks[i].lock ? v : 0)), waits)
  if (type === 'lock_time') return lock.map(v => v * unit)
  const rest = largestRemainder(weights.map((v, i) => (stacks[i].lock ? 0 : v)), totalOf(inst, 'wall_time', t) / unit - waits)
  return lock.map((v, i) => (v + rest[i]) * unit)
}

// The agents sample an allocation every 512 KB, and Go reports a wait's count
// beside its length.
const ALLOC_SAMPLE = 512 * 1024
const NODE_OBJECT = 512
const WAIT_NS = 47e3

// One stack's value in another of the profile's sample types.
function convert(value, stack, sampleType, type) {
  if (!value) return 0
  switch (sampleType) {
    case 'samples': return value / SAMPLE_NS
    case 'alloc_samples': return Math.max(1, Math.round(value / ALLOC_SAMPLE))
    case 'inuse_objects': return Math.ceil(value / (stack.obj ?? NODE_OBJECT))
    case 'contentions': return Math.max(1, Math.round(value / WAIT_NS))
    // Go counts what was ever allocated as well: a request's memory is soon
    // garbage, a cache's is still there.
    case 'alloc_space': return type === 'heap' ? value * (stack.ep ? 12 : 2) : value
    case 'alloc_objects': return Math.ceil((value * (stack.ep ? 12 : 2)) / stack.obj)
    default: return value
  }
}

/* ---------- profiles, and their ids ---------- */

const hexOf = (n, width) => n.toString(16).padStart(width, '0')
const digest = (text, salt, len) => Array.from({ length: Math.ceil(len / 8) }, (_, k) => hexOf(fnv1a(`${salt}${k}:${text}`), 8)).join('').slice(0, len)
const xorHex = (a, b) => Array.from(a, (c, i) => (parseInt(c, 16) ^ parseInt(b[i], 16)).toString(16)).join('')

// Production's shape, `<start in ns>:<64 hex>`. The hex holds the seconds
// before now (8), the start (9), the instance (2) and the type (1), masked by a
// checksum of them as a request's trace id is (requestLatency.js). The seconds
// before now are what count: reopened tomorrow, a link is the same distance
// from the incident. The start is there so that the number in front of the
// colon cannot be changed on its own.
const PAYLOAD_HEX = 8 + 9 + 2 + 1
const HASH_HEX = 64
const idOf = (inst, type, t) => {
  const payload = hexOf(BASE_SEC - t, 8) + hexOf(t, 9) + hexOf(INSTANCES.indexOf(inst), 2) + hexOf(TYPE_IDS.indexOf(type), 1)
  const check = digest(payload, 'p', HASH_HEX - PAYLOAD_HEX)
  return `${t}000000000:${check}${xorHex(payload, digest(check, 'pm', PAYLOAD_HEX))}`
}

const profiles = new Map()
/**
 * One profile. The same object every time for the same capture and type, so it
 * can key what is worked out from it: { id, service, host, type, runtime,
 * source, startSec, startMs, endMs, … }.
 */
function profileOf(inst, type, t) {
  const key = `${inst.seed}:${type}:${t}`
  if (!profiles.has(key)) profiles.set(key, Object.freeze(new Profile(inst, type, t)))
  return profiles.get(key)
}

class Profile {
  constructor(inst, type, t) {
    this.id = idOf(inst, type, t)
    this.service = inst.service
    this.host = inst.host
    this.type = type
    this.runtime = inst.runtime
    this.source = inst.source ?? 'datadog'
    this.version = VERSION
    this.startSec = t
    this.startMs = t * 1000
    this.endMs = (t + CAPTURE_SEC) * 1000
    this.inst = inst
  }

  /** The profile's own total, in its first sample type. */
  get total() { return totalOf(this.inst, this.type, this.startSec) }
}

/**
 * The profile an id names, or null. A link kept from an earlier session comes
 * back under today's id, at the same distance from the incident; the page
 * rewrites its address to it.
 */
export function profileById(id) {
  const m = /^(\d{1,12})000000000:([0-9a-f]{64})$/.exec(id ?? '')
  if (!m) return null
  const check = m[2].slice(0, HASH_HEX - PAYLOAD_HEX)
  const payload = xorHex(m[2].slice(HASH_HEX - PAYLOAD_HEX), digest(check, 'pm', PAYLOAD_HEX))
  if (digest(payload, 'p', HASH_HEX - PAYLOAD_HEX) !== check) return null
  const read = (from, to) => parseInt(payload.slice(from, to), 16)
  if (read(8, 17) !== Number(m[1])) return null
  const inst = INSTANCES[read(17, 19)]
  const type = TYPE_IDS[read(19, 20)]
  const t = BASE_SEC - read(0, 8)
  if (!inst || !typesOf(inst).includes(type) || !capturesOf(inst, t, t + 1).length) return null
  return profileOf(inst, type, t)
}

/** What the facts card says of the process and its agent. A trace of that process says the same. */
export function profileFacts({ inst, id, service, host, startSec, source }) {
  return {
    runtime: runtimeVersionOf(service),
    agent: source === 'opentelemetry' ? 'OpenTelemetry v0.9.0' : RUNTIME[inst.runtime].agent,
    container: containerIdOf(service, host, startSec).slice(0, 12),
    process: PROCESS_ID,
    sha256: id.split(':')[1],
  }
}

/* ---------- a profile as a tree ---------- */

const trees = new WeakMap()
const memoOn = (profile, key, make) => {
  let own = trees.get(profile)
  if (!own) trees.set(profile, (own = new Map()))
  if (!own.has(key)) own.set(key, make())
  return own.get(key)
}

// Every stack's value in a sample type, whole or cut down to one trace.
function valuesOf(profile, sampleType, traceId) {
  const { inst, type, startSec } = profile
  const name = sampleType || sampleTypesOf(profile)[0].name
  return memoOn(profile, `v:${name}:${traceId}`, () => {
    const own = traceId ? traceLeaves(profile, traceId) : leavesOf(inst, type, startSec)
    const stacks = stacksOf(inst.service)
    return own.map((v, i) => convert(v, stacks[i], name, type))
  })
}

// A heap profile charges an allocation to the function that asked for it, not to
// the runtime that made it.
const pathOf = ({ inst, type }, stack) => {
  const path = stack.p.split('|')
  if (type === 'heap' && inst.runtime === 'go') while (path.at(-1).startsWith('runtime.')) path.pop()
  return path
}

/**
 * The profile as a tree of functions (utils/flame), in one of its sample types,
 * limited to the endpoints given ('__none__' is work outside any request) and
 * to one trace's samples. The same arguments give the same tree object.
 */
export function profileTree(profile, { sampleType = '', endpoints = [], traceId = '' } = {}) {
  return memoOn(profile, `t:${sampleType}:${[...endpoints].sort().join('\n')}:${traceId}`, () => {
    const values = valuesOf(profile, sampleType, traceId)
    return treeOf(stacksOf(profile.service)
      .map((s, i) => ({ stack: s, value: values[i] }))
      .filter(({ stack, value }) => value && (!endpoints.length || endpoints.includes(stack.ep ?? NO_ENDPOINT)))
      .map(({ stack, value }) => ({ path: pathOf(profile, stack), value })))
  })
}

/** A profile's total in one of its sample types. */
export function profileTotal(profile, sampleType = '') {
  if (!sampleType || sampleType === sampleTypesOf(profile)[0].name) return profile.total
  return profileTree(profile, { sampleType }).value
}

const tally = (stacks, values, keyOf) => {
  const sums = new Map()
  stacks.forEach((s, i) => { if (values[i]) sums.set(keyOf(s), (sums.get(keyOf(s)) ?? 0) + values[i]) })
  return [...sums].map(([value, total]) => ({ value, total })).sort((a, b) => b.total - a.total || (a.value < b.value ? -1 : 1))
}

// Endpoints ride on CPU and wall samples, and on whatever Go's profiler labels.
const LABELLED = new Set(['cpu', 'wall_time'])
const labels = ({ inst, type, source }) => source !== 'opentelemetry' && (LABELLED.has(type) || inst.runtime === 'go')

/**
 * What each endpoint holds of a profile, largest first: `[{ value, total }]`,
 * '__none__' being the work outside a request. Null when its samples carry no
 * endpoint.
 */
export function profileEndpoints(profile, sampleType = '', traceId = '') {
  if (!labels(profile)) return null
  const stacks = stacksOf(profile.service)
  const list = tally(stacks, valuesOf(profile, sampleType, traceId), s => s.ep ?? NO_ENDPOINT)
  return list.some(e => e.value !== NO_ENDPOINT) ? list : null
}

/** What was allocated, by the type of the object, largest first: `[{ value, total }]`. */
export function allocatedTypes(profile, sampleType = '') {
  if (profile.type !== 'alloc_space') return []
  return tally(stacksOf(profile.service), valuesOf(profile, sampleType, ''), s => s.type)
}

/** How many stack samples a profile is made of. */
export function sampleCountOf(profile) {
  const { type } = profile
  if (type === 'goroutine') return profile.total
  if (UNIT[type] === SAMPLE_NS) return profile.total / SAMPLE_NS
  const counted = type === 'alloc_space' || type === 'heap' ? 'alloc_samples' : 'contentions'
  return valuesOf(profile, counted, '').reduce((s, v) => s + v, 0)
}

const frameCounts = new Map()
// The frames a service's code can leave in a profile of a type: of its list of
// stacks and not of any one capture, so a size does not depend on which profile
// was asked for first.
function frameCountOf(inst, type) {
  const key = `${inst.service}:${type}`
  if (!frameCounts.has(key)) {
    const seen = new Set()
    for (const stack of stacksOf(inst.service).filter(s => (type === 'lock_time' ? s.lock : s[WEIGHT[type]]))) {
      const frames = pathOf({ inst, type }, stack)
      frames.forEach((_, i) => seen.add(frames.slice(0, i + 1).join('|')))
    }
    frameCounts.set(key, seen.size)
  }
  return frameCounts.get(key)
}

/** The upload's size on disk, in bytes: what every pprof file holds, and so much a frame. */
export const fileSizeOf = ({ inst, type, startSec }) => Math.round(
  (2200 + 74 * frameCountOf(inst, type)) * jitter(inst.seed + 9, startSec, 0.06),
)

/** The requests the process served while a profile was recorded. */
export const servedRequests = ({ inst, startSec }) => requestsIn(inst, startSec)

/* ---------- other captures ---------- */

const instanceOn = (service, host) => INSTANCES.find(i => i.service === service && i.host === host) ?? null

// The start nearest a time, within half a capture of it, or null.
const startNear = (inst, sec) => capturesOf(inst, sec - SLOT_SEC, sec + SLOT_SEC + 1)
  .sort((a, b) => Math.abs(a - sec) - Math.abs(b - sec))[0] ?? null

/** The capture of the same service and type that started nearest a time, within two and a half minutes of it, or null. */
export function captureNear(profile, sec, { host = profile.host } = {}) {
  const inst = instanceOn(profile.service, host)
  const t = inst ? startNear(inst, sec) : null
  return t == null ? null : profileOf(inst, profile.type, t)
}

/** The capture an hour before a profile, which its change is measured against. */
export const hourEarlier = profile => captureNear(profile, profile.startSec - HOUR_SEC)

/** The other profiles of the same upload, in the order types are listed. */
export const sameCapture = ({ inst, type, startSec }) => typesOf(inst).filter(ty => ty !== type).map(ty => profileOf(inst, ty, startSec))

/** The capture before or after a profile on its host, across a restart too, or null. */
export function captureBeside({ inst, type, startSec }, step) {
  const near = step < 0
    ? capturesOf(inst, startSec - 4 * CAPTURE_SEC, startSec).at(-1)
    : capturesOf(inst, startSec + 1, startSec + 4 * CAPTURE_SEC)[0]
  return near == null ? null : profileOf(inst, type, near)
}

/** A profile's total in each capture of its host that started in a stretch of time: `[{ id, ms, value }]`, oldest first. */
export const captureTrend = ({ inst, type }, sampleType, fromMs, toMs) => capturesOf(inst, Math.ceil(fromMs / 1000), Math.ceil(toMs / 1000))
  .map(t => profileOf(inst, type, t))
  .map(p => ({ id: p.id, ms: p.startMs, value: profileTotal(p, sampleType) }))

/** Every capture of a service and type in a stretch of time, on all its hosts, newest first. */
export const capturesOfService = (service, type, fromMs, toMs) => INSTANCES
  .filter(i => i.service === service && typesOf(i).includes(type))
  .flatMap(inst => capturesOf(inst, Math.ceil(fromMs / 1000), Math.ceil(toMs / 1000)).map(t => profileOf(inst, type, t)))
  .sort((a, b) => b.startSec - a.startSec || (a.host < b.host ? -1 : 1))

/**
 * Why there is no capture at a time: `{ reason, atMs }`.
 *   future     it is still being recorded, and is uploaded at `atMs`
 *   started    the process had not started; it did at `atMs`
 *   restarted  the process was killed in it, and was back at `atMs`
 *   dropped    it is older than the `days` a profile is kept
 */
export function whyNoCapture(profile, sec, { host = profile.host } = {}) {
  const inst = instanceOn(profile.service, host)
  return inst && whyNone(inst, sec)
}

// A time stands for the capture that started nearest it, unless `slack` is 0.
function whyNone(inst, sec, slack = SLOT_SEC) {
  if (sec * 1000 < KEPT_FROM_MS) return { reason: 'dropped', days: KEPT_DAYS }
  const runs = runsOf(inst)
  const last = runs.at(-1)
  const newest = capturesOf(inst, BASE_SEC - 2 * CAPTURE_SEC - UPLOAD_SEC, BASE_SEC).at(-1)
  const recording = newest == null ? last.from : newest + CAPTURE_SEC
  if (sec >= recording - slack) return { reason: 'future', atMs: (recording + CAPTURE_SEC + UPLOAD_SEC) * 1000 }
  const next = runs.find(r => r.from > sec) ?? last
  return { reason: next === runs[0] ? 'started' : 'restarted', atMs: next.from * 1000 }
}

/* ---------- the list ---------- */

const pad2 = n => String(n).padStart(2, '0')

// A row's fields. The ones that cost something are worked out when they are
// read and kept, so a week of rows is listed without one tree or trace built.
class RowTags {
  constructor(inst, type, t) {
    this.service = inst.service
    this['profile.source'] = inst.source ?? 'datadog'
    this['profile.runtime'] = inst.runtime
    this['profile.type'] = type
    this['host.name'] = inst.host
    this.version = VERSION
    this['profile.unit'] = PROFILE_TYPES[type].unit
    this['profile.duration_ns'] = CAPTURE_SEC * 1e9
    Object.defineProperty(this, 'capture', { value: { inst, t } })
  }

  get profile() { return profileOf(this.capture.inst, this['profile.type'], this.capture.t) }

  get trace_id() { return traceIdOf(this.profile) }

  get sample_count() { return sampleCountOf(this.profile) }

  get 'profile.value'() { return this.profile.total }

  get 'profile.pprof_size'() { return fileSizeOf(this.profile) }

  /**
   * The total over the capture an hour earlier's, or null when there was none.
   * Off the two totals alone: sorting by it asks every row of the range, and a
   * month of them is too many profiles to build.
   */
  get change() {
    const { inst, t } = this.capture
    const type = this['profile.type']
    const earlier = startNear(inst, t - HOUR_SEC)
    const before = earlier == null ? 0 : totalOf(inst, type, earlier)
    return before > 0 ? totalOf(inst, type, t) / before : null
  }
}
for (const field of ['profile', 'trace_id', 'sample_count', 'profile.value', 'profile.pprof_size', 'change']) {
  const { get } = Object.getOwnPropertyDescriptor(RowTags.prototype, field)
  Object.defineProperty(RowTags.prototype, field, {
    get() {
      const value = get.call(this)
      Object.defineProperty(this, field, { value })
      return value
    },
  })
}

// The row the explorer lists; `id`, `dateStr` and `timeStr` are read for the
// rows on screen only.
class Row {
  constructor(inst, type, t) {
    this.time = new Date(t * 1000)
    this.service = inst.service
    this.tags = new RowTags(inst, type, t)
  }

  get id() { return this.tags.profile.id }

  get dateStr() { return `${this.time.getFullYear()}-${pad2(this.time.getMonth() + 1)}-${pad2(this.time.getDate())}` }

  get timeStr() { return `${pad2(this.time.getHours())}:${pad2(this.time.getMinutes())}:${pad2(this.time.getSeconds())}` }
}

// One list per window object, which the page keeps while the range does not move.
const rowLists = new WeakMap()

/** The window's profiles, newest first: every one whose capture started in it. */
export function profileRowsForWindow(win) {
  if (!rowLists.has(win)) {
    const captures = INSTANCES.flatMap((inst, i) => capturesOf(inst, win.start, win.end).map(t => ({ inst, i, t })))
    captures.sort((a, b) => b.t - a.t || a.i - b.i)
    rowLists.set(win, captures.flatMap(({ inst, t }) => typesOf(inst).map(type => new Row(inst, type, t))))
  }
  return rowLists.get(win)
}

/** How many profiles of each type started in each of the window's buckets. */
export function profileVolumeForWindow(win) {
  const out = win.buckets.map(b => ({ ...b, x: b.ms, ...Object.fromEntries(TYPE_IDS.map(ty => [ty, 0])), total: 0 }))
  for (const row of profileRowsForWindow(win)) {
    const bucket = out[bucketIndexOf(win, row.time.getTime())]
    if (!bucket) continue
    bucket[row.tags['profile.type']] += 1
    bucket.total += 1
  }
  return out
}

/* ---------- traces ---------- */

// The endpoint a payment capture's trace is a request of: the one production's
// agent would most often catch, being most of the service's time.
const TRACED_ENDPOINT = 'POST /v1/payments/:id/capture'
// How many of a capture's requests to look through: all of them.
const EVERY_REQUEST = 4000
let tracedModel = null
const traced = () => (tracedModel ??= endpointModel(PAYMENT, TRACED_ENDPOINT))

// Only a minute's slowest tail can hold a host's slowest request, and it is a
// small part of the requests there are to draw.
function tailNs(t) {
  let low = Infinity
  for (let k = -1; k < 6; k++) low = Math.min(low, sampleAt(traced().p90, minuteInstant(t + k * 60)))
  return low * 0.95e6
}

function slowestOn(host, t, loNs) {
  let best = null
  for (const r of requestSample(traced(), { start: t, end: t + CAPTURE_SEC }, { loNs }, EVERY_REQUEST)) {
    if ((!best || r.durationNs > best.durationNs) && requestHost(r.traceId) === host) best = r
  }
  return best?.traceId ?? null
}

const captureKey = (inst, t) => `${inst.seed}:${t}`

// The other services' traces are the seeded ones: the slowest of the reference
// hour in each capture. An older seeded id does not lead back to the trace it was
// read from, so an earlier capture carries none.
let seededIds = null
function seededTraces() {
  if (seededIds) return seededIds
  const slowest = new Map()
  for (const r of spanRows) {
    const inst = r.spanKind === 'server' && INSTANCES.find(i => i.service === r.service && !i.runs)
    const sec = r.time.getTime() / 1000
    const t = inst && sec >= BASE_SEC - HOUR_SEC ? captureCovering(inst, sec) : null
    if (t == null) continue
    const key = captureKey(inst, t)
    if (!(slowest.get(key)?.ns >= r.durationNs)) slowest.set(key, { id: r.traceId, ns: r.durationNs })
  }
  seededIds = new Map([...slowest].map(([key, v]) => [key, v.id]))
  return seededIds
}

// A trace id is recorded with CPU and wall samples only.
const carriesTrace = ({ type }) => LABELLED.has(type)
const foundTraces = new Map()

/** The trace a profile carries, one slow request that ran in it, or ''. Worked out once per capture. */
export function traceIdOf(profile) {
  if (!carriesTrace(profile)) return ''
  const { inst, startSec: t } = profile
  const key = captureKey(inst, t)
  if (!inst.runs) return seededTraces().get(key) ?? ''
  if (!foundTraces.has(key)) foundTraces.set(key, slowestOn(inst.host, t, tailNs(t)) ?? slowestOn(inst.host, t, 0) ?? '')
  return foundTraces.get(key)
}

/** The same without working anything out: '' for a profile that carries none, null for one nobody has asked for yet. */
export function knownTraceId(row) {
  const { capture: { inst, t }, 'profile.type': type } = row.tags
  if (!carriesTrace({ type })) return ''
  const key = captureKey(inst, t)
  return inst.runs ? foundTraces.get(key) ?? null : seededTraces().get(key) ?? ''
}

/**
 * Works out the captures these trace ids can belong to, and no others: a request's
 * id says when it ran and on which host, which is one capture.
 */
export function lookUpTraces(ids) {
  for (const id of ids) {
    const ref = decodeRequestId(id)
    if (ref?.serviceId !== PAYMENT || ref.endpoint !== TRACED_ENDPOINT) continue
    const inst = instanceOn(PAYMENT, requestHost(id))
    const t = inst ? captureCovering(inst, ref.timeMs / 1000) : null
    if (t != null) traceIdOf(profileOf(inst, 'cpu', t))
  }
}

/** Works out every trace of a window, one capture per step, for a caller that has other things to do between them. */
export function* fillTraceIds(win) {
  for (const inst of INSTANCES) {
    if (!inst.runs) continue
    for (const t of capturesOf(inst, win.start, win.end)) yield traceIdOf(profileOf(inst, 'cpu', t))
  }
}

/* ---------- a profile cut down to one trace ---------- */

const endOf = span => span.start + span.duration
const layerOf = (span) => {
  const system = span.tags?.['db.system']
  if (!system) return 'http'
  return system === 'redis' || system === 'postgresql' ? system : 'mysql'
}

// Where a server span's time went, in ms by Latency Drilldown layer: the call
// that was open at each instant, the shortest when several were, and the
// service's own work when none was.
function layersOf(trace, span) {
  const calls = trace.spans.filter(s => s.service === span.service && s.kind === 'client' && s.start < endOf(span) && endOf(s) > span.start)
  const edges = [...new Set([span.start, endOf(span), ...calls.flatMap(c => [c.start, endOf(c)])])]
    .filter(x => x >= span.start && x <= endOf(span)).sort((a, b) => a - b)
  const out = { app: 0, redis: 0, mysql: 0, postgresql: 0, http: 0 }
  for (let i = 1; i < edges.length; i++) {
    const [from, to] = [edges[i - 1], edges[i]]
    const open = calls.filter(c => c.start <= from && endOf(c) >= to).sort((a, b) => a.duration - b.duration)[0]
    out[open ? layerOf(open) : 'app'] += to - from
  }
  return out
}

// A seeded trace can name a route the catalogue does not list: it counts as the
// service's first endpoint of the same verb.
function endpointFor(service, name) {
  const known = [...new Set(stacksOf(service).map(s => s.ep).filter(Boolean))]
  const verb = `${name.split(' ')[0]} `
  return known.includes(name) ? name : known.find(e => e.startsWith(verb)) ?? known[0]
}

const SAMPLE_MS = 10
// The part of a request's own time it is on the CPU for; the rest it is waiting
// to be scheduled, or on a lock too short to name.
const ON_CPU = 0.55

// The samples one server span left in a cpu or wall profile, per stack.
function spanSamples({ inst, type, startSec }, trace, span) {
  const stacks = stacksOf(inst.service)
  const endpoint = endpointFor(inst.service, span.name)
  const weights = weightsOf(inst, type, startSec)
  const only = keep => weights.map((v, i) => (stacks[i].ep === endpoint && keep(stacks[i]) ? v : 0))
  const layers = layersOf(trace, span)
  if (type === 'cpu') return largestRemainder(only(() => true), Math.floor((layers.app * ON_CPU) / SAMPLE_MS))
  const names = Object.keys(layers)
  const shared = largestRemainder(names.map(n => layers[n]), Math.floor(span.duration / SAMPLE_MS))
  const out = weights.map(() => 0)
  names.forEach((layer, k) => {
    // An endpoint whose stacks never call that system did the work itself.
    let list = only(s => s.layer === layer)
    if (!list.some(v => v > 0)) list = only(s => s.layer === 'app')
    if (!list.some(v => v > 0)) list = only(() => true)
    largestRemainder(list, shared[k]).forEach((v, i) => { out[i] += v })
  })
  return out
}

const overlaps = (profile, span) => {
  const from = span.startTime.getTime()
  return from < profile.endMs && from + span.duration > profile.startMs
}

/** The service's own server spans of a trace that ran in a profile's five minutes. */
const spansIn = (profile, trace) => trace.spans.filter(s => s.service === profile.service && s.kind === 'server' && overlaps(profile, s))

function traceLeaves(profile, traceId) {
  const trace = resolveTrace(traceId)
  const out = stacksOf(profile.service).map(() => 0)
  if (!trace || !carriesTrace(profile)) return out
  for (const span of spansIn(profile, trace)) spanSamples(profile, trace, span).forEach((v, i) => { out[i] += v * SAMPLE_NS })
  return out
}

/** Whether a profile can be cut down to one trace: only samples taken by thread carry its id. */
export const narrowsToTrace = carriesTrace

/** A trace as a profile sees it: `{ name, durationMs }` of the service's own part of it, or null when it did not run then. */
export function traceInProfile(profile, traceId) {
  const trace = resolveTrace(traceId)
  const own = trace ? spansIn(profile, trace) : []
  if (!own.length) return null
  return { name: own[0].name, durationMs: own.reduce((s, x) => s + x.duration, 0) }
}

// The host a service ran a trace on: the one its span names, when that is a host
// of the service that was up then, whether its profile of that moment was kept
// or not; else one that has one, picked by the trace's own id.
function hostOfTrace(service, trace, sec) {
  const named = trace.spans.find(s => s.service === service && s.kind === 'server')?.tags?.['host.name']
  const own = instanceOn(service, named)
  if (own && runsOf(own).some(r => r.from <= sec && (r.running || sec < r.to))) return own
  const all = INSTANCES.filter(i => i.service === service)
  const kept = all.filter(i => captureCovering(i, sec) != null)
  const list = kept.length ? kept : all
  return list[fnv1a(trace.traceId) % list.length]
}
const uploadOf = (inst, sec) => {
  const from = capturesOf(inst, BASE_SEC - 2 * CAPTURE_SEC - UPLOAD_SEC, BASE_SEC).at(-1)
  const recording = from == null ? runsOf(inst).at(-1).from : from + CAPTURE_SEC
  return sec >= recording ? recording + CAPTURE_SEC + UPLOAD_SEC : null
}

const within = (outer, inner) => {
  for (let s = inner; s; s = outer.byId[s.parentId]) if (s === outer.span) return true
  return false
}

/**
 * The profiles that were being recorded while a trace ran (DESIGN 3.8):
 *   rows        `[{ profile, samples, inTrace }]`, services in the waterfall's
 *               order, the types that can be cut down to the trace first.
 *               `samples` is then the trace's own, and otherwise the profile's
 *   pending     `[{ service, uploadMs }]`, services whose profile of that moment
 *               is still being recorded
 *   lost        `[{ service, host, reason, … }]`, services whose process has no
 *               profile of that moment, with whyNoCapture's reason
 *   unprofiled  the services in the trace that run no profiler
 * With `spanId`, only the services one of whose own server spans that span ran
 * in, and that server span's samples.
 */
export function profilesForTrace(trace, spanId = null) {
  const rows = []
  const pending = []
  const lost = []
  const unprofiled = []
  const picked = spanId ? trace.byId[spanId] : null
  for (const service of trace.services) {
    const own = trace.spans.filter(s => s.service === service && s.kind === 'server')
    const around = picked ? own.filter(span => within({ span, byId: trace.byId }, picked)) : own
    if (picked && !around.length) continue
    if (!STACKS[service]) { unprofiled.push(service); continue }
    // The service's own start, not the trace's: the two can fall either side of
    // the end of a capture.
    const sec = (own[0] ?? trace.spans.find(s => s.service === service)).startTime.getTime() / 1000
    const inst = hostOfTrace(service, trace, sec)
    const t = captureCovering(inst, sec)
    if (t == null) {
      const upload = uploadOf(inst, sec)
      if (upload != null) pending.push({ service, uploadMs: upload * 1000 })
      else lost.push({ service, host: inst.host, ...whyNone(inst, sec, 0) })
      continue
    }
    // The nearest server span is the one the picked span did its work for.
    const counted = picked ? around.slice(-1) : around
    for (const type of [...typesOf(inst)].sort((a, b) => LABELLED.has(b) - LABELLED.has(a) || (b === 'wall_time') - (a === 'wall_time'))) {
      const profile = profileOf(inst, type, t)
      const inTrace = carriesTrace(profile) && counted.length > 0
      const samples = inTrace
        ? counted.filter(s => overlaps(profile, s)).reduce((sum, s) => sum + spanSamples(profile, trace, s).reduce((a, v) => a + v, 0), 0)
        : sampleCountOf(profile)
      rows.push({ profile, samples, inTrace })
    }
  }
  return { rows, pending, lost, unprofiled }
}
