// What Infrastructure's Kafka and Nginx pages draw (docs/infra/DESIGN-kafka-nginx.md 5).
//
// Neither source is on the path of the payment-service incident, so neither
// moves with it: they are two of the places a reader checks and rules out.
// Everything here is a function of the window alone. The page's own window, a
// Compare's earlier one and the period before behind a figure's hover text are
// the same function asked three times.

import { noiseAt, pinToReference, sampleAt, windowMean, windowSeries } from './timeWindow'

const MIN = 60

const to2 = v => Math.round(v * 100) / 100
// A row in the shape windowSeries gives, for a reading worked out here.
const row = (b, value) => ({ m: b.m, t: b.t, label: b.label, exactTime: b.exactTime, value })
const sum = list => list.reduce((a, v) => a + v, 0)
// These three are shared with the other message systems (data/messageQueues.js),
// so a cluster is its queues added up in one way for all of them.
// A window with nothing past in it has no reading, which is not a zero.
export const total = figures => (figures.some(v => v == null) ? null : sum(figures))
export const stack = series => series[0].map((r, i) => ({
  ...r,
  value: r.value == null ? null : to2(sum(series.map(s => s[i].value))),
}))

/* ============ Kafka ============ */

// Lag has to follow from what was written and what was read, and three
// independent noisy lines would not add up. So Kafka is played out minute by
// minute: the producer writes ten messages to each topic in most minutes and
// none in the rest, and a group either reads all that is waiting or sits the
// minute out. Every minute then holds lag(k) = lag(k - 1) + in(k) - out(k).
//
// A minute is `k`, counted from the one now is in (0, then -1, -2 back in
// time) rather than from the epoch, so Last 1 hour reads the same whenever the
// page is opened.
const PRODUCER = { every: 4, seed: 4101 }
const BATCH = 10

// The names, the one broker, the one partition a topic and the one group a
// topic are production's. A group's `every` and `seed` say which minutes it
// sits out.
const CLUSTERS = [
  {
    cluster: 'my-kafka-cluster',
    brokers: 1,
    topics: [
      { topic: 'test-topic', partitions: 1 },
      { topic: 'test-topic-2', partitions: 1 },
    ],
    groups: [
      { group: 'kafka-producer-consumer-group', topic: 'test-topic', every: 3, seed: 4120 },
      { group: 'kafka-producer-consumer-group-2', topic: 'test-topic-2', every: 2, seed: 4124 },
    ],
  },
]

const mod = (k, n) => ((k % n) + n) % n

// One seeded minute of each block of `every` is skipped, so a skip never
// strays far from the last one and the lag it leaves is always read soon after.
const skips = ({ every, seed }, k) => Math.floor(noiseAt(seed, Math.floor(k / every)) * every) === mod(k, every)

const written = k => (skips(PRODUCER, k) ? 0 : BATCH)

// What a group had still to read as minute `k` ended: all that was written
// since the last minute it read in.
function lagAt(g, k) {
  let lag = 0
  for (let j = k; skips(g, j); j--) lag += written(j)
  return lag
}

const consumedAt = (g, k) => (skips(g, k) ? 0 : written(k) + lagAt(g, k - 1))

// The consumer connects, reads and leaves, so the once-a-minute sample that
// counts members seldom finds one, though the group reads in most minutes.
const MEMBER_SEEN = 0.08
const membersAt = (g, k) => (!skips(g, k) && noiseAt(g.seed + 1000, k) < MEMBER_SEEN ? 1 : 0)

/**
 * A reading that is known for every minute, over a window: a row per bucket
 * holding the mean of the minutes in it, and the mean of the whole window.
 *
 * A minute counts by how much of it is inside the bucket, and the bucket that
 * holds now counts only what has passed, so Today's last point is made of
 * minutes that have happened, as previousWindow's are.
 */
export function minutely(win, at) {
  const now = Math.floor(win.nowSec / MIN)
  let all = 0
  let minutes = 0
  const series = win.buckets.map(b => {
    if (b.future) return row(b, null)
    const from = b.t / MIN - now
    const to = from + Math.min(b.durMin, (win.nowSec - b.t) / MIN)
    let held = 0
    for (let k = Math.floor(from); k < to; k++) held += at(k) * (Math.min(to, k + 1) - Math.max(from, k))
    all += held
    minutes += to - from
    return row(b, to2(held / (to - from)))
  })
  return { mean: minutes > 0 ? all / minutes : null, series }
}

