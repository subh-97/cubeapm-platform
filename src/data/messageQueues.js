// What Infrastructure's RabbitMQ, Amazon MQ, Amazon MSK and Queues pages draw
// (docs/infra/DESIGN-queues.md).
//
// The names are ours: production has these pages and no data on them. They say
// what is in the queue and nothing about who sends or reads it, because no other
// page here has a producer or a consumer. Like Kafka, none of them is on the
// path of the payment-service incident, so none moves with it: they follow the
// day's traffic and are places a reader checks and rules out.

import { kafkaForWindow, minutely, stack, total } from './kafkaNginx'
import { noiseAt, sampleAt } from './timeWindow'

const MIN = 60
const HOUR_MIN = 60
const to2 = v => Math.round(v * 100) / 100

/* ============ One minute ============ */

// Played out minute by minute, as Kafka's is (kafkaNginx.js), and counted back
// from now in the same way: `k` is 0 for the minute now is in, then -1, -2.
// A queue is given what arrives, what it drops and how much waits as each
// minute ends, all whole messages; what was acknowledged is what is left. So
// every minute holds waits(k) = waits(k - 1) + in(k) - acked(k) - dropped(k),
// and a bucket or a window, being those minutes added up, holds it too.

const DAY_WAVE = { baseline: 1, peak: 1, diurnal: true }
const waveAt = ms => sampleAt(DAY_WAVE, { ms, w: 0 })

// How busy minute `k` was beside the last hour. The last hour itself is level,
// so Last 1 hour reads the same whenever the page is opened; before it, the day
// is the one every other page follows. Kept per minute, because each queue asks
// for the same ones.
let day = { now: null, at: [] }
function trafficAt(now, k) {
  if (k >= -HOUR_MIN) return 1
  if (day.now !== now) day = { now, at: [] }
  const ago = -k
  day.at[ago] ??= waveAt((now + k + HOUR_MIN) * MIN * 1000) / waveAt(now * MIN * 1000)
  return day.at[ago]
}

// Noise that wanders rather than jumps, 0 to 1: a queue's length is where the
// last minute left it, give or take. It moves between a seeded level every
// WANDER minutes and the next.
const WANDER = 8
function wanderAt(seed, k) {
  const block = Math.floor(k / WANDER)
  const f = k / WANDER - block
  const from = noiseAt(seed, block)
  return from + (noiseAt(seed, block + 1) - from) * f * f * (3 - 2 * f)
}

/**
 * A queue, or a topic, as functions of the minute.
 *
 *   rate     messages a minute over the last hour, give or take
 *   spread   how far one minute's arrivals stray from that, end to end
 *   drops    the share of minutes that drop a message
 */
function arrivals({ rate, spread = 0.4, drops = 0, seed }, now) {
  const msgsIn = k => Math.round(rate * trafficAt(now, k) * (1 + (noiseAt(seed, k) - 0.5) * spread))
  const dropped = k => (noiseAt(seed + 1, k) < drops ? 1 : 0)
  return { msgsIn, dropped }
}

/**
 * What waits for one reader of it, and so what that reader got through.
 *
 *   waiting  messages waiting over the last hour, give or take
 *   sway     how far that wanders over a few minutes, end to end
 */
function reading({ waiting, sway = 0.7, seed }, { msgsIn, dropped }, now) {
  const lag = k => Math.round(waiting * trafficAt(now, k) * (1 + (wanderAt(seed, k) - 0.5) * sway + (noiseAt(seed + 1, k) - 0.5) * sway / 2))
  const acked = k => msgsIn(k) - dropped(k) - (lag(k) - lag(k - 1))
  return { lag, acked }
}

// A machine's own reading: level, or partly following the traffic (`follows`,
// the share of it that does).
const gauge = ({ v, spread = 0.02, follows = 0, seed }, now) => k => (
  v * (1 + follows * (trafficAt(now, k) - 1)) * (1 + (noiseAt(seed, k) - 0.5) * spread)
)
const percent = (spec, now) => {
  const at = gauge(spec, now)
  return k => Math.max(0, Math.min(100, at(k)))
}
const constant = n => () => n

