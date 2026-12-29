// What the RabbitMQ, Amazon MQ, Amazon MSK and Queues pages draw: books that
// balance, clusters that are the sum of their queues, and one set of figures for
// a system wherever it is shown.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amazonMqForWindow, mskForWindow, queuesForWindow, rabbitForWindow } from './messageQueues'
import { kafkaForWindow } from './kafkaNginx'
import { previousWindow } from './errors'
import { resolveWindow, shiftWindow } from './timeWindow'
import { INFRA_SOURCES } from './observability'
import { canonicalUrl, infraUrl, parseRoute } from '@/utils/route'

const HOUR = 3600
const DAY = 24 * HOUR
const preset = (value, nowMs) => resolveWindow({ kind: 'preset', value }, nowMs)
const r2 = v => Math.round(v * 100) / 100
const near = (a, b, tol, at) => assert.ok(Math.abs(a - b) <= tol, `${at}: ${a} is not ${b} within ${tol}`)
const sum = list => list.reduce((a, v) => a + v, 0)

// Moments at no round minute, in two seasons, at a quiet hour and a busy one,
// and either side of midnight.
const MOMENTS = ['2026-01-05T00:00:30Z', '2026-06-18T11:59:59Z', '2026-09-30T18:31:00Z', '2026-12-28T23:07:12Z'].map(Date.parse)

// Everything with a `series` in what a page is given, named by its place in it.
function thingsIn(list, at) {
  return list.flatMap(x => [
    { at: `${at} › ${x.name}`, x },
    ...['items', 'groups', 'brokers'].flatMap(key => thingsIn((x[key] ?? []).filter(y => y.series), `${at} › ${x.name} › ${key}`)),
  ])
}
const everything = w => [
  ...thingsIn(rabbitForWindow(w), 'RabbitMQ'),
  ...thingsIn(amazonMqForWindow(w), 'Amazon MQ'),
  ...thingsIn(mskForWindow(w), 'Amazon MSK'),
  ...thingsIn(queuesForWindow(w), 'Queues'),
]

// What is read and what waits for it: a queue, whose consumers acknowledge what
// they take, and a topic's consumer group. `flow` is what came in, what was
// taken and what was dropped.
const readersIn = w => [
  ...[...rabbitForWindow(w), ...amazonMqForWindow(w)].flatMap(c => c.items.map(q => ({
    at: `${c.name} › ${q.name}`, lag: q.series.lag, msgsIn: q.series.msgsIn, taken: q.series.acked, dropped: q.series.dropped,
  }))),
  ...mskForWindow(w).flatMap(c => c.groups.map(g => ({
    at: `${c.name} › ${g.name} · ${g.item}`,
    lag: g.series.lag,
    msgsIn: c.items.find(t => t.name === g.item).series.msgsIn,
    taken: g.series.consumed,
    dropped: null,
  }))),
]

// Every reader's minutes over `hours`, oldest first, read as a run of Last 1
// hours, whose buckets are a minute each.
function minutesOf(nowMs, hours) {
  const hour = preset('1h', nowMs)
  const out = new Map()
  for (let back = hours - 1; back >= 0; back--) {
    for (const r of readersIn(back ? shiftWindow(hour, back * HOUR) : hour)) {
      if (!out.has(r.at)) out.set(r.at, [])
      r.lag.forEach((row, i) => out.get(r.at).push({
        t: row.t, lag: row.value, msgsIn: r.msgsIn[i].value, taken: r.taken[i].value, dropped: r.dropped?.[i].value ?? 0,
      }))
    }
  }
  return out
}
// Eight days: more than the longest window below reaches.
const HOURS = 8 * 24
const MINUTES = new Map(MOMENTS.map(nowMs => [nowMs, minutesOf(nowMs, HOURS)]))

