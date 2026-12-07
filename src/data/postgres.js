// PostgreSQL Query Insights, generated as a function of the selected window
// (docs/query-insights/DESIGN.md D15, docs/decisions/time-range-windowing.md).
//
// The workload is the benchmark's (docs/query-insights/reference/production.md):
// pgbench-style OLTP, a lookup with no index, a report that spills to temp
// files, and a scripted row-lock pile-up. Two of the platform's services also
// run queries here (order-service, shipment-service), so the database and the
// services point at each other (DESIGN.md O3).
//
// It is NOT on the shared incident path, as MySQL is not: Home's story stays
// payment-service's. The lock pile-up has its own episode instead, from
// LOCK_EPISODE.fromMin to LOCK_EPISODE.toMin minutes before now, every 60 s,
// so "since when" has an answer and the load chart has something to shade.
//
// Units: load is average active sessions (AAS) for the instance and average
// active executions (AAE) for one query; both are a call rate times a duration.

import {
  REFERENCE_WINDOW, noiseAt, sampleAt, spreadTimes, sampleCount, BASE_TIME,
} from '@/data/timeWindow'
import { dbEndpointsForWindow } from '@/data/services'

const MIN = 60

/* ============ Instances ============ */

export const PG_INSTANCES = [
  {
    id: 'aurora-pg-insights', engine: 'Aurora PostgreSQL', version: '17.9', instanceClass: 'db.t4g.medium',
    vcpus: 2, maxConnections: 410, region: 'ap-south-1', scale: 1, seed: 0,
  },
  {
    id: 'cloudsql-pg-insights', engine: 'Cloud SQL PostgreSQL', version: '17', instanceClass: 'Enterprise Plus N-2',
    vcpus: 2, maxConnections: 500, region: 'asia-south1', scale: 0.55, seed: 500,
  },
]
export const PG_INSTANCE_INDEX = Object.fromEntries(PG_INSTANCES.map(i => [i.id, i]))
export const pgInstance = id => PG_INSTANCE_INDEX[id] ?? null

/* ============ Waits and slices ============ */

// Wait types in the order a legend lists them when loads tie; events under
// each with their share of the type's time.
export const PG_WAIT_TYPES = ['Lock', 'CPU', 'IO', 'IPC', 'LWLock', 'Client']
export const PG_WAIT_EVENTS = {
  Lock: [['transactionid', 0.68], ['tuple', 0.32]],
  CPU: [['CPU', 1]],
  IO: [['DataFileRead', 0.46], ['BufFileWrite', 0.3], ['XactSync', 0.24]],
  IPC: [['ExecuteGather', 0.6], ['MessageQueueReceive', 0.4]],
  LWLock: [['BufferMapping', 0.7], ['WALWrite', 0.3]],
  Client: [['ClientRead', 1]],
}

// Production's slice options (reference/production.md), in its order.
export const PG_SLICES = [
  { id: 'wait_type', label: 'Wait type' },
  { id: 'wait_event', label: 'Wait event' },
  { id: 'query', label: 'Query' },
  { id: 'database', label: 'Database' },
  { id: 'user', label: 'User' },
  { id: 'application', label: 'Application' },
  { id: 'client', label: 'Client' },
]
export const PG_SLICE_IDS = PG_SLICES.map(s => s.id)

/* ============ The lock episode ============ */

export const LOCK_EPISODE = { fromMin: 50, toMin: 8 }

// The share of a bucket (or of any span) that falls inside the episode.
function episodeShareOf(startSec, durSec, nowSec) {
  const from = nowSec - LOCK_EPISODE.fromMin * MIN
  const to = nowSec - LOCK_EPISODE.toMin * MIN
  const a = Math.max(startSec, from)
  const b = Math.min(startSec + durSec, to)
  return durSec > 0 ? Math.max(0, b - a) / durSec : 0
}
const bucketEpisode = (b, nowSec) => episodeShareOf(b.t, b.durMin * MIN, nowSec)

/** The episode's interval inside a window, in ms, or null. */
export function lockEpisodeIn(win) {
  const from = (win.nowSec - LOCK_EPISODE.fromMin * MIN) * 1000
  const to = (win.nowSec - LOCK_EPISODE.toMin * MIN) * 1000
  const a = Math.max(from, win.start * 1000)
  const b = Math.min(to, win.end * 1000)
  return b > a ? { fromMs: a, toMs: b } : null
}

/* ============ Queries ============ */

// A query's identity is production's: the 64-bit queryid pg_stat_statements
// prints. The missing-index lookup keeps the id production's screenshots show.
function queryIdOf(text) {
  let h1 = 0x2545f491, h2 = 0x9e3779b9
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  const hi = (h1 >>> 0) % 900000000 + 100000000
  const lo = String((h2 >>> 0) % 10000000000).padStart(10, '0')
  return `${hi}${lo}`
}

// One plan node: `self` is the share of the plan's cost this node adds on its
// own (its total minus its children's), so the tree can say where cost lands.
const node = (type, opts = {}) => ({ type, relation: null, detail: null, cost: 0, rows: 1, attrs: {}, children: [], ...opts })

const PLAN_MISSING_INDEX = node('Aggregate', {
  detail: 'Finalize', cost: 35540.29, rows: 1,
  attrs: { Strategy: 'Plain', 'Partial Mode': 'Finalize', 'Parallel Aware': 'false', 'Async Capable': 'false', 'Startup Cost': '35540.28', 'Plan Width': '40' },
  children: [node('Gather', {
    detail: '2 workers', cost: 35540.26, rows: 2,
    attrs: { 'Parent Relationship': 'Outer', 'Parallel Aware': 'false', 'Async Capable': 'false', 'Startup Cost': '35540.05', 'Plan Width': '40', 'Workers Planned': '2', 'Single Copy': 'false' },
    children: [node('Aggregate', {
      detail: 'Partial', cost: 34540.06, rows: 1,
      attrs: { Strategy: 'Plain', 'Partial Mode': 'Partial', 'Parent Relationship': 'Outer', 'Parallel Aware': 'false', 'Async Capable': 'false', 'Startup Cost': '34540.05', 'Plan Width': '40' },
      children: [node('Seq Scan', {
        relation: 'orders', detail: 'Filter: customer_id = ?', cost: 34539.96, rows: 17, filter: true, relationRows: 2_000_000,
        attrs: { 'Parent Relationship': 'Outer', 'Parallel Aware': 'true', 'Async Capable': 'false', Alias: 'orders', 'Startup Cost': '0', 'Plan Width': '6', Filter: '(customer_id = ?)' },
      })],
    })],
  })],
})

const PLAN_MISSING_INDEX_SERIAL = node('Aggregate', {
  detail: 'Plain', cost: 41210.5, rows: 1,
  attrs: { Strategy: 'Plain', 'Partial Mode': 'Simple', 'Parallel Aware': 'false', 'Startup Cost': '41210.49', 'Plan Width': '40' },
  children: [node('Seq Scan', {
    relation: 'orders', detail: 'Filter: customer_id = ?', cost: 41210.4, rows: 17, filter: true, relationRows: 2_000_000,
    attrs: { 'Parent Relationship': 'Outer', 'Parallel Aware': 'false', Alias: 'orders', 'Startup Cost': '0', 'Plan Width': '6', Filter: '(customer_id = ?)' },
  })],
})