/* ============ A window of minutes ============ */

const nowOf = win => Math.floor(win.nowSec / MIN)

// Readings over a window, each as its figure and, under `series`, its rows.
function over(win, readings) {
  const out = { series: {} }
  for (const [key, at] of Object.entries(readings)) {
    const { mean, series } = minutely(win, at)
    out[key] = mean
    out.series[key] = series
  }
  return out
}

// The same readings of several things as one: their sum, in the figure and in
// every bucket. So a total printed on one page is the list under it on another.
function together(parts, keys) {
  const out = { series: {} }
  for (const key of keys) {
    out[key] = total(parts.map(p => p[key]))
    out.series[key] = stack(parts.map(p => p.series[key]))
  }
  return out
}

/* ============ RabbitMQ and Amazon MQ ============ */

// invoice-render has the most waiting: two consumers and slow work. It is
// level, so it is a queue to look at and not one that is falling behind.
const RABBIT_CLUSTERS = [
  {
    name: 'rabbitmq-prod',
    nodes: 3,
    queues: [
      { name: 'email-outbox', rate: 62, waiting: 7, consumers: 4, seed: 5110 },
      { name: 'invoice-render', rate: 12, waiting: 44, sway: 0.2, consumers: 2, seed: 5120 },
      { name: 'image-resize', rate: 26, waiting: 5, consumers: 3, seed: 5130 },
      { name: 'audit-events', rate: 48, waiting: 3, consumers: 2, seed: 5140 },
      // The only queue that gives up on a message: after its last retry.
      { name: 'webhook-retries', rate: 19, waiting: 11, consumers: 2, drops: 0.25, seed: 5150 },
    ],
  },
]

const GB = 1e9
const AMAZON_MQ_BROKERS = [
  {
    name: 'notifications-mq',
    nodes: 1,
    connections: 14,
    cpu: { v: 11.4, spread: 0.3, follows: 0.6, seed: 5210 },
    memory: { v: 1.42 * GB, spread: 0.05, follows: 0.1, seed: 5211 },
    diskFree: { v: 171.3 * GB, spread: 0.004, seed: 5212 },
    queues: [
      { name: 'push-outbox', rate: 52, waiting: 5, consumers: 3, seed: 5220 },
      { name: 'in-app-outbox', rate: 23, waiting: 4, consumers: 2, seed: 5230 },
      { name: 'digest-outbox', rate: 11, waiting: 9, sway: 0.5, consumers: 1, seed: 5240 },
    ],
  },
]

const QUEUE_READINGS = ['msgsIn', 'acked', 'dropped', 'lag', 'consumers']

function queueOver(win, q) {
  const now = nowOf(win)
  const { msgsIn, dropped } = arrivals(q, now)
  const { lag, acked } = reading({ ...q, seed: q.seed + 5 }, { msgsIn, dropped }, now)
  return { name: q.name, ...over(win, { msgsIn, acked, dropped, lag, consumers: constant(q.consumers) }) }
}

// A cluster of queues: its own readings, its queues, and theirs added up.
function clusterOver(win, c, own) {
  const items = c.queues.map(q => queueOver(win, q))
  const mine = over(win, { nodes: constant(c.nodes), itemCount: constant(items.length), ...own })
  const summed = together(items, QUEUE_READINGS)
  return { name: c.name, ...mine, ...summed, series: { ...mine.series, ...summed.series }, items }
}

/** The RabbitMQ clusters over a window, each with its queues under `items`. */
export const rabbitForWindow = win => RABBIT_CLUSTERS.map(c => clusterOver(win, c))

/** The Amazon MQ brokers over a window, as RabbitMQ's clusters, with the broker's own machine. */
export function amazonMqForWindow(win) {
  const now = nowOf(win)
  return AMAZON_MQ_BROKERS.map(b => clusterOver(win, b, {
    connections: constant(b.connections),
    cpu: percent(b.cpu, now),
    memory: gauge(b.memory, now),
    diskFree: gauge(b.diskFree, now),
  }))
}

/* ============ Amazon MSK ============ */