test('Last 1 hour reads the same whenever a page is opened', () => {
  for (const nowMs of MOMENTS) {
    assert.deepEqual(
      queuesForWindow(preset('1h', nowMs)).map(c => [c.system, c.name, c.nodes, c.itemCount, c.readers, r2(c.msgsIn), r2(c.lag)]),
      [
        ['Kafka', 'my-kafka-cluster', 1, 2, 2, 15, 8.33],
        ['RabbitMQ', 'rabbitmq-prod', 3, 5, 13, 165.55, 71.05],
        ['Amazon MQ', 'notifications-mq', 1, 3, 6, 85.78, 17.78],
        ['Amazon MSK', 'events-msk', 3, 4, 4, 239.75, 34.57],
      ],
      new Date(nowMs).toISOString(),
    )
  }
})

test('in every minute what waits is what waited, and what came in, less what was read and what was dropped', () => {
  for (const [nowMs, readers] of MINUTES) {
    assert.equal(readers.size, 13)
    for (const [at, rows] of readers) {
      assert.equal(rows.length, HOURS * 60, at)
      rows.forEach((r, i) => {
        const when = `${at}, ${new Date(nowMs).toISOString()}, minute ${i}`
        for (const key of ['lag', 'msgsIn', 'taken', 'dropped']) assert.ok(Number.isInteger(r[key]) && r[key] >= 0, `${when}: ${key} ${r[key]}`)
        if (i > 0) assert.equal(r.lag, rows[i - 1].lag + r.msgsIn - r.taken - r.dropped, when)
      })
    }
  }
})

test('and so in every bucket of an hour, a day and a week, each of which is its minutes', () => {
  for (const [nowMs, readers] of MINUTES) {
    for (const value of ['1h', '24h', '7d']) {
      const w = preset(value, nowMs)
      for (const { at, ...series } of readersIn(w)) {
        const rows = readers.get(at)
        const byTime = new Map(rows.map((r, i) => [r.t, i]))
        w.buckets.forEach((b, i) => {
          if (b.future) return
          const when = `${at} over ${value}, bucket ${i}`
          const first = byTime.get(b.t)
          assert.ok(first > 0, `${when}: starts on a minute`)
          const held = rows.slice(first, first + Math.round(b.durMin))
          for (const key of ['lag', 'msgsIn', 'taken', 'dropped']) {
            if (series[key]) near(series[key][i].value, sum(held.map(r => r[key])) / held.length, 0.00501, `${when}: ${key}`)
          }
          const came = sum(held.map(r => r.msgsIn - r.taken - r.dropped))
          assert.equal(held.at(-1).lag, rows[first - 1].lag + came, `${when}: balances`)
        })
      }
    }
  }
})

test('nothing runs away: a level queue stays about as long, all week', () => {
  for (const readers of MINUTES.values()) {
    for (const [at, rows] of readers) {
      const daily = Array.from({ length: 8 }, (_, d) => sum(rows.slice(d * 1440, (d + 1) * 1440).map(r => r.lag)) / 1440)
      assert.ok(Math.max(...daily) < Math.min(...daily) * 1.25, `${at}: ${daily.map(r2).join(', ')}`)
    }
  }
})

