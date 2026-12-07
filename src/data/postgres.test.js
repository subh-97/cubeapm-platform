// PostgreSQL Query Insights' data (docs/query-insights/DESIGN.md D15): the one
// hour reproduces the benchmark's shape, the figures every view reads agree
// with each other, the pile-up has production's tree, and the services' side
// (O3) points at queries this module holds.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REFERENCE_WINDOW as win, resolveWindow, shiftWindow } from '@/data/timeWindow'
import { dbEndpointsForWindow } from '@/data/services'
import {
  PG_INSTANCES, PG_QUERIES, PG_SLICE_IDS, pgQueriesForWindow, pgLoadForWindow, pgKpisForWindow, pgBlockingForWindow,
  pgSnapshotTimes, pgSnapshotAt, pgNearestSnapshot, pgBusiestSnapshotIn, pgSamplesForQuery, pgCallersForWindow,
  pgQuerySeries, pgMetricsForWindow, pgFleetForWindow, lockEpisodeIn, pgServiceDbCallsForWindow,
  pgServiceDbSeriesForWindow, pgServiceDbCallers, pgQuery, LOCK_EPISODE,
} from './postgres.js'

const I = PG_INSTANCES[0].id
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`)

test('every query is well formed: waits add to one, plans carry self cost, ids are unique', () => {
  assert.equal(new Set(PG_QUERIES.map(q => q.id)).size, PG_QUERIES.length)
  assert.ok(PG_QUERIES.some(q => q.id === '6866536492582542706'), "production's missing-index query id")
  for (const q of PG_QUERIES) {
    near(Object.values(q.waits).reduce((a, v) => a + v, 0), 1, 1e-9, `${q.key} waits`)
    for (const p of q.plans) {
      const all = []
      const walk = n => { all.push(n); n.children.forEach(walk) }
      walk(p)
      near(all.reduce((a, n) => a + n.selfPct, 0), 100, 0.01, `${q.key} self cost adds to 100`)
    }
  }
  assert.ok(PG_QUERIES.filter(q => q.system).length >= 4, 'the system queries production led with are here')
})

test('the hour is lock-bound, as the benchmark was, and system queries are not load', () => {
  const load = pgLoadForWindow(win, I)
  const byKey = Object.fromEntries(load.layers.map(l => [l.key, l]))
  assert.equal(load.layers[0].key, 'Lock', 'Lock leads')
  assert.ok(byKey.Lock.pct > 60, `Lock share ${byKey.Lock.pct}`)
  near(byKey.CPU.aas, 0.1, 0.03, 'CPU near AWS figure')
  near(byKey.IO.aas, 0.1, 0.03, 'IO near AWS figure')
  // The legend's layers add to the total, and its shares to 100.
  near(load.layers.reduce((a, l) => a + l.aas, 0), load.total.aas, 1e-9, 'layers sum to total')
  near(load.layers.reduce((a, l) => a + l.pct, 0), 100, 1e-6, 'shares sum to 100')
  for (let i = 1; i < load.layers.length; i++) assert.ok(load.layers[i - 1].aas >= load.layers[i].aas, 'sorted by load (R6)')
  // The query list and the chart are one aggregation (R5).
  const qs = pgQueriesForWindow(win, I).filter(q => !q.system)
  near(qs.reduce((a, q) => a + q.load, 0), load.total.aas, 1e-6, 'queries sum to the chart')
  near(qs.reduce((a, q) => a + q.loadPct, 0), 100, 1e-6, 'application shares sum to 100')
})

test('every slice of the load reads the same total', () => {
  const total = pgLoadForWindow(win, I).total.aas
  for (const slice of PG_SLICE_IDS) near(pgLoadForWindow(win, I, slice).total.aas, total, 1e-9, slice)
  const one = pgLoadForWindow(win, I, 'wait_type', q => q.id === '6866536492582542706')
  near(one.total.aas, pgQueriesForWindow(win, I).find(q => q.id === '6866536492582542706').load, 1e-9, 'one query')
})

test('the missing-index query reads as production measured it', () => {
  const q = pgQueriesForWindow(win, I).find(r => r.id === '6866536492582542706')
  near(q.avgMs, 133.7, 10, 'about 130 ms')
  near(q.callsPerMin, 23, 2, 'about 23 calls a minute')
  near(q.load, 0.05, 0.01, 'load about 0.05')
})

test('blocking: two root queries, production\'s tree, the longest block first', () => {
  const b = pgBlockingForWindow(win, I)
  assert.equal(b.roots.length, 2)
  assert.ok(b.roots[0].maxBlockMs >= b.roots[1].maxBlockMs)
  assert.equal(pgQuery(b.roots[0].queryId).app, 'lock-holder')
  assert.equal(b.roots[0].peakBlocked, 3)
  assert.equal(b.peakBlocked, 3)
  // A deep chain at :20: holder → transfer → audit and payout.
  const chain = b.chains.find(c => c.rootApp === 'lock-holder')
  const snap = pgSnapshotAt(I, chain.ms, win.nowSec)
  const root = snap.chains.find(c => c.pid === chain.rootPid)
  assert.equal(root.direct, 1)
  assert.equal(root.total, 3)
  assert.equal(root.children[0].session.app, 'transfer')
  assert.deepEqual(root.children[0].children.map(k => k.session.app).sort(), ['audit', 'payout'])
  assert.equal(root.session.state, 'idle in transaction')
})

test('snapshots: one every 10 s, blocking ones inside the episode, a click picks the busiest', () => {
  const all = pgSnapshotTimes(win, I)
  assert.equal(all.length, 360)
  assert.ok(all.every(ms => ms % 10_000 === 0))
  const blocking = pgSnapshotTimes(win, I, { blockingOnly: true })
  const ep = lockEpisodeIn(win)
  assert.ok(blocking.length > 0 && blocking.every(ms => ms >= ep.fromMs && ms <= ep.toMs))
  assert.equal(pgNearestSnapshot(win, all[5] + 3000), all[5])
  // The middle of an episode minute holds no pile-up; the busiest of its
  // snapshots does.
  const minute = Math.floor((ep.fromMs + 10 * 60_000) / 60_000) * 60_000
  const picked = pgBusiestSnapshotIn(win, I, minute + 30_000)
  assert.ok(pgSnapshotAt(I, picked, win.nowSec).chains.length > 0, 'the picked snapshot shows the pile-up')
})

test('the episode is its own, off the shared incident, and dilutes with the window', () => {
  const old = shiftWindow(win, 3 * 3600)
  assert.equal(lockEpisodeIn(old), null)
  assert.equal(pgBlockingForWindow(old, I).chains.length, 0)
  // Before it, Lock is only the shipment update's own short waits.
  assert.ok((pgLoadForWindow(old, I).layers.find(l => l.key === 'Lock')?.aas ?? 0) < 0.01, 'no pile-up before the episode')
  const week = resolveWindow({ kind: 'preset', value: '7d' })
  assert.ok(pgLoadForWindow(week, I).layers.find(l => l.key === 'Lock').pct < 10, 'a week dilutes it')
  assert.equal(LOCK_EPISODE.fromMin > LOCK_EPISODE.toMin, true)
})

test('KPIs, fleet, metrics and samples render on every window without throwing', () => {
  for (const value of ['5m', '1h', '6h', '7d', 'today']) {
    const w = resolveWindow({ kind: 'preset', value })
    for (const inst of PG_INSTANCES) {
      const k = pgKpisForWindow(w, inst.id)
      assert.ok(Number.isFinite(k.load) && Number.isFinite(k.avgLatencyMs), `${inst.id} ${value}`)
      assert.ok(pgMetricsForWindow(w, inst.id).connections.length === w.buckets.length)
      for (const q of PG_QUERIES.slice(0, 6)) {
        pgSamplesForQuery(w, inst.id, q.id)
        assert.equal(pgQuerySeries(w, inst.id, q.id).load.length, w.buckets.length)
      }
    }
    assert.equal(pgFleetForWindow(w).length, PG_INSTANCES.length)
  }
})

test('samples are one row per sample, newest first, with a wait or CPU', () => {
  const s = pgSamplesForQuery(win, I, '6866536492582542706')
  assert.ok(s.length >= 12)
  assert.equal(new Set(s.map(r => r.id)).size, s.length)
  for (let i = 1; i < s.length; i++) assert.ok(s[i - 1].ms >= s[i].ms)
})

test('callers: services where a traced service runs the query, applications otherwise', () => {
  const callers = pgCallersForWindow(win, I)
  const svc = callers.filter(c => c.kind === 'service').map(c => c.name).sort()
  assert.deepEqual(svc, ['order-service', 'shipment-service'])
  assert.ok(callers.some(c => c.kind === 'application' && c.name === 'customer-orders'))
  near(callers.reduce((a, c) => a + c.loadPct, 0), 100, 1e-6, 'callers share the load')
})

test('the services\' side (O3): payment-service unchanged, order-service\'s calls resolve to queries', () => {
  assert.deepEqual(pgServiceDbCallsForWindow(win, 'payment-service'), [])
  const rows = pgServiceDbCallsForWindow(win, 'order-service')
  assert.ok(rows.length >= 2)
  const shared = dbEndpointsForWindow(win)
  for (const r of rows) {
    assert.equal(r.kind, 'postgres')
    assert.ok(pgQuery(r.pgQueryId), r.endpoint)
    assert.ok(!shared.some(x => x.endpoint === r.endpoint), 'no clash with a shared call name')
    assert.ok(r.timeConsumedPct < 10, 'a share of all the tab\'s time, not its own scale')
    const callers = pgServiceDbCallers(win, 'order-service', r.endpoint)
    assert.ok(callers.length > 0)
    assert.equal(callers.reduce((a, c) => a + c.timeConsumedPct, 0) >= 99, true)
  }
  for (const key of ['avg', 'rpm', 'errPct']) {
    const s = pgServiceDbSeriesForWindow(win, 'order-service', key)
    assert.deepEqual(s.map(x => x.endpoint).sort(), rows.map(r => r.endpoint).sort(), key)
    assert.ok(s.every(x => x.series.length === win.buckets.length))
  }
})
