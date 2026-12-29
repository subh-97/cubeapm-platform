// What the Kafka and Nginx pages draw: the hour they are calibrated to, lag
// that follows from what was written and read, and figures that add up to the
// totals printed above them.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { kafkaForWindow, nginxForWindow } from './kafkaNginx'
import { previousWindow } from './errors'
import { infraHosts } from './observability'
import { REFERENCE_WINDOW, resolveWindow, shiftWindow } from './timeWindow'

const DAY = 86400
const preset = (value, nowMs) => resolveWindow({ kind: 'preset', value }, nowMs)
const r2 = v => Math.round(v * 100) / 100
const near = (a, b, tol, at) => assert.ok(Math.abs(a - b) <= tol, `${at}: ${a} is not ${b} within ${tol}`)

const kafka = w => kafkaForWindow(w)[0]
const figures = c => ({
  brokers: c.brokers,
  topics: c.topicCount,
  groups: c.groupCount,
  msgsIn: r2(c.msgsIn),
  lag: r2(c.lag),
  byGroup: c.groups.map(g => [r2(g.lag), r2(g.consumed), r2(g.members)]),
})

// Every series either source hands a chart, each with a name to fail under.
const seriesOf = w => [
  ...kafkaForWindow(w).flatMap(c => [
    ...Object.entries(c.series).map(([k, rows]) => [`${c.cluster} ${k}`, rows]),
    ...c.topics.flatMap(t => Object.entries(t.series).map(([k, rows]) => [`${t.topic} ${k}`, rows])),
    ...c.groups.flatMap(g => Object.entries(g.series).map(([k, rows]) => [`${g.group} ${k}`, rows])),
  ]),
  ...nginxForWindow(w).flatMap(h => Object.entries(h.series).map(([k, rows]) => [`${h.host} ${k}`, rows])),
]
const figuresOf = w => [
  ...kafkaForWindow(w).flatMap(c => [
    c.brokers, c.topicCount, c.groupCount, c.msgsIn, c.lag,
    ...c.topics.flatMap(t => [t.partitions, t.msgsIn]),
    ...c.groups.flatMap(g => [g.lag, g.consumed, g.members]),
  ]),
  ...nginxForWindow(w).flatMap(h => [h.requests, h.connections, h.accepted, h.dropped]),
]

// Moments at no round minute, in two seasons and either side of midnight.
const MOMENTS = ['2026-01-05T00:00:30Z', '2026-06-18T11:59:59Z', '2026-09-30T18:31:00Z', '2026-12-28T23:07:12Z'].map(Date.parse)

test('Kafka over Last 1 hour reads the same whenever the page is opened', () => {
  for (const nowMs of MOMENTS) {
    assert.deepEqual(figures(kafka(preset('1h', nowMs))), {
      brokers: 1,
      topics: 2,
      groups: 2,
      msgsIn: 15,
      lag: 8.33,
      byGroup: [[3.5, 7.5, 0.1], [4.83, 7.5, 0.02]],
    }, new Date(nowMs).toISOString())
  }
})

test('the hour before is the one a Compare draws: as many messages, a little more lag', () => {
  for (const nowMs of MOMENTS) {
    const w = preset('1h', nowMs)
    const before = figures(kafka(previousWindow(w)))
    assert.deepEqual([before.msgsIn, before.lag], [15, 8.67])
    assert.deepEqual(before, figures(kafka(shiftWindow(w, 3600))))
  }
})

test('lag is what was written and not yet read, in every minute of thirty days, and never runs away', () => {
  const hour = preset('1h', MOMENTS[1])
  for (const g of [0, 1]) {
    let last = null
    for (let back = 30 * 24 - 1; back >= 0; back--) {
      const c = kafka(back ? shiftWindow(hour, back * 3600) : hour)
      const { lag, consumed } = c.groups[g].series
      const written = c.topics.find(t => t.topic === c.groups[g].topic).series.msgsIn
      lag.forEach((r, i) => {
        if (last != null) assert.equal(r.value, last + written[i].value - consumed[i].value, `${c.groups[g].group}, ${back}h back, minute ${i}`)
        assert.ok(r.value >= 0 && r.value <= 20, `${c.groups[g].group}: a lag of ${r.value}`)
        last = r.value
      })
    }
  }
})