test('a cluster is the sum of its queues, in the figure and in every bucket', () => {
  const adds = (whole, parts, keys, at) => {
    for (const key of keys) {
      near(whole[key], sum(parts.map(p => p[key])), 1e-9 * Math.max(1, whole[key]), `${at} ${key}`)
      whole.series[key].forEach((r, i) => {
        const each = parts.map(p => p.series[key][i].value)
        if (r.value == null) assert.ok(each.every(v => v == null), `${at} ${key} bucket ${i}`)
        else near(r.value, sum(each), 0.00501, `${at} ${key} bucket ${i}`)
      })
    }
  }
  for (const value of ['5m', '1h', '24h', '7d', 'today']) {
    const w = preset(value, MOMENTS[1])
    for (const c of [...rabbitForWindow(w), ...amazonMqForWindow(w)]) {
      adds(c, c.items, ['msgsIn', 'acked', 'dropped', 'lag', 'consumers'], `${c.name} over ${value}`)
      near(c.itemCount, c.items.length, 1e-9, `${c.name} over ${value}: queues`)
    }
    for (const c of mskForWindow(w)) {
      const at = `${c.name} over ${value}`
      adds(c, c.items, ['msgsIn', 'lag', 'partitions', 'netIn', 'netOut'], at)
      adds(c, c.groups, ['lag'], `${at}, by group`)
      for (const [key, n] of [['itemCount', c.items.length], ['nodes', c.brokers.length], ['groupCount', new Set(c.groups.map(g => g.name)).size]]) {
        near(c[key], n, 1e-9, `${at}: ${key}`)
      }
      // The same bytes, by broker: rounded once a broker, so near rather than to the digit.
      for (const key of ['netIn', 'netOut']) near(sum(c.brokers.map(b => b[key])), c[key], c[key] * 1e-9, `${at}: ${key} by broker`)
      for (const key of ['cpu', 'memory', 'disk']) near(c[key], sum(c.brokers.map(b => b[key])) / c.brokers.length, 1e-9, `${at}: ${key}`)
    }
    for (const c of queuesForWindow(w)) adds(c, c.items, ['lag'], `Queues › ${c.name} over ${value}`)
  }
})

test('a group\'s time estimate is its lag at the rate it is reading', () => {
  for (const c of mskForWindow(preset('1h', MOMENTS[2]))) {
    for (const g of c.groups) {
      near(g.lagTime, (g.lag / g.consumed) * 60, 0.006, g.name)
      g.series.lagTime.forEach((r, i) => {
        const [lag, consumed] = [g.series.lag[i].value, g.series.consumed[i].value]
        if (consumed > 0) near(r.value, (lag / consumed) * 60, 0.006, `${g.name} minute ${i}`)
      })
    }
  }
})

test('a percentage is one, at any hour of any window', () => {
  for (const nowMs of MOMENTS) {
    for (const value of ['5m', '1h', '24h', '7d']) {
      const w = preset(value, nowMs)
      const msk = mskForWindow(w)
      // An Amazon MQ broker's memory and disk are in bytes.
      const machines = [
        ...amazonMqForWindow(w).map(b => [b, ['cpu']]),
        ...[...msk, ...msk.flatMap(c => c.brokers)].map(b => [b, ['cpu', 'memory', 'disk']]),
      ]
      for (const [m, keys] of machines) {
        for (const key of keys) {
          for (const v of [m[key], ...(m.series[key] ?? []).map(r => r.value)]) assert.ok(v > 0 && v < 100, `${m.name} ${key} over ${value}: ${v}`)
        }
      }
    }
  }
})

test('nothing on these pages is in trouble, so none has a partition offline or a queue left behind', () => {
  for (const c of mskForWindow(preset('24h', MOMENTS[3]))) {
    near(c.controllers, 1, 1e-9, 'controllers')
    assert.deepEqual([c.underReplicated, c.offline], [0, 0])
  }
})

test('the Queues page gives each system the figures and the rows of its own page', () => {
  for (const value of ['1h', '24h', 'today']) {
    const w = preset(value, MOMENTS[0])
    const all = queuesForWindow(w)
    const rowsOf = source => all.filter(c => c.source === source)
    const [kafka] = kafkaForWindow(w)
    const [row] = rowsOf('kafka')
    assert.deepEqual(
      [row.name, row.nodes, row.itemCount, row.readers, row.msgsIn, row.lag],
      [kafka.cluster, kafka.brokers, kafka.topicCount, kafka.groupCount, kafka.msgsIn, kafka.lag],
    )
    assert.deepEqual(row.series, { itemCount: kafka.series.topics, msgsIn: kafka.series.msgsIn, lag: kafka.series.lag })
    assert.deepEqual(row.items.map(t => t.name), kafka.topics.map(t => t.topic))
    for (const [source, own, readers] of [
      ['rabbit', rabbitForWindow(w), 'consumers'], ['aws-amazonmq', amazonMqForWindow(w), 'consumers'], ['aws-msk', mskForWindow(w), 'groupCount'],
    ]) {
      const rows = rowsOf(source)
      assert.deepEqual(rows.map(c => c.name), own.map(c => c.name))
      own.forEach((c, i) => {
        const r = rows[i]
        assert.deepEqual([r.nodes, r.itemCount, r.readers, r.msgsIn, r.lag], [c.nodes, c.itemCount, c[readers], c.msgsIn, c.lag], c.name)
        assert.deepEqual(r.series, { itemCount: c.series.itemCount, msgsIn: c.series.msgsIn, lag: c.series.lag }, c.name)
        assert.deepEqual(r.items.map(q => [q.name, q.lag, q.series.lag]), c.items.map(q => [q.name, q.lag, q.series.lag]), c.name)
      })
    }
  }
})