/**
 * The Kafka clusters over a window: each one's figures, the same readings as
 * series, and its topics and consumer groups with theirs. A cluster's messages
 * and lag are the sums of its topics' and its groups', in every bucket and in
 * the figure, so a total on the cluster's page is the number its row prints.
 */
export function kafkaForWindow(win) {
  return CLUSTERS.map(c => {
    const count = n => minutely(win, () => n)
    const topics = c.topics.map(t => {
      const partitions = count(t.partitions)
      const msgsIn = minutely(win, written)
      return {
        topic: t.topic,
        partitions: partitions.mean,
        msgsIn: msgsIn.mean,
        series: { partitions: partitions.series, msgsIn: msgsIn.series },
      }
    })
    const groups = c.groups.map(g => {
      const lag = minutely(win, k => lagAt(g, k))
      const consumed = minutely(win, k => consumedAt(g, k))
      const members = minutely(win, k => membersAt(g, k))
      return {
        group: g.group,
        topic: g.topic,
        lag: lag.mean,
        consumed: consumed.mean,
        members: members.mean,
        series: { lag: lag.series, consumed: consumed.series, members: members.series },
      }
    })
    const brokers = count(c.brokers)
    const topicCount = count(topics.length)
    return {
      cluster: c.cluster,
      brokers: brokers.mean,
      topicCount: topicCount.mean,
      groupCount: count(groups.length).mean,
      msgsIn: total(topics.map(t => t.msgsIn)),
      lag: total(groups.map(g => g.lag)),
      series: {
        brokers: brokers.series,
        topics: topicCount.series,
        msgsIn: stack(topics.map(t => t.series.msgsIn)),
        lag: stack(groups.map(g => g.series.lag)),
      },
      topics,
      groups,
    }
  })
}

/* ============ Nginx ============ */

// A rate or a level that follows the day's traffic and nothing else, as the
// MySQL and Host series do, pinned to read `v` over the last hour.
const steady = (v, seed) => pinToReference({ baseline: v, peak: 1, noise: 0.35, seed, diurnal: true }, windowMean, v)

// stub_status always counts the request that is asking it as one being
// written. The floor is applied to the rows rather than to the profile,
// because pinToReference leaves a profile that has one alone.
const WRITING = 1.3
const writing = seed => pinToReference({ baseline: WRITING, peak: 1, noise: 0.4, seed }, windowMean, WRITING)

const NGINX_HOSTS = [
  { host: 'ip-10-0-130-150', requests: 208.7, connections: 62.8, accepted: 181.9, seed: 4210 },
  { host: 'ip-10-0-142-133', requests: 206.2, connections: 64.1, accepted: 182.3, seed: 4220 },
  { host: 'ip-10-0-143-40', requests: 207.5, connections: 66.3, accepted: 184.2, seed: 4230 },
].map(h => ({
  host: h.host,
  requests: steady(h.requests, h.seed),
  connections: steady(h.connections, h.seed + 1),
  accepted: steady(h.accepted, h.seed + 2),
  writing: writing(h.seed + 3),
}))

/**
 * The Nginx hosts over a window. A host's connections come apart into the three
 * states stub_status reports, which add back up to them in every bucket. None
 * is dropped and none is caught being read, as in production.
 */
export function nginxForWindow(win) {
  const seen = win.pastBuckets.length > 0
  const mean = profile => (seen ? windowMean(win, profile) : null)
  const none = win.buckets.map(b => row(b, b.future ? null : 0))
  return NGINX_HOSTS.map(h => {
    const busy = win.buckets.map(b => (b.future ? null : Math.max(1, to2(sampleAt(h.writing, b)))))
    return {
      host: h.host,
      requests: mean(h.requests),
      connections: mean(h.connections),
      accepted: mean(h.accepted),
      dropped: seen ? 0 : null,
      series: {
        requests: windowSeries(win, h.requests),
        waiting: windowSeries(win, h.connections).map((r, i) => (
          r.value == null ? r : { ...r, value: to2(r.value - busy[i]) }
        )),
        writing: win.buckets.map((b, i) => row(b, busy[i])),
        reading: none,
        accepted: windowSeries(win, h.accepted),
        dropped: none,
      },
    }
  })
}