test('a cluster\'s messages and lag are the sums of its topics\' and its groups\'', () => {
  for (const value of ['5m', '1h', '24h', '7d', 'today']) {
    const c = kafka(preset(value))
    for (const [key, parts] of [['msgsIn', c.topics], ['lag', c.groups]]) {
      near(c[key], parts.reduce((a, p) => a + p[key], 0), 1e-9, `${value} ${key}`)
      c.series[key].forEach((r, i) => {
        const each = parts.map(p => p.series[key][i].value)
        if (r.value == null) assert.ok(each.every(v => v == null), `${value} ${key} bucket ${i}`)
        else near(r.value, each.reduce((a, v) => a + v, 0), 0.006, `${value} ${key} bucket ${i}`)
      })
    }
  }
})

test('Nginx over Last 1 hour prints production\'s figures, and nothing dropped', () => {
  assert.deepEqual(
    nginxForWindow(REFERENCE_WINDOW).map(h => [h.host, r2(h.requests), r2(h.connections), r2(h.accepted), h.dropped]),
    [
      ['ip-10-0-130-150', 208.7, 62.8, 181.9, 0],
      ['ip-10-0-142-133', 206.2, 64.1, 182.3, 0],
      ['ip-10-0-143-40', 207.5, 66.3, 184.2, 0],
    ],
  )
})

test('a host\'s connections are its waiting, writing and reading, with one always being written', () => {
  for (const value of ['5m', '1h', '24h', '7d', 'today']) {
    const w = preset(value)
    for (const h of nginxForWindow(w)) {
      const { waiting, writing, reading } = h.series
      const at = `${h.host} over ${value}`
      let sum = 0
      let minutes = 0
      w.buckets.forEach((b, i) => {
        if (b.future) return
        assert.ok(writing[i].value >= 1, `${at}: ${writing[i].value} being written`)
        assert.ok(waiting[i].value > 0, `${at}: ${waiting[i].value} waiting`)
        assert.equal(reading[i].value, 0, at)
        sum += (waiting[i].value + writing[i].value + reading[i].value) * b.durMin
        minutes += b.durMin
      })
      // The figure is the profile's mean and the rows are rounded samples of
      // it, so the two agree closely rather than to the digit.
      near(sum / minutes, h.connections, h.connections * 0.05, at)
    }
  }
})

test('every Nginx host is one the Host page lists, so Open host metrics has somewhere to go', () => {
  const known = new Set(infraHosts.map(h => h.host))
  for (const h of nginxForWindow(REFERENCE_WINDOW)) assert.ok(known.has(h.host), h.host)
})

test('every reading is a number wherever there has been time for one, and missing only in the future', () => {
  for (const nowMs of [undefined, ...MOMENTS]) {
    for (const value of ['5m', '24h', '7d', 'today']) {
      const w = preset(value, nowMs)
      for (const v of figuresOf(w)) assert.ok(Number.isFinite(v), `${value}: a figure of ${v}`)
      for (const [name, rows] of seriesOf(w)) {
        assert.equal(rows.length, w.buckets.length, `${name} over ${value}`)
        rows.forEach((r, i) => {
          const at = `${name} over ${value}, bucket ${i}`
          assert.equal(r.t, w.buckets[i].t, at)
          if (w.buckets[i].future) assert.equal(r.value, null, at)
          else assert.ok(Number.isFinite(r.value) && r.value >= 0, `${at}: ${r.value}`)
        })
      }
    }
  }
})

test('a window wholly in the future has no figures, which is not the same as zeros', () => {
  const nowMs = MOMENTS[1]
  const w = resolveWindow({ kind: 'absolute', from: nowMs + DAY * 1000, to: nowMs + 2 * DAY * 1000 }, nowMs)
  for (const v of figuresOf(w)) assert.equal(v, null)
  for (const [name, rows] of seriesOf(w)) assert.ok(rows.every(r => r.value == null), name)
})

test('the same window is the same rows, and an earlier copy is dated by its own buckets', () => {
  const w = preset('1h', MOMENTS[2])
  assert.deepEqual(kafkaForWindow(w), kafkaForWindow(preset('1h', MOMENTS[2])))
  assert.deepEqual(nginxForWindow(w), nginxForWindow(preset('1h', MOMENTS[2])))
  for (const by of [3600, DAY, 7 * DAY]) {
    const then = shiftWindow(w, by)
    for (const [name, rows] of seriesOf(then)) {
      assert.deepEqual(rows.map(r => r.t), w.buckets.map(b => b.t - by), `${name}, ${by}s back`)
    }
  }
})