// `leads` is how many of a topic's partitions each broker leads, in the
// brokers' order: what a broker carries is its part of every topic. `bytes` is
// the size of a message. page-events has two readers, so it leaves the cluster
// twice.
const MSK_CLUSTERS = [
  {
    name: 'events-msk',
    brokers: [
      { name: 'b-1', cpu: { v: 21.6, spread: 0.24, follows: 0.6, seed: 5310 }, memory: { v: 61.8, seed: 5311 }, disk: { v: 43.2, spread: 0.004, seed: 5312 } },
      { name: 'b-2', cpu: { v: 18.9, spread: 0.24, follows: 0.6, seed: 5320 }, memory: { v: 58.4, seed: 5321 }, disk: { v: 41.5, spread: 0.004, seed: 5322 } },
      { name: 'b-3', cpu: { v: 16.2, spread: 0.24, follows: 0.6, seed: 5330 }, memory: { v: 55.1, seed: 5331 }, disk: { v: 39.6, spread: 0.004, seed: 5332 } },
    ],
    topics: [
      { name: 'page-events', leads: [3, 3, 2], bytes: 2400, rate: 132, spread: 0.3, seed: 5340 },
      { name: 'search-queries', leads: [2, 2, 2], bytes: 640, rate: 58, seed: 5350 },
      { name: 'price-updates', leads: [2, 1, 1], bytes: 910, rate: 34, seed: 5360 },
      { name: 'export-jobs', leads: [1, 1, 1], bytes: 5200, rate: 16, seed: 5370 },
    ],
    groups: [
      { group: 'analytics-loader', item: 'page-events', waiting: 13, seed: 5410 },
      { group: 'warehouse-export', item: 'page-events', waiting: 9, seed: 5420 },
      { group: 'search-ranking', item: 'search-queries', waiting: 5, seed: 5430 },
      { group: 'price-cache', item: 'price-updates', waiting: 3, seed: 5440 },
      { group: 'warehouse-export', item: 'export-jobs', waiting: 4, seed: 5450 },
    ],
  },
]

const sumOf = list => list.reduce((a, v) => a + v, 0)
const share = topic => topic.leads.map(n => n / sumOf(topic.leads))

// How long a group needs for what is waiting, at the rate it is reading: the
// two readings beside each other, so the three can be checked against one
// another. Nothing read and something waiting has no answer.
const secondsToRead = (lag, consumed) => (
  lag == null ? null : lag === 0 ? 0 : consumed > 0 ? to2((lag / consumed) * MIN) : null
)

function mskOver(win, c) {
  const now = nowOf(win)
  const flow = new Map(c.topics.map(t => [t.name, arrivals(t, now)]))
  const readers = c.groups.map(g => ({ ...g, ...reading(g, flow.get(g.item), now) }))
  // A minute's bytes of a topic, in and out of the cluster, a second.
  const bytesIn = c.topics.map(t => k => (flow.get(t.name).msgsIn(k) * t.bytes) / MIN)
  const bytesOut = c.topics.map(t => {
    const mine = readers.filter(g => g.item === t.name)
    return k => (sumOf(mine.map(g => g.acked(k))) * t.bytes) / MIN
  })

  const groups = readers.map(g => {
    const read = over(win, { lag: g.lag, consumed: g.acked })
    return {
      name: g.group,
      item: g.item,
      ...read,
      lagTime: secondsToRead(read.lag, read.consumed),
      series: {
        ...read.series,
        lagTime: read.series.lag.map((r, i) => ({ ...r, value: secondsToRead(r.value, read.series.consumed[i].value) })),
      },
    }
  })
  const items = c.topics.map((t, i) => {
    const mine = groups.filter(g => g.item === t.name)
    const own = over(win, {
      msgsIn: flow.get(t.name).msgsIn,
      partitions: constant(sumOf(t.leads)),
      netIn: bytesIn[i],
      netOut: bytesOut[i],
    })
    const waits = together(mine, ['lag'])
    return { name: t.name, ...own, ...waits, series: { ...own.series, ...waits.series }, groups: mine }
  })
  const shares = c.topics.map(share)
  const brokers = c.brokers.map((b, bi) => ({
    name: b.name,
    ...over(win, {
      netIn: k => sumOf(bytesIn.map((at, i) => at(k) * shares[i][bi])),
      netOut: k => sumOf(bytesOut.map((at, i) => at(k) * shares[i][bi])),
      cpu: percent(b.cpu, now),
      memory: percent(b.memory, now),
      disk: percent(b.disk, now),
    }),
  }))
  const mine = over(win, {
    nodes: constant(brokers.length),
    itemCount: constant(items.length),
    groupCount: constant(new Set(groups.map(g => g.name)).size),
    controllers: constant(1),
    underReplicated: constant(0),
    offline: constant(0),
  })
  const summed = together(items, ['msgsIn', 'lag', 'partitions', 'netIn', 'netOut'])
  const mean = key => {
    const all = total(brokers.map(b => b[key]))
    return all == null ? null : all / brokers.length
  }
  return {
    name: c.name,
    ...mine,
    ...summed,
    // The brokers' average: a share of three equal machines.
    cpu: mean('cpu'),
    memory: mean('memory'),
    disk: mean('disk'),
    series: { ...mine.series, ...summed.series },
    items,
    groups,
    brokers,
  }
}