const PLAN_REPORT = node('HashAggregate', {
  detail: 'Group by region, status', cost: 98420.7, rows: 24,
  attrs: { Strategy: 'Hashed', 'Partial Mode': 'Simple', 'Planned Partitions': '4', 'Startup Cost': '98410.2', 'Plan Width': '52' },
  children: [node('Hash Join', {
    detail: 'Inner join · Hash Cond: o.customer_id = c.id', cost: 83110.4, rows: 2_000_000,
    attrs: { 'Join Type': 'Inner', 'Hash Cond': '(o.customer_id = c.id)', 'Startup Cost': '3210.0', 'Plan Width': '44' },
    children: [
      node('Seq Scan', { relation: 'orders', detail: 'o', cost: 52310.0, rows: 2_000_000, relationRows: 2_000_000, attrs: { Alias: 'o', 'Startup Cost': '0', 'Plan Width': '20' } }),
      node('Hash', {
        cost: 1960.0, rows: 100_000, attrs: { 'Hash Buckets': '131072', 'Startup Cost': '1960.0' },
        children: [node('Seq Scan', { relation: 'customers', detail: 'c', cost: 1960.0, rows: 100_000, relationRows: 100_000, attrs: { Alias: 'c', 'Plan Width': '16' } })],
      }),
    ],
  })],
})

const PLAN_PK_UPDATE = (rel) => node('Update', {
  relation: rel, cost: 8.46, rows: 0,
  attrs: { Operation: 'Update', 'Startup Cost': '0.43', 'Plan Width': '0' },
  children: [node('Index Scan', { relation: rel, detail: `using ${rel}_pkey · Index Cond: id = ?`, cost: 8.45, rows: 1, attrs: { 'Index Name': `${rel}_pkey`, 'Index Cond': '(id = ?)', 'Startup Cost': '0.43', 'Plan Width': '14' } })],
})
const PLAN_PK_SELECT = (rel, extra = {}) => node('Index Scan', {
  relation: rel, detail: `using ${rel}_pkey · Index Cond: id = ?`, cost: 8.45, rows: 1,
  attrs: { 'Index Name': `${rel}_pkey`, 'Index Cond': '(id = ?)', 'Startup Cost': '0.43', 'Plan Width': '24' }, ...extra,
})
const PLAN_LOCK_ROWS = node('LockRows', {
  cost: 8.47, rows: 1, attrs: { 'Startup Cost': '0.43', 'Plan Width': '14' },
  children: [PLAN_PK_SELECT('accounts')],
})
const PLAN_INSERT = (rel) => node('Insert', {
  relation: rel, cost: 0.02, rows: 0, attrs: { Operation: 'Insert', 'Plan Width': '0' },
  children: [node('Result', { cost: 0.01, rows: 1, attrs: { 'Plan Width': '24' } })],
})
const PLAN_SHIP_SELECT = node('Index Scan', {
  relation: 'shipments', detail: 'using shipments_order_id_idx · Index Cond: order_id = $1', cost: 12.6, rows: 2,
  attrs: { 'Index Name': 'shipments_order_id_idx', 'Index Cond': '(order_id = $1)', 'Startup Cost': '0.42', 'Plan Width': '96' },
})