test('every cluster and queue has a place of its own that its address leads back to', () => {
  const listed = new Set(INFRA_SOURCES.flatMap(s => [s.id, ...(s.children ?? []).map(c => c.id)]))
  const urls = new Set()
  for (const c of queuesForWindow(preset('1h', MOMENTS[0]))) {
    assert.ok(listed.has(c.source), `${c.source} is a source in the sidebar`)
    for (const place of [c.place, ...c.items.map(q => q.place)]) {
      const url = infraUrl(place)
      const [path, search] = url.split('?')
      assert.deepEqual(parseRoute(path, `?${search}`), { view: 'infra', infra: place }, url)
      assert.equal(canonicalUrl(path, `?${search}`), url)
      assert.ok(!urls.has(url), `${url} is one thing's`)
      urls.add(url)
    }
  }
  assert.equal(urls.size, 4 + 14)
})

test('every reading is a number wherever there has been time for one, and missing only in the future', () => {
  for (const nowMs of [undefined, ...MOMENTS]) {
    for (const value of ['5m', '24h', '7d', 'today']) {
      const w = preset(value, nowMs)
      for (const { at, x } of everything(w)) {
        for (const [key, rows] of Object.entries(x.series)) {
          assert.ok(Number.isFinite(x[key] ?? 0), `${at} ${key} over ${value}: ${x[key]}`)
          assert.equal(rows.length, w.buckets.length, `${at} ${key} over ${value}`)
          rows.forEach((r, i) => {
            const when = `${at} ${key} over ${value}, bucket ${i}`
            assert.equal(r.t, w.buckets[i].t, when)
            if (w.buckets[i].future) assert.equal(r.value, null, when)
            else assert.ok(Number.isFinite(r.value) && r.value >= 0, `${when}: ${r.value}`)
          })
        }
      }
    }
  }
})

test('a window wholly in the future has no figures, which is not the same as zeros', () => {
  const nowMs = MOMENTS[1]
  const w = resolveWindow({ kind: 'absolute', from: nowMs + DAY * 1000, to: nowMs + 2 * DAY * 1000 }, nowMs)
  for (const { at, x } of everything(w)) {
    for (const [key, rows] of Object.entries(x.series)) {
      assert.equal(x[key] ?? null, null, `${at} ${key}`)
      assert.ok(rows.every(r => r.value == null), `${at} ${key}`)
    }
  }
})

test('the same window is the same rows, and an earlier copy is dated by its own buckets', () => {
  const w = preset('1h', MOMENTS[2])
  assert.deepEqual(queuesForWindow(w), queuesForWindow(preset('1h', MOMENTS[2])))
  assert.deepEqual(mskForWindow(w), mskForWindow(preset('1h', MOMENTS[2])))
  // The hour before is the one a Compare draws.
  assert.deepEqual(
    queuesForWindow(previousWindow(w)).map(c => [c.msgsIn, c.lag]),
    queuesForWindow(shiftWindow(w, HOUR)).map(c => [c.msgsIn, c.lag]),
  )
  for (const by of [HOUR, DAY, 7 * DAY]) {
    for (const { at, x } of everything(shiftWindow(w, by))) {
      for (const [key, rows] of Object.entries(x.series)) assert.deepEqual(rows.map(r => r.t), w.buckets.map(b => b.t - by), `${at} ${key}, ${by}s back`)
    }
  }
})
