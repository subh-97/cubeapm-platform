// The Dashboards store: edits survive a reload, a delete can be undone, ids
// are never reused, and a new seed version drops edits made against the old.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDashboardsStore, applyOverlay } from './store.js'
import { DASHBOARDS_SEED_VERSION, dashboardsSeed } from '@/data/dashboards'
import { readVarValues, writeVarValues } from './url.js'

const memoryStorage = () => {
  const m = new Map()
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: m }
}

test('an overlay replaces, removes and adds by id', () => {
  const out = applyOverlay([{ id: 1, t: 'a' }, { id: 2, t: 'b' }], { 1: { id: 1, t: 'A' }, 2: null, 9: { id: 9, t: 'new' } })
  assert.deepEqual(out.map(d => d.t), ['A', 'new'])
})

test('the seed opens on three dashboards, none of them in a group', () => {
  const seed = dashboardsSeed()
  assert.equal(seed.length, 3)
  assert.ok(seed.every(d => !('group' in (d.config ?? {}))))
  for (const d of seed) for (const p of d.panels) assert.ok(p.layout.x + p.layout.w <= 12, `${d.title} / ${p.title} fits the grid`)
})

test('a saved dashboard gets a fresh id and numeric panel ids, and survives a reload', () => {
  const storage = memoryStorage()
  const store = createDashboardsStore({ storage })
  const { dashboard } = store.actions.save({ id: null, title: 'Mine', config: { group: 'X', permissionMode: 'role' }, permissions: [], variables: [], panels: [{ id: 'p-1', type: 'markdown', title: 'n', layout: { x: 0, y: 0, w: 4, h: 4 }, config: {} }] })
  assert.ok(dashboard.id > 103)
  assert.deepEqual(dashboard.config, { permissionMode: 'role' }, 'a group from before groups were removed is dropped on save')
  assert.equal(typeof dashboard.panels[0].id, 'number')
  const again = createDashboardsStore({ storage })
  assert.equal(again.byId(dashboard.id).title, 'Mine')
})

test('a delete is undone exactly, and a later dashboard never takes the freed id', () => {
  const store = createDashboardsStore({ storage: memoryStorage() })
  const { dashboard: a } = store.actions.save({ id: null, title: 'a', panels: [] })
  const undo = store.actions.remove(a.id)
  assert.equal(store.byId(a.id), null)
  const { dashboard: b } = store.actions.save({ id: null, title: 'b', panels: [] })
  assert.notEqual(b.id, a.id)
  undo()
  assert.equal(store.byId(a.id).title, 'a')
  assert.equal(store.actions.remove(99999), null, 'deleting nothing changes nothing')
})

test('edits made against an older seed version are dropped', () => {
  const storage = memoryStorage()
  storage.setItem('cubeapm.dashboards.edits', JSON.stringify({ version: DASHBOARDS_SEED_VERSION - 1, overlay: { 101: null } }))
  const store = createDashboardsStore({ storage })
  assert.ok(store.byId(101), 'the seed dashboard is back')
})

test('a variable selection reads from and writes to ?var-name=, keeping other parameters', () => {
  const vars = [{ name: 'service', initialValue: { items: ['payment-service'] } }, { name: 'env', multi: true }]
  assert.deepEqual(readVarValues('', vars), { service: ['payment-service'], env: [] })
  assert.deepEqual(readVarValues('?var-service=a&var-env=x&var-env=y', vars), { service: ['a'], env: ['x', 'y'] })
  assert.equal(writeVarValues('?panel=3&var-service=old', { service: ['b'], env: ['x', 'y'] }), '?panel=3&var-service=b&var-env=x&var-env=y')
})