// Every query: what it is, who runs it, and its profiles. `calls` is per
// minute and `avg` in ms, both sampled per bucket; `lock: true` runs only in
// the lock episode, once a minute. `waits` is the share of its load by wait
// type. `callers` are the service endpoints whose spans carry it (O3), with
// the share of its calls each makes.
const QUERY_DEFS = [
  // The lock pile-up (reference/production.md): a holder takes the row and
  // idles in its transaction; transfer waits on it, audit and payout on transfer.
  {
    key: 'holder', text: 'SELECT balance FROM accounts WHERE id = ? FOR UPDATE', database: 'appdb', user: 'postgres', app: 'lock-holder', client: '10.42.3.17',
    lock: true, calls: { baseline: 1 }, avg: { baseline: 2.1, noise: 0.2 }, rows: 1, hit: 4, read: 0, temp: 0,
    waits: { CPU: 0.7, IO: 0.3 }, tables: ['accounts'], plans: [PLAN_LOCK_ROWS],
  },
  {
    key: 'transfer', text: 'UPDATE accounts SET balance = balance + ? WHERE id = ?', database: 'appdb', user: 'postgres', app: 'transfer', client: '10.42.3.18',
    lock: true, calls: { baseline: 1 }, avg: { baseline: 21000, noise: 0.08 }, rows: 1, hit: 6, read: 0, temp: 0,
    waits: { Lock: 0.97, CPU: 0.02, IO: 0.01 }, tables: ['accounts'], plans: [PLAN_PK_UPDATE('accounts')],
  },
  {
    key: 'payout', text: 'UPDATE accounts SET balance = balance - ? WHERE id = ?', database: 'appdb', user: 'postgres', app: 'payout', client: '10.42.3.20',
    lock: true, calls: { baseline: 1 }, avg: { baseline: 19800, noise: 0.08 }, rows: 1, hit: 6, read: 0, temp: 0,
    waits: { Lock: 0.97, CPU: 0.02, IO: 0.01 }, tables: ['accounts'], plans: [PLAN_PK_UPDATE('accounts')],
  },
  {
    key: 'audit', text: 'UPDATE accounts SET balance = balance WHERE id = ?', database: 'appdb', user: 'postgres', app: 'audit', client: '10.42.3.19',
    lock: true, calls: { baseline: 1 }, avg: { baseline: 19200, noise: 0.08 }, rows: 1, hit: 6, read: 0, temp: 0,
    waits: { Lock: 0.97, CPU: 0.02, IO: 0.01 }, tables: ['accounts'], plans: [PLAN_PK_UPDATE('accounts')],
  },
  // The lookup with no index: production's own query id and plan.
  {
    key: 'missing-index', id: '6866536492582542706', text: 'SELECT count(*), sum(amount) FROM orders WHERE customer_id = ?', database: 'appdb', user: 'postgres', app: 'customer-orders', client: '10.42.3.22',
    calls: { baseline: 23, noise: 0.1 }, avg: { baseline: 133.7, noise: 0.14 }, rows: 1, hit: 24_890, read: 3, temp: 0,
    waits: { CPU: 0.74, IO: 0.2, IPC: 0.06 }, tables: ['orders'], plans: [PLAN_MISSING_INDEX, PLAN_MISSING_INDEX_SERIAL],
  },
  // The report: a join and group-by every 30 s with work_mem = 1MB.
  {
    key: 'report', text: 'SELECT c.region, o.status, count(*), avg(o.amount) FROM orders o JOIN customers c ON c.id = o.customer_id GROUP BY c.region, o.status', database: 'appdb', user: 'reporting', app: 'reports', client: '10.42.3.23',
    calls: { baseline: 2, noise: 0.05 }, avg: { baseline: 1262, noise: 0.1 }, rows: 24, hit: 31_200, read: 8_400, temp: 4_210,
    waits: { IO: 0.58, CPU: 0.4, LWLock: 0.02 }, tables: ['orders', 'customers'], plans: [PLAN_REPORT],
  },
  // pgbench-style OLTP at about 20 transactions a second.
  {
    key: 'oltp-update', text: 'UPDATE pgbench_accounts SET abalance = abalance + ? WHERE aid = ?', database: 'appdb', user: 'postgres', app: 'oltp', client: '10.42.3.21',
    calls: { baseline: 1200, noise: 0.08 }, avg: { baseline: 1.35, noise: 0.12 }, rows: 1, hit: 5, read: 0.02, temp: 0,
    waits: { CPU: 0.46, IO: 0.44, LWLock: 0.1 }, tables: ['pgbench_accounts'], plans: [PLAN_PK_UPDATE('pgbench_accounts')],
  },
  {
    key: 'oltp-select', text: 'SELECT abalance FROM pgbench_accounts WHERE aid = ?', database: 'appdb', user: 'postgres', app: 'oltp', client: '10.42.3.21',
    calls: { baseline: 1200, noise: 0.08 }, avg: { baseline: 0.16, noise: 0.15 }, rows: 1, hit: 4, read: 0.01, temp: 0,
    waits: { CPU: 0.9, IO: 0.1 }, tables: ['pgbench_accounts'], plans: [PLAN_PK_SELECT('pgbench_accounts')],
  },
  {
    key: 'oltp-insert', text: 'INSERT INTO pgbench_history (tid, bid, aid, delta, mtime) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)', database: 'appdb', user: 'postgres', app: 'oltp', client: '10.42.3.21',
    calls: { baseline: 1200, noise: 0.08 }, avg: { baseline: 0.31, noise: 0.15 }, rows: 1, hit: 3, read: 0, temp: 0,
    waits: { CPU: 0.55, IO: 0.35, LWLock: 0.1 }, tables: ['pgbench_history'], plans: [PLAN_INSERT('pgbench_history')],
  },
  {
    key: 'orders-status', text: 'UPDATE orders SET status = ? WHERE id = ?', database: 'appdb', user: 'postgres', app: 'oltp', client: '10.42.3.21',
    calls: { baseline: 300, noise: 0.1 }, avg: { baseline: 4.9, noise: 0.2 }, rows: 1, hit: 7, read: 0.1, temp: 0,
    waits: { IO: 0.62, CPU: 0.3, LWLock: 0.08 }, tables: ['orders'], plans: [PLAN_PK_UPDATE('orders')],
  },
  { key: 'begin', text: 'BEGIN', database: 'appdb', user: 'postgres', app: 'oltp', client: '10.42.3.21', calls: { baseline: 1260, noise: 0.08 }, avg: { baseline: 0.004, noise: 0.2 }, rows: 0, hit: 0, read: 0, temp: 0, waits: { CPU: 1 }, tables: [], plans: [] },
  { key: 'commit', text: 'COMMIT', database: 'appdb', user: 'postgres', app: 'oltp', client: '10.42.3.21', calls: { baseline: 1260, noise: 0.08 }, avg: { baseline: 1.1, noise: 0.15 }, rows: 0, hit: 0, read: 0, temp: 0, waits: { IO: 0.82, CPU: 0.18 }, tables: [], plans: [] },

  // The services' own queries (DESIGN.md O3), on the commerce database.
  {
    key: 'order-get', text: 'SELECT id, customer_id, status, amount FROM orders WHERE id = $1', database: 'commerce', user: 'order_svc', app: 'order-service', client: '10.42.7.31',
    calls: { baseline: 182, noise: 0.08, diurnal: true }, avg: { baseline: 1.8, noise: 0.15 }, rows: 1, hit: 4, read: 0.05, temp: 0,
    waits: { CPU: 0.8, IO: 0.2 }, tables: ['orders'], plans: [PLAN_PK_SELECT('orders')],
    callers: [{ service: 'order-service', endpoint: 'GET /v1/orders/:id', share: 0.72 }, { service: 'shipment-service', endpoint: 'POST /v1/shipments', share: 0.28 }],
  },
  {
    key: 'order-insert', text: 'INSERT INTO orders (customer_id, status, amount) VALUES ($1, $2, $3) RETURNING id', database: 'commerce', user: 'order_svc', app: 'order-service', client: '10.42.7.31',
    calls: { baseline: 64, noise: 0.08, diurnal: true }, avg: { baseline: 3.4, noise: 0.15 }, rows: 1, hit: 9, read: 0.3, temp: 0,
    waits: { IO: 0.66, CPU: 0.3, LWLock: 0.04 }, tables: ['orders'], plans: [PLAN_INSERT('orders')],
    callers: [{ service: 'order-service', endpoint: 'POST /v1/orders', share: 1 }],
  },
  {
    key: 'ship-update', text: 'UPDATE shipments SET status = $1, updated_at = now() WHERE order_id = $2', database: 'commerce', user: 'shipment_svc', app: 'shipment-service', client: '10.42.7.44',
    calls: { baseline: 48, noise: 0.1, diurnal: true }, avg: { baseline: 6.2, noise: 0.18 }, rows: 1, hit: 11, read: 0.6, temp: 0,
    waits: { IO: 0.58, CPU: 0.32, Lock: 0.1 }, tables: ['shipments'], plans: [PLAN_PK_UPDATE('shipments')],
    callers: [{ service: 'shipment-service', endpoint: 'PATCH /v1/shipments/:id', share: 1 }],
  },
  {
    key: 'ship-select', text: 'SELECT * FROM shipments WHERE order_id = $1', database: 'commerce', user: 'shipment_svc', app: 'shipment-service', client: '10.42.7.44',
    calls: { baseline: 96, noise: 0.1, diurnal: true }, avg: { baseline: 2.6, noise: 0.15 }, rows: 2, hit: 6, read: 0.1, temp: 0,
    waits: { CPU: 0.78, IO: 0.22 }, tables: ['shipments'], plans: [PLAN_SHIP_SELECT],
    callers: [{ service: 'shipment-service', endpoint: 'GET /v1/shipments/:orderId', share: 0.81 }, { service: 'order-service', endpoint: 'GET /v1/orders/:id', share: 0.19 }],
  },

  // What production's list led with (R2): the collector's own and the
  // provider's statements, and extension setup. Hidden unless asked for.
  { key: 'sys-activity', text: 'SELECT pid, state, wait_event_type, wait_event, query_id, query FROM pg_stat_activity WHERE pid <> pg_backend_pid()', database: 'postgres', user: 'cubeapm_monitor', app: 'otelcol', client: '10.42.9.2', system: true, calls: { baseline: 6, noise: 0.02 }, avg: { baseline: 2.4, noise: 0.1 }, rows: 18, hit: 40, read: 0, temp: 0, waits: { CPU: 1 }, tables: ['pg_stat_activity'], plans: [] },
  { key: 'sys-statements', text: 'SELECT queryid, calls, total_exec_time, rows, shared_blks_hit, shared_blks_read, temp_blks_written FROM pg_stat_statements', database: 'postgres', user: 'cubeapm_monitor', app: 'otelcol', client: '10.42.9.2', system: true, calls: { baseline: 6, noise: 0.02 }, avg: { baseline: 6.8, noise: 0.1 }, rows: 66, hit: 120, read: 0, temp: 0, waits: { CPU: 1 }, tables: ['pg_stat_statements'], plans: [] },
  { key: 'sys-role', text: 'ALTER ROLE cubeapm_monitor PASSWORD ?', database: 'appdb', user: 'cubeapm_monitor', app: 'otelcol', client: '10.42.9.2', system: true, calls: { baseline: 0.02 }, avg: { baseline: 1.7 }, rows: 0, hit: 7, read: 0, temp: 0, waits: { CPU: 1 }, tables: [], plans: [] },
  { key: 'sys-rdsadmin', text: 'SET search_path = ?', database: 'rdsadmin', user: 'rdsadmin', app: 'rds', client: '127.0.0.1', system: true, calls: { baseline: 44, noise: 0.05 }, avg: { baseline: 0.02, noise: 0.1 }, rows: 0, hit: 0, read: 0, temp: 0, waits: { CPU: 1 }, tables: [], plans: [] },
  { key: 'sys-extension', text: 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements', database: 'appdb', user: 'postgres', app: 'psql', client: '10.42.3.5', system: true, calls: { baseline: 0.02 }, avg: { baseline: 191.4 }, rows: 0, hit: 3460, read: 136, temp: 0, waits: { IO: 0.7, CPU: 0.3 }, tables: [], plans: [] },
]

// Built once: ids, profile seeds, and a plan's per-node self cost.
function withSelf(root) {
  const total = root.cost || 1
  let id = 0
  const walk = (n, depth) => {
    const kids = n.children.map(k => walk(k, depth + 1))
    const childCost = kids.reduce((a, k) => a + k.cost, 0)
    const self = Math.max(0, n.cost - childCost)
    return { ...n, id: `n${id++}`, depth, children: kids, self, selfPct: (self / total) * 100 }
  }
  return walk(root, 0)
}

export const PG_QUERIES = QUERY_DEFS.map((d, i) => ({
  ...d,
  id: d.id ?? queryIdOf(d.text),
  system: !!d.system,
  callers: d.callers ?? [],
  plans: d.plans.map(withSelf),
  callsProfile: { baseline: d.calls.baseline, noise: d.calls.noise ?? 0, diurnal: d.calls.diurnal, seed: 4100 + i * 7 },
  avgProfile: { baseline: d.avg.baseline, noise: d.avg.noise ?? 0, seed: 4103 + i * 7 },
}))
export const PG_QUERY_INDEX = Object.fromEntries(PG_QUERIES.map(q => [q.id, q]))
const QUERY_BY_KEY = Object.fromEntries(PG_QUERIES.map(q => [q.key, q]))
export const pgQuery = id => PG_QUERY_INDEX[id] ?? null

/** The query a service's DB call carries, by its key (services.js links by it). */
export const pgQueryIdForKey = key => QUERY_BY_KEY[key]?.id ?? null

/* ============ Per-bucket readings ============ */

// The instance's copy of a profile: scaled calls, its own seeds.
const instCalls = (q, inst) => ({ ...q.callsProfile, baseline: q.callsProfile.baseline * (q.lock ? 1 : inst.scale), seed: q.callsProfile.seed + inst.seed })
const instAvg = (q, inst) => ({ ...q.avgProfile, seed: q.avgProfile.seed + inst.seed })

// One query in one bucket: calls per minute, average ms, and load (AAE).
function reading(q, inst, b, nowSec) {
  const share = q.lock ? bucketEpisode(b, nowSec) : 1
  const calls = share > 0 ? sampleAt(instCalls(q, inst), b) * share : 0
  const avg = sampleAt(instAvg(q, inst), b)
  const load = (calls / MIN) * (avg / 1000)
  return { calls, avg, load }
}

// Every query's readings over a window, built once per window and instance.
const readingsCache = new WeakMap()
function readingsFor(win, inst) {
  let byInst = readingsCache.get(win)
  if (!byInst) readingsCache.set(win, (byInst = new Map()))
  const hit = byInst.get(inst.id)
  if (hit) return hit
  const out = new Map()
  for (const q of PG_QUERIES) {
    out.set(q.id, win.buckets.map(b => (b.future ? null : reading(q, inst, b, win.nowSec))))
  }
  byInst.set(inst.id, out)
  return out
}

// A bucket-weighted mean of one field of a query's readings.
function meanOf(win, rs, field, weight) {
  let sum = 0, dur = 0
  win.buckets.forEach((b, i) => {
    const r = rs[i]
    if (!r) return
    const w = b.durMin * (weight ? weight(r) : 1)
    sum += r[field] * w
    dur += w
  })
  return dur > 0 ? sum / dur : 0
}

const seriesOf = (win, values) => win.buckets.map((b, i) => ({
  m: b.m, t: b.t, label: b.label, exactTime: b.exactTime,
  value: b.future ? null : values[i],
}))

/* ============ Queries over a window ============ */

const queriesCache = new WeakMap()

/**
 * Every query on an instance over the window, with production's Top Queries
 * columns: calls, total and average time, rows, blocks and temp blocks per
 * call, load and its share. `waits` is the query's load split by wait type.
 */
export function pgQueriesForWindow(win, instanceId) {
  const inst = pgInstance(instanceId)
  if (!inst) return []
  let byInst = queriesCache.get(win)
  if (!byInst) queriesCache.set(win, (byInst = new Map()))
  if (byInst.has(inst.id)) return byInst.get(inst.id)

  const readings = readingsFor(win, inst)
  const rows = PG_QUERIES.map(q => {
    const rs = readings.get(q.id)
    const callsPerMin = meanOf(win, rs, 'calls')
    const avgMs = meanOf(win, rs, 'avg', r => r.calls) || q.avgProfile.baseline
    const load = meanOf(win, rs, 'load')
    const totalCalls = callsPerMin * win.pastMinutes
    return {
      ...q,
      callsPerMin,
      totalCalls,
      avgMs,
      totalMs: totalCalls * avgMs,
      load,
      rowsPerCall: q.rows,
      blocksHitPerCall: q.hit,
      blocksReadPerCall: q.read,
      tempBlocksWritten: Math.round(q.temp * totalCalls),
      waitLoad: Object.fromEntries(Object.entries(q.waits).map(([k, v]) => [k, load * v])),
    }
  })
  const total = rows.filter(r => !r.system).reduce((a, r) => a + r.load, 0) || 1
  const totalAll = rows.reduce((a, r) => a + r.load, 0) || 1
  const out = rows.map(r => ({ ...r, loadPct: (r.load / (r.system ? totalAll : total)) * 100 }))
  byInst.set(inst.id, out)
  return out
}

/** One query's series over the window: load, calls, latency and per-call figures. */
export function pgQuerySeries(win, instanceId, queryId) {
  const inst = pgInstance(instanceId)
  const q = pgQuery(queryId)
  if (!inst || !q) return null
  const rs = readingsFor(win, inst).get(q.id)
  const val = f => rs.map((r, i) => (r ? f(r, i) : null))
  return {
    load: seriesOf(win, val(r => round(r.load, 4))),
    callsPerMin: seriesOf(win, val(r => round(r.calls, 2))),
    avgMs: seriesOf(win, val(r => (r.calls > 0 ? round(r.avg, 2) : null))),
    rowsPerCall: seriesOf(win, val(r => (r.calls > 0 ? q.rows : null))),
    blocksHitPerCall: seriesOf(win, val((r, i) => (r.calls > 0 ? round(q.hit * (0.97 + 0.06 * noiseAt(q.callsProfile.seed + 11, win.buckets[i].t)), 1) : null))),
    blocksReadPerCall: seriesOf(win, val(r => (r.calls > 0 ? round(q.read, 2) : null))),
  }
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d

/* ============ Load, sliced ============ */

// What one query contributes to each layer of a slice: a map label → share.
function sliceShares(q, slice) {
  if (slice === 'wait_type') return q.waits
  if (slice === 'wait_event') {
    const out = {}
    for (const [type, share] of Object.entries(q.waits)) {
      for (const [ev, s] of PG_WAIT_EVENTS[type] ?? [[type, 1]]) out[`${type}: ${ev}`] = (out[`${type}: ${ev}`] ?? 0) + share * s
    }
    return out
  }
  if (slice === 'query') return { [q.id]: 1 }
  if (slice === 'database') return { [q.database]: 1 }
  if (slice === 'user') return { [q.user]: 1 }
  if (slice === 'application') return { [q.app]: 1 }
  if (slice === 'client') return { [q.client]: 1 }
  return q.waits
}

/**
 * The load chart's layers: production's `DB Load (average active sessions)`
 * by one slice. Every layer carries the window's average AAS and its share,
 * the two figures production's Waits & Dimensions table showed (D3), so the
 * legend and anything else read one aggregation. Layers sort by load (R6).
 *
 * `filter(q)` narrows which queries count (the strip's Database and User, or
 * one query for Query Detail). System queries never count toward load: the
 * collector's own sampling is not the database's work (R22).
 */
export function pgLoadForWindow(win, instanceId, slice = 'wait_type', filter = null) {
  const inst = pgInstance(instanceId)
  if (!inst) return null
  const readings = readingsFor(win, inst)
  const qs = PG_QUERIES.filter(q => !q.system && (!filter || filter(q)))
  const layerVals = new Map()
  for (const q of qs) {
    const rs = readings.get(q.id)
    const shares = sliceShares(q, slice)
    for (const [label, share] of Object.entries(shares)) {
      if (!layerVals.has(label)) layerVals.set(label, win.buckets.map(() => 0))
      const arr = layerVals.get(label)
      rs.forEach((r, i) => { if (r) arr[i] += r.load * share })
    }
  }
  const totalVals = win.buckets.map((_, i) => [...layerVals.values()].reduce((a, arr) => a + arr[i], 0))
  const meanArr = arr => {
    let sum = 0, dur = 0
    win.buckets.forEach((b, i) => { if (!b.future) { sum += arr[i] * b.durMin; dur += b.durMin } })
    return dur > 0 ? sum / dur : 0
  }
  const totalAas = meanArr(totalVals)
  const labelOf = key => (slice === 'query' ? PG_QUERY_INDEX[key]?.text ?? key : key)
  const layers = [...layerVals.entries()]
    .map(([key, arr]) => ({ key, label: labelOf(key), aas: meanArr(arr), series: seriesOf(win, arr.map(v => round(v, 4))) }))
    .filter(l => l.aas > 0.00005)
    .sort((a, b) => b.aas - a.aas || PG_WAIT_TYPES.indexOf(a.key) - PG_WAIT_TYPES.indexOf(b.key))
    .map(l => ({ ...l, pct: totalAas > 0 ? (l.aas / totalAas) * 100 : 0 }))
  return {
    layers,
    total: { aas: totalAas, series: seriesOf(win, totalVals.map(v => round(v, 4))) },
    vcpus: inst.vcpus,
  }
}

/* ============ Headline figures ============ */

/**
 * The instance's KPI row (D2): load, calls a second, average query latency
 * (weighted by calls, over application queries) and the most sessions blocked
 * at once in any snapshot of the window.
 */
export function pgKpisForWindow(win, instanceId, filter = null) {
  const inst = pgInstance(instanceId)
  if (!inst) return null
  const rows = pgQueriesForWindow(win, instanceId).filter(q => !q.system && (!filter || filter(q)))
  const load = rows.reduce((a, r) => a + r.load, 0)
  const calls = rows.reduce((a, r) => a + r.callsPerMin, 0)
  const weighted = rows.reduce((a, r) => a + r.callsPerMin * r.avgMs, 0)
  const blocking = pgBlockingForWindow(win, instanceId)
  return {
    load,
    loadPerVcpu: load / inst.vcpus,
    callsPerSec: calls / MIN,
    avgLatencyMs: calls > 0 ? weighted / calls : 0,
    peakBlocked: blocking.peakBlocked,
  }
}

/* ============ Snapshots and sessions ============ */

export const SNAPSHOT_SEC = 10

// The pile-up inside one minute of the episode, by the second it began
// (reference/production.md's tree): the holder takes the row at :03 and
// idles; transfer queues at :05; audit and payout queue behind transfer at
// :06; all release at :26. One minute in five the holder is away and transfer
// holds the row itself, so Locks › By query has two roots to rank.
function pileUpAt(tSec, inst) {
  const minute = Math.floor(tSec / MIN)
  const s = tSec - minute * MIN
  const pidBase = 5000 + ((minute * 7 + inst.seed) % 900) * 10 + 1
  const pattern = minute % 5 === 0 ? 'transfer-root' : 'holder-root'
  const startOf = MIN * minute
  const pids = { holder: pidBase, transfer: pidBase + 7, audit: pidBase + 8, payout: pidBase + 9 }
  return { s, minute, pattern, pids, startOf }
}

function lockSessionsAt(tSec, inst) {
  const { s, pattern, pids, startOf } = pileUpAt(tSec, inst)
  if (s < 3 || s >= 26) return []
  const ms = x => (startOf + x) * 1000
  const sess = []
  const q = key => QUERY_BY_KEY[key]
  const base = (key, pid) => ({
    pid, queryId: q(key).id, query: q(key).text, app: q(key).app, user: q(key).user, database: q(key).database, client: q(key).client,
    backendStartMs: ms(0) - 3_600_000, lockMode: null, lockedTable: null, blockingPids: [],
  })
  if (pattern === 'holder-root') {
    const idle = s >= 4
    sess.push({
      ...base('holder', pids.holder), state: idle ? 'idle in transaction' : 'active',
      waitType: idle ? 'Client' : null, waitEvent: idle ? 'ClientRead' : null,
      xactStartMs: ms(3), queryStartMs: ms(3), stateChangeMs: idle ? ms(3.002) : ms(3),
    })
    if (s >= 5) {
      sess.push({
        ...base('transfer', pids.transfer), state: 'active', waitType: 'Lock', waitEvent: 'transactionid', lockMode: 'ShareLock',
        xactStartMs: ms(5), queryStartMs: ms(5), stateChangeMs: ms(5), blockingPids: [pids.holder],
      })
    }
    if (s >= 6) {
      sess.push({
        ...base('audit', pids.audit), state: 'active', waitType: 'Lock', waitEvent: 'transactionid', lockMode: 'ShareLock',
        xactStartMs: ms(6), queryStartMs: ms(6), stateChangeMs: ms(6), blockingPids: [pids.transfer],
      })
      sess.push({
        ...base('payout', pids.payout), state: 'active', waitType: 'Lock', waitEvent: 'tuple', lockMode: 'ExclusiveLock', lockedTable: 'accounts',
        xactStartMs: ms(6), queryStartMs: ms(6), stateChangeMs: ms(6), blockingPids: [pids.transfer],
      })
    }
  } else {
    // transfer holds the row: it ran its update and idles before COMMIT.
    const idle = s >= 6
    sess.push({
      ...base('transfer', pids.transfer), state: idle ? 'idle in transaction' : 'active',
      waitType: idle ? 'Client' : null, waitEvent: idle ? 'ClientRead' : null,
      xactStartMs: ms(5), queryStartMs: ms(5), stateChangeMs: ms(6),
    })
    if (s >= 7) {
      sess.push({
        ...base('payout', pids.payout), state: 'active', waitType: 'Lock', waitEvent: 'transactionid', lockMode: 'ShareLock',
        xactStartMs: ms(7), queryStartMs: ms(7), stateChangeMs: ms(7), blockingPids: [pids.transfer],
      })
    }
  }
  return sess
}

// Pools that sit idle: pgbench's, the services', the reporting job's, and the
// collector's own connection (which is running its sample when it is read,
// and is a system session, not load: R22).
function idleSessionsAt(tSec, inst) {
  const owners = [
    ['postgres', 'oltp', 'appdb', '10.42.3.21', 4],
    ['order_svc', 'order-service', 'commerce', '10.42.7.31', inst.id === 'aurora-pg-insights' ? 3 : 0],
    ['shipment_svc', 'shipment-service', 'commerce', '10.42.7.44', inst.id === 'aurora-pg-insights' ? 2 : 0],
    ['reporting', 'reports', 'appdb', '10.42.3.23', 1],
  ]
  const out = []
  let pid = 700 + inst.seed
  for (const [user, app, database, client, n] of owners) {
    for (let k = 0; k < n; k++) {
      pid += 11
      out.push({
        pid, state: 'idle', waitType: 'Client', waitEvent: 'ClientRead', queryId: null, query: '', app, user, database, client,
        backendStartMs: (tSec - 7200 - k * 600) * 1000, xactStartMs: null, queryStartMs: (tSec - 1 - (k * 3) % 9) * 1000, stateChangeMs: (tSec - 1) * 1000,
        lockMode: null, lockedTable: null, blockingPids: [],
      })
    }
  }
  return out
}

// Everyone else who was active at the instant: as many sessions as the
// query's load says were busy, rounded by a deterministic coin.
function activeSessionsAt(tSec, inst) {
  const b = { t: tSec, ms: tSec * 1000, m: 0, durMin: 1, w: 0 }
  const out = []
  let pid = 880 + inst.seed
  for (const q of PG_QUERIES) {
    if (q.lock || q.system) continue
    const r = reading(q, inst, { ...b, t: tSec - (tSec % MIN) }, Math.floor(BASE_TIME.getTime() / 1000))
    const n = Math.floor(r.load + noiseAt(q.callsProfile.seed + 77 + inst.seed, tSec))
    for (let k = 0; k < n; k++) {
      pid += 3
      const age = Math.max(0.05, r.avg * (0.3 + 1.4 * noiseAt(q.callsProfile.seed + 91 + k, tSec)))
      const waitRoll = noiseAt(q.callsProfile.seed + 97 + k, tSec)
      let acc = 0
      let waitType = null
      for (const [type, share] of Object.entries(q.waits)) {
        acc += share
        if (waitRoll < acc) { waitType = type; break }
      }
      const events = PG_WAIT_EVENTS[waitType] ?? []
      const waitEvent = waitType && waitType !== 'CPU' ? events[Math.floor(noiseAt(q.callsProfile.seed + 99, tSec) * events.length)]?.[0] ?? null : null
      out.push({
        pid, state: 'active', waitType: waitType === 'CPU' ? null : waitType, waitEvent,
        queryId: q.id, query: q.text, app: q.app, user: q.user, database: q.database, client: q.client,
        backendStartMs: (tSec - 5400) * 1000, xactStartMs: tSec * 1000 - age - 2, queryStartMs: tSec * 1000 - age, stateChangeMs: tSec * 1000 - age,
        lockMode: null, lockedTable: null, blockingPids: [],
      })
    }
  }
  return out
}

/** Whether a snapshot instant falls in the episode. */
const inEpisode = (tSec, nowSec) => episodeShareOf(tSec, 1, nowSec) > 0

/**
 * One snapshot of pg_stat_activity: every session, each with what blocks it.
 * `chains` are the blocking chains in it, root first (D7), with `blocked`
 * counting every session under the root.
 */
export function pgSnapshotAt(instanceId, ms, nowSec = Math.floor(BASE_TIME.getTime() / 1000)) {
  const inst = pgInstance(instanceId)
  if (!inst) return null
  const tSec = Math.floor(ms / 1000)
  const lock = inEpisode(tSec, nowSec) ? lockSessionsAt(tSec, inst) : []
  const sessions = [...lock, ...activeSessionsAt(tSec, inst), ...idleSessionsAt(tSec, inst)]
  return { ms: tSec * 1000, sessions, chains: chainsOf(sessions) }
}

// Blocking chains: every session that blocks someone and is blocked by no one
// is a root; its tree is everyone waiting behind it, at any depth.
function chainsOf(sessions) {
  const byPid = new Map(sessions.map(s => [s.pid, s]))
  const waitersOf = new Map()
  for (const s of sessions) {
    for (const b of s.blockingPids) {
      if (!waitersOf.has(b)) waitersOf.set(b, [])
      waitersOf.get(b).push(s.pid)
    }
  }
  const roots = [...waitersOf.keys()].filter(pid => byPid.has(pid) && byPid.get(pid).blockingPids.length === 0)
  const build = (pid, depth) => {
    const kids = (waitersOf.get(pid) ?? []).map(k => build(k, depth + 1))
    const total = kids.reduce((a, k) => a + 1 + k.total, 0)
    return { pid, session: byPid.get(pid), depth, direct: kids.length, total, children: kids }
  }
  return roots.map(pid => build(pid, 0))
}

/**
 * The snapshots a window holds, newest first: one every 10 s, as the
 * collector takes them, thinned evenly to at most `max` so a week's picker
 * stays a list. `blockingOnly` keeps the ones with a blocking chain.
 */
export function pgSnapshotTimes(win, instanceId, { blockingOnly = false, max = 360 } = {}) {
  const inst = pgInstance(instanceId)
  if (!inst) return []
  const endSec = Math.min(win.end, win.nowSec)
  const first = Math.ceil(win.start / SNAPSHOT_SEC) * SNAPSHOT_SEC
  const last = Math.floor((endSec - 1) / SNAPSHOT_SEC) * SNAPSHOT_SEC
  const count = Math.max(0, Math.floor((last - first) / SNAPSHOT_SEC) + 1)
  if (blockingOnly) {
    const out = []
    for (let t = last; t >= first; t -= SNAPSHOT_SEC) {
      if (!inEpisode(t, win.nowSec)) continue
      if (lockSessionsAt(t, inst).some(s => s.blockingPids.length > 0)) out.push(t * 1000)
    }
    return thin(out, max)
  }
  const stride = Math.max(1, Math.ceil(count / max))
  const out = []
  for (let k = 0; k < count; k += stride) out.push((last - k * SNAPSHOT_SEC) * 1000)
  return out
}

const thin = (arr, max) => {
  if (arr.length <= max) return arr
  const stride = arr.length / max
  return Array.from({ length: max }, (_, i) => arr[Math.floor(i * stride)])
}

/** The snapshot nearest to `ms` inside the window, as a snapshot instant. */
export function pgNearestSnapshot(win, ms) {
  const endSec = Math.min(win.end, win.nowSec) - 1
  const t = Math.min(endSec, Math.max(win.start, Math.round(ms / 1000 / SNAPSHOT_SEC) * SNAPSHOT_SEC))
  return Math.floor(t / SNAPSHOT_SEC) * SNAPSHOT_SEC * 1000
}

/* ============ Blocking over a window ============ */

const blockingCache = new WeakMap()

/**
 * Blocking grouped over the window (D7, Datadog's Blocking Overview): every
 * root blocking query with the queries it blocked, and the chains themselves,
 * newest first. Built from the pile-up's schedule, one chain per pile-up, at
 * the snapshot where it was deepest (:20 into the minute) — what the collector
 * caught.
 */
export function pgBlockingForWindow(win, instanceId) {
  const inst = pgInstance(instanceId)
  const empty = { roots: [], chains: [], peakBlocked: 0, episode: null }
  if (!inst) return empty
  let byInst = blockingCache.get(win)
  if (!byInst) blockingCache.set(win, (byInst = new Map()))
  if (byInst.has(inst.id)) return byInst.get(inst.id)

  const episode = lockEpisodeIn(win)
  if (!episode) {
    byInst.set(inst.id, empty)
    return empty
  }
  const chains = []
  const firstMin = Math.ceil(episode.fromMs / 1000 / MIN)
  const lastMin = Math.floor((episode.toMs / 1000 - 26) / MIN)
  for (let minute = lastMin; minute >= firstMin; minute--) {
    const t = minute * MIN + 20
    if (t * 1000 > Math.min(win.end, win.nowSec) * 1000) continue
    const sessions = lockSessionsAt(t, inst)
    for (const c of chainsOf(sessions)) {
      const waits = []
      const walk = n => { for (const k of n.children) { waits.push({ queryId: k.session.queryId, waitMs: t * 1000 - k.session.queryStartMs, session: k.session }); walk(k) } }
      walk(c)
      const { pids } = pileUpAt(t, inst)
      chains.push({
        ms: t * 1000,
        startMs: minute * MIN * 1000 + (c.session.app === 'lock-holder' ? 3000 : 5000),
        rootPid: c.pid,
        rootQueryId: c.session.queryId,
        rootApp: c.session.app,
        waitEvent: c.children[0]?.session.waitEvent ?? null,
        waiters: c.total,
        maxWaitMs: Math.max(...waits.map(w => w.waitMs)),
        totalWaitMs: waits.reduce((a, w) => a + w.waitMs, 0),
        blockMs: 26_000 - (c.session.app === 'lock-holder' ? 3000 : 5000),
        waits,
        pids,
      })
    }
  }

  const roots = new Map()
  for (const ch of chains) {
    if (!roots.has(ch.rootQueryId)) {
      roots.set(ch.rootQueryId, { queryId: ch.rootQueryId, maxBlockMs: 0, occurrences: 0, lastSeenMs: 0, peakBlocked: 0, waiters: new Map() })
    }
    const r = roots.get(ch.rootQueryId)
    r.maxBlockMs = Math.max(r.maxBlockMs, ch.blockMs)
    r.occurrences += 1
    r.lastSeenMs = Math.max(r.lastSeenMs, ch.ms)
    r.peakBlocked = Math.max(r.peakBlocked, ch.waiters)
    for (const w of ch.waits) {
      if (!r.waiters.has(w.queryId)) r.waiters.set(w.queryId, { queryId: w.queryId, maxWaitMs: 0, occurrences: 0, lastSeenMs: 0 })
      const wr = r.waiters.get(w.queryId)
      wr.maxWaitMs = Math.max(wr.maxWaitMs, w.waitMs)
      wr.occurrences += 1
      wr.lastSeenMs = Math.max(wr.lastSeenMs, ch.ms)
    }
  }
  const out = {
    roots: [...roots.values()]
      .map(r => ({ ...r, waiters: [...r.waiters.values()].sort((a, b) => b.maxWaitMs - a.maxWaitMs) }))
      .sort((a, b) => b.maxBlockMs - a.maxBlockMs || b.occurrences - a.occurrences),
    chains,
    peakBlocked: chains.reduce((a, c) => Math.max(a, c.waiters), 0),
    episode,
  }
  byInst.set(inst.id, out)
  return out
}

/* ============ Samples of one query ============ */

/**
 * Production's Recent Samples for one query: the Logs records
 * (`event_name = db.server.query_sample`) of its sessions, newest first, one
 * row per sample (C4).
 */
export function pgSamplesForQuery(win, instanceId, queryId, { limit = 50 } = {}) {
  const inst = pgInstance(instanceId)
  const q = pgQuery(queryId)
  if (!inst || !q) return []
  const readings = readingsFor(win, inst).get(q.id)
  const live = win.buckets.map((b, i) => ({ b, r: readings[i] })).filter(x => x.r && x.r.calls > 0)
  if (live.length === 0) return []
  const row = pgQueriesForWindow(win, instanceId).find(r => r.id === q.id)
  const perMinute = Math.min(4, Math.max(0.4, (row?.load ?? 0) * 6))
  const times = spreadTimes(win, Math.min(limit, sampleCount(win, perMinute, { min: 12, max: limit })))
  const out = []
  times.forEach((ms, k) => {
    const tSec = Math.floor(ms / 1000)
    if (q.lock && !inEpisode(tSec, win.nowSec)) return
    const seed = q.callsProfile.seed + k
    const lockWait = q.waits.Lock && noiseAt(seed, 3) < q.waits.Lock
    const runningMs = Math.max(0.05, q.avgProfile.baseline * (0.25 + 1.5 * noiseAt(seed, 5)))
    let waitType = null, waitEvent = null
    if (lockWait) { waitType = 'Lock'; waitEvent = q.key === 'payout' ? 'tuple' : 'transactionid' } else {
      const roll = noiseAt(seed, 7)
      let acc = 0
      for (const [type, share] of Object.entries(q.waits)) {
        acc += share
        if (roll < acc) { waitType = type === 'CPU' ? null : type; break }
      }
      if (waitType) waitEvent = (PG_WAIT_EVENTS[waitType] ?? [[null]])[0][0]
    }
    out.push({
      id: `${q.id}:${tSec}:${k}`,
      ms: tSec * 1000 + (k % 1000),
      pid: 900 + ((seed * 13) % 4000),
      state: 'active',
      waitType,
      waitEvent,
      runningMs,
      blockedBy: lockWait ? [5000 + ((Math.floor(tSec / MIN) * 7 + inst.seed) % 900) * 10 + 1 + (q.key === 'transfer' ? 0 : 7)] : [],
      app: q.app,
      user: q.user,
      database: q.database,
      client: q.client,
      queryId: q.id,
      query: q.text,
    })
  })
  return out.sort((a, b) => b.ms - a.ms)
}

/* ============ Who calls it ============ */

/**
 * The services and applications that run queries here (D10): per service its
 * endpoints, executions and share of the database's load. Queries no service
 * traces are listed under their application_name, unlinked.
 */
export function pgCallersForWindow(win, instanceId, queryId = null) {
  const rows = pgQueriesForWindow(win, instanceId).filter(q => !q.system && (!queryId || q.id === queryId))
  const total = pgQueriesForWindow(win, instanceId).filter(q => !q.system).reduce((a, q) => a + q.load, 0) || 1
  const out = new Map()
  const add = (key, base, calls, load, endpoint) => {
    if (!out.has(key)) out.set(key, { ...base, executions: 0, load: 0, endpoints: new Map() })
    const r = out.get(key)
    r.executions += calls
    r.load += load
    if (endpoint) {
      const e = r.endpoints.get(endpoint) ?? { endpoint, executions: 0, load: 0 }
      e.executions += calls
      e.load += load
      r.endpoints.set(endpoint, e)
    }
  }
  for (const q of rows) {
    if (q.callers.length) {
      for (const c of q.callers) add(`svc:${c.service}`, { kind: 'service', name: c.service }, q.totalCalls * c.share, q.load * c.share, c.endpoint)
    } else {
      add(`app:${q.app}`, { kind: 'application', name: q.app }, q.totalCalls, q.load, null)
    }
  }
  return [...out.values()].map(r => ({
    ...r,
    loadPct: (r.load / total) * 100,
    endpoints: [...r.endpoints.values()].map(e => ({ ...e, loadPct: (e.load / total) * 100 })).sort((a, b) => b.load - a.load),
  }))
}

/* ============ Engine metrics (the Metrics tab) ============ */

const METRIC_PROFILES = {
  connections: { baseline: 14, noise: 0.12, seed: 4701 },
  txPerSec: { baseline: 21, noise: 0.1, seed: 4702 },
  cacheHitPct: { baseline: 99.1, noise: 0.004, seed: 4703, ceil: 100 },
  deadlocks: { baseline: 0.05, noise: 1.2, seed: 4704, floor: 0 },
  tempBytesPerSec: { baseline: 1_150_000, noise: 0.3, seed: 4705 },
  replicationLagMs: { baseline: 18, noise: 0.4, seed: 4706 },
  oldestXactSec: { baseline: 1.2, noise: 0.5, seed: 4707 },
  deadTuples: { baseline: 182_000, noise: 0.05, seed: 4708 },
  rowsFetchedPerSec: { baseline: 410_000, noise: 0.12, seed: 4709 },
  rowsReturnedPerSec: { baseline: 2_400, noise: 0.1, seed: 4710 },
}

/** The engine's own counters over the window, as `{ key: series }`. */
export function pgMetricsForWindow(win, instanceId) {
  const inst = pgInstance(instanceId)
  if (!inst) return null
  const out = {}
  for (const [key, p] of Object.entries(METRIC_PROFILES)) {
    const prof = { ...p, seed: p.seed + inst.seed, baseline: ['connections', 'cacheHitPct', 'replicationLagMs', 'oldestXactSec', 'deadTuples'].includes(key) ? p.baseline : p.baseline * inst.scale }
    out[key] = seriesOf(win, win.buckets.map((b) => {
      let v = sampleAt(prof, b)
      // The lock episode holds transactions open: the oldest one ages with it.
      if (key === 'oldestXactSec') v += 22 * bucketEpisode(b, win.nowSec)
      if (key === 'connections') v += 4 * bucketEpisode(b, win.nowSec)
      return round(v, key === 'cacheHitPct' ? 2 : 1)
    }))
  }
  out.summary = Object.fromEntries(Object.entries(METRIC_PROFILES).map(([key]) => {
    const vals = out[key].filter(p => p.value != null).map(p => p.value)
    return [key, vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : 0]
  }))
  out.summary.connectionsPeak = Math.max(0, ...out.connections.filter(p => p.value != null).map(p => p.value))
  return out
}

/* ============ The fleet ============ */

/** One row per instance, for the PostgreSQL page's Summary (D14). */
export function pgFleetForWindow(win) {
  return PG_INSTANCES.map(inst => {
    const k = pgKpisForWindow(win, inst.id)
    const m = pgMetricsForWindow(win, inst.id)
    const load = pgLoadForWindow(win, inst.id)
    return {
      id: inst.id, engine: `${inst.engine} ${inst.version}`, instanceClass: inst.instanceClass, vcpus: inst.vcpus,
      load: k.load, loadPerVcpu: k.loadPerVcpu, callsPerSec: k.callsPerSec, peakBlocked: k.peakBlocked,
      connections: m.summary.connections,
      loadSeries: load.total.series,
      callsSeries: seriesOf(win, win.buckets.map((b, i) => {
        if (b.future) return null
        const readings = readingsFor(win, inst)
        let sum = 0
        for (const q of PG_QUERIES) { if (!q.system) sum += readings.get(q.id)[i]?.calls ?? 0 }
        return round(sum / MIN, 2)
      })),
      connectionsSeries: m.connections,
    }
  })
}

/** The reference hour's figures, for tests and anything read at import. */
export const pgReference = {
  queries: pgQueriesForWindow(REFERENCE_WINDOW, 'aurora-pg-insights'),
  load: pgLoadForWindow(REFERENCE_WINDOW, 'aurora-pg-insights'),
}


/**
 * The snapshot a click on the load chart means (DESIGN.md D8): of the
 * snapshots inside the clicked bucket, the one with the most sessions at work
 * (the latest of those), because a reader clicks a spike to see what made it.
 * A wide bucket is sampled at 30 evenly spaced snapshots.
 */
export function pgBusiestSnapshotIn(win, instanceId, ms) {
  const inst = pgInstance(instanceId)
  if (!inst) return null
  const tSec = Math.floor(ms / 1000)
  const startSec = win.start + Math.floor((tSec - win.start) / win.step) * win.step
  const endSec = Math.min(startSec + win.step, win.end, win.nowSec)
  const first = Math.ceil(startSec / SNAPSHOT_SEC) * SNAPSHOT_SEC
  const count = Math.max(1, Math.floor((endSec - 1 - first) / SNAPSHOT_SEC) + 1)
  const stride = Math.max(1, Math.ceil(count / 30))
  let best = null
  for (let k = 0; k < count; k += stride) {
    const t = first + k * SNAPSHOT_SEC
    const busy = pgSnapshotAt(instanceId, t * 1000, win.nowSec).sessions.filter(x => x.state !== 'idle').length
    if (!best || busy >= best.busy) best = { t, busy }
  }
  return best ? best.t * 1000 : pgNearestSnapshot(win, ms)
}

/* ============ The services' side (DESIGN.md O3, J8) ============ */

// A service's PostgreSQL calls, as its DB tab lists a call: the verb and the
// table, as `SELECT payments.transactions` names a MySQL one.
const callLabel = q => `${(q.text.match(/^\s*(\w+)/)?.[1] ?? '').toUpperCase()} ${q.tables[0] ?? ''}`.trim()

function serviceCalls(serviceId) {
  const out = []
  for (const q of PG_QUERIES) {
    for (const c of q.callers) if (c.service === serviceId) out.push({ q, share: c.share, endpoint: c.endpoint })
  }
  return out
}

/**
 * The service DB tab's rows for a service's PostgreSQL calls, in that tab's
 * shape. `timeConsumedPct` is the call's share of all the time the tab's calls
 * take (rate × average), so a PostgreSQL call ranks where its time puts it
 * among the MySQL and Redis rows, whose published shares are left as they are.
 * The aurora instance is where these run. Empty for a service with none.
 */
export function pgServiceDbCallsForWindow(win, serviceId) {
  const calls = serviceCalls(serviceId)
  if (!calls.length) return []
  const rows = pgQueriesForWindow(win, PG_INSTANCES[0].id)
  const byLabel = new Map()
  for (const { q, share } of calls) {
    const r = rows.find(x => x.id === q.id)
    const label = callLabel(q)
    const prev = byLabel.get(label) ?? { endpoint: label, kind: 'postgres', rpm: 0, time: 0, pgQueryId: q.id, pgInstance: PG_INSTANCES[0].id, avgMs: r.avgMs }
    prev.rpm += r.callsPerMin * share
    prev.time += r.callsPerMin * share * r.avgMs
    byLabel.set(label, prev)
  }
  const list = [...byLabel.values()]
  const shared = dbEndpointsForWindow(win).reduce((a, r) => a + r.rpm * r.avg, 0)
  const total = shared + list.reduce((a, x) => a + x.time, 0) || 1
  return list.map(x => ({
    endpoint: x.endpoint, kind: 'postgres', pgQueryId: x.pgQueryId, pgInstance: x.pgInstance,
    timeConsumedPct: Math.round((x.time / total) * 1000) / 10,
    rpm: Math.round(x.rpm * 10) / 10,
    avg: Math.round((x.time / (x.rpm || 1)) * 10) / 10,
    p90: Math.round((x.time / (x.rpm || 1)) * 1.9),
    errPct: 0,
  }))
}

/** Their series, in the shape the DB tab's sampler returns: `{ endpoint, series }`. */
export function pgServiceDbSeriesForWindow(win, serviceId, key) {
  const calls = serviceCalls(serviceId)
  const byLabel = new Map()
  for (const { q, share } of calls) {
    const s = pgQuerySeries(win, PG_INSTANCES[0].id, q.id)
    const label = callLabel(q)
    const src = key === 'rpm' ? s.callsPerMin.map(p => ({ ...p, value: p.value == null ? null : p.value * share }))
      : key === 'avg' ? s.avgMs
        : s.callsPerMin.map(p => ({ ...p, value: p.value == null ? null : 0 }))
    const prev = byLabel.get(label)
    if (!prev) byLabel.set(label, src.map(p => ({ ...p })))
    else if (key === 'rpm') prev.forEach((p, i) => { if (p.value != null) p.value += src[i].value ?? 0 })
  }
  return [...byLabel.entries()].map(([endpoint, series]) => ({
    endpoint,
    series: series.map(p => ({ ...p, value: p.value == null ? null : Math.round(p.value * 100) / 100 })),
  }))
}

/** The service's own endpoints that make one of its PostgreSQL calls, as the DB tab's callers. */
export function pgServiceDbCallers(win, serviceId, endpoint) {
  const calls = serviceCalls(serviceId).filter(c => callLabel(c.q) === endpoint)
  const rows = pgQueriesForWindow(win, PG_INSTANCES[0].id)
  const out = calls.map(({ q, share, endpoint: ep }) => {
    const r = rows.find(x => x.id === q.id)
    return { endpoint: ep, kind: 'web', rpm: Math.round(r.callsPerMin * share * 10) / 10, avg: Math.round(r.avgMs * 10) / 10, errPct: 0, time: r.callsPerMin * share * r.avgMs }
  })
  const total = out.reduce((a, x) => a + x.time, 0) || 1
  return out.map(({ time, ...x }) => ({ ...x, timeConsumedPct: Math.round((time / total) * 100) }))
}