/** The Amazon MSK clusters over a window, each with its topics (`items`), consumer groups and brokers. */
export const mskForWindow = win => MSK_CLUSTERS.map(c => mskOver(win, c))

/* ============ Every message system ============ */

const placeIn = (source, section, section2 = null) => ({ source, section, section2 })

// What each system is called, its id in the Infrastructure list, and its own
// words for what holds the messages and for who reads them: on Kafka a reader
// is a group, however many consumers are in it.
const KAFKA = { system: 'Kafka', source: 'kafka', itemNoun: 'topic', readerNoun: 'group' }
const RABBIT = { system: 'RabbitMQ', source: 'rabbit', itemNoun: 'queue', readerNoun: 'consumer' }
const AMAZON_MQ = { system: 'Amazon MQ', source: 'aws-amazonmq', itemNoun: 'queue', readerNoun: 'consumer' }
const MSK = { system: 'Amazon MSK', source: 'aws-msk', itemNoun: 'topic', readerNoun: 'group' }

// One cluster of any of them, in the words all four share.
const queueRow = (kind, c) => ({
  ...kind,
  name: c.name,
  nodes: c.nodes,
  itemCount: c.itemCount,
  readers: c.readers,
  msgsIn: c.msgsIn,
  lag: c.lag,
  series: { itemCount: c.series.itemCount, msgsIn: c.series.msgsIn, lag: c.series.lag },
  items: c.items.map(it => ({ name: it.name, lag: it.lag, series: { lag: it.series.lag }, place: placeIn(kind.source, c.name, it.name) })),
  place: placeIn(kind.source, c.name),
})

// Kafka's cluster in the shape of the others: what waits on a topic is what
// waits for each of its groups.
const asCluster = c => ({
  name: c.cluster,
  nodes: c.brokers,
  itemCount: c.topicCount,
  readers: c.groupCount,
  msgsIn: c.msgsIn,
  lag: c.lag,
  series: { itemCount: c.series.topics, msgsIn: c.series.msgsIn, lag: c.series.lag },
  items: c.topics.map(t => ({ name: t.topic, ...together(c.groups.filter(g => g.topic === t.topic), ['lag']) })),
})

/**
 * Every message system's clusters over a window, a row each, for the Queues
 * page. A row's figures and series are those of its own page, Kafka's
 * included, and none is worked out twice. `items` are its queues or topics with
 * what waits in each, which adds up to its lag; `place` is where a thing is
 * opened.
 */
export function queuesForWindow(win) {
  return [
    ...kafkaForWindow(win).map(c => queueRow(KAFKA, asCluster(c))),
    ...rabbitForWindow(win).map(c => queueRow(RABBIT, { ...c, readers: c.consumers })),
    ...amazonMqForWindow(win).map(c => queueRow(AMAZON_MQ, { ...c, readers: c.consumers })),
    ...mskForWindow(win).map(c => queueRow(MSK, { ...c, readers: c.groupCount })),
  ]
}
