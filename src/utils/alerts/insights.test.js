// Insights (insights.js; docs/alerts/DESIGN.md D11): its numbers are the
// timeline's, every rule is listed, and each flag trips exactly at its edge.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWindow } from '@/data/timeWindow'
import { alertsSeed, ruleDefsFor, alertStatsForWindow, ruleTimelineForWindow, previousWindowOf } from '@/data/alerts'
import { alertsFor } from './store'
import { insightFlags, insightRows, insightsSummary, insightsCsv, topIncidents, byGroup } from './insights'

const state = alertsSeed()
const defs = ruleDefsFor(state)
const DAY = resolveWindow({ kind: 'preset', value: '24h' })
const { rules: views } = alertsFor(state, null)

test('incidents and time firing are the timeline\'s, over the same range', () => {
  const timeline = new Map(ruleTimelineForWindow(DAY, defs, state).map(t => [t.ruleId, t]))
  const end = Math.min(DAY.end, DAY.nowSec)
  for (const s of alertStatsForWindow(DAY, defs, state)) {
    const firing = (timeline.get(s.ruleId)?.intervals ?? []).filter(iv => iv.state === 'firing')
    const sec = firing.reduce((a, iv) => a + Math.min(iv.end ?? end, end) - Math.max(iv.start, DAY.start), 0)
    assert.ok(Math.abs(sec - s.firingSec) <= 1, `${s.ruleId}: ${sec} vs ${s.firingSec}`)
    // A warning running straight into a critical is one incident; one already firing when the range opens is not counted.
    let starts = 0
    firing.forEach((iv, i) => { if (iv.start >= DAY.start && !iv.openStart && firing[i - 1]?.end !== iv.start) starts++ })
    assert.equal(s.incidents, starts, String(s.ruleId))
  }
})

test('each flag trips exactly at its edge', () => {
  const base = { spanSec: 3600, firingPct: 0, incidents: 0, medianSec: null, active: true }
  assert.equal(insightFlags({ ...base, firingPct: 49.99 }).alwaysFiring, false)
  assert.equal(insightFlags({ ...base, firingPct: 50 }).alwaysFiring, true)
  const flap = { ...base, incidents: 6, medianSec: 599 }
  assert.equal(insightFlags(flap).flapping, true)
  assert.equal(insightFlags({ ...flap, incidents: 5 }).flapping, false)
  assert.equal(insightFlags({ ...flap, medianSec: 600 }).flapping, false)
  assert.equal(insightFlags({ ...flap, spanSec: 6 * 3600 }).flapping, false, '6 in 6 hours is one an hour, not flapping')
  assert.equal(insightFlags({ ...flap, spanSec: 1.5 * 3600 }).flapping, true, '6 in 90 minutes is 4 an hour')
  const quiet = { ...base, spanSec: 86400, active: false }
  assert.equal(insightFlags(quiet).neverFired, true)
  assert.equal(insightFlags({ ...quiet, spanSec: 86399 }).neverFired, false)
  assert.equal(insightFlags({ ...quiet, active: true }).neverFired, false, 'a rule that went pending is alive')
  assert.equal(insightFlags({ ...quiet, error: true }).neverFired, false)
  assert.deepEqual(insightFlags({ paused: true, spanSec: 86400, firingPct: 100, incidents: 9, medianSec: 1, active: false }), { alwaysFiring: false, flapping: false, neverFired: false })
})

test('every rule is listed, the noisy first, with its change against the previous period', () => {
  const rows = insightRows(views, alertStatsForWindow(DAY, defs, state), alertStatsForWindow(previousWindowOf(DAY), defs, state))
  assert.equal(rows.length, views.length)
  assert.equal(rows[0].id, 508, 'the chronic rule leads: always firing')
  assert.ok(rows[0].flags.alwaysFiring)
  assert.equal(rows[1].id, 509, 'then the flapping one')
  assert.ok(rows[1].flags.flapping)
  assert.equal(rows.find(r => r.id === 503).flags.neverFired, false, 'a pending rule is not dead')
  assert.ok(rows.every(r => r.deltas && Number.isFinite(r.deltas.incidents)))
  assert.ok(rows.filter(r => r.paused).every(r => !Object.values(r.flags).some(Boolean)))
  const pay = rows.find(r => r.id === 501)
  assert.equal(pay.deltas.incidents, pay.incidents, 'the incident is new: nothing the day before')
  const summary = insightsSummary(rows)
  assert.equal(summary.incidents, rows.reduce((a, r) => a + r.incidents, 0))
  assert.ok(summary.alwaysFiring >= 1 && summary.flagged >= 2)
  const csv = insightsCsv(rows).split('\n')
  assert.equal(csv[0], 'id,group,name,incidents,firing_minutes,firing_pct,median_incident_minutes,notifications,failed,flags')
  assert.equal(csv.length, rows.length + 1)
  assert.match(csv[1], /^"508","Platform","notify-service slow sends",.*"Always firing"$/)
})

test('Most incidents: the five that fired most, none that never fired', () => {
  const rows = insightRows(views, alertStatsForWindow(DAY, defs, state))
  const top = topIncidents(rows)
  assert.ok(top.length <= 5)
  assert.ok(top.every(r => r.incidents > 0), 'a rule that never fired ranks nothing')
  for (let i = 1; i < top.length; i++) assert.ok(top[i - 1].incidents >= top[i].incidents, 'largest first')
  assert.equal(top[0].incidents, Math.max(...rows.map(r => r.incidents)), 'the noisiest leads')
  assert.equal(top.length, Math.min(5, rows.filter(r => r.incidents > 0).length))
})

test('By group: each group its alerts rolled up, by firing time, firing groups only', () => {
  const rows = insightRows(views, alertStatsForWindow(DAY, defs, state))
  const groups = byGroup(rows)
  assert.ok(groups.length >= 1)
  assert.ok(groups.every(g => g.firingSec > 0 && g.alerts >= 1), 'only groups that fired, each counting its alerts')
  for (let i = 1; i < groups.length; i++) assert.ok(groups[i - 1].firingSec >= groups[i].firingSec, 'most firing first')
  // a group's figures are the sum across its rules (every rule, fired or not)
  const g0 = groups[0]
  const mine = rows.filter(r => r.group === g0.group)
  assert.equal(g0.alerts, mine.length)
  assert.equal(g0.incidents, mine.reduce((a, r) => a + r.incidents, 0))
  assert.equal(g0.firingSec, mine.reduce((a, r) => a + r.firingSec, 0))
  // every firing second lands in exactly one group (the dropped groups fired none)
  assert.equal(groups.reduce((a, g) => a + g.firingSec, 0), rows.reduce((a, r) => a + r.firingSec, 0))
})

test('ties break deterministically, so the ranked lists never depend on sort stability', () => {
  // topIncidents: a clear leader, then five rules level on incidents. The cap of
  // five falls on the tie, which name order (not sort stability) settles.
  const inc = (name, incidents) => ({ id: name, name, group: 'G', incidents, firingSec: 1 })
  const top = topIncidents([inc('zeta', 9), inc('echo', 3), inc('bravo', 3), inc('delta', 3), inc('alpha', 3), inc('charlie', 3)])
  assert.equal(top[0].name, 'zeta', 'the leader leads, tie-break aside')
  assert.deepEqual(top.slice(1).map(t => t.name), ['alpha', 'bravo', 'charlie', 'delta'], 'the tie is taken by name; echo is cut by the cap')
  // byGroup: equal firing time breaks by incidents, then by group name.
  const grp = (group, incidents, firingSec) => ({ id: group, name: group, group, incidents, firingSec })
  const g = byGroup([grp('A', 2, 100), grp('C', 5, 100), grp('B', 5, 100)])
  assert.deepEqual(g.map(x => x.group), ['B', 'C', 'A'], 'more incidents first, then name')
})

test('the ranked lists are empty when nothing fired', () => {
  const r = (group, incidents, firingSec) => ({ id: group, name: group, group, incidents, firingSec })
  assert.deepEqual(topIncidents([]), [])
  assert.deepEqual(byGroup([]), [])
  // a rule (or group) that exists but never fired ranks nothing — not a zero-length bar
  assert.deepEqual(topIncidents([r('G', 0, 0)]), [])
  assert.deepEqual(byGroup([r('G', 0, 0)]), [])
})

test('By group caps to the top N when asked, and returns the whole roll-up without', () => {
  const r = (group, firingSec) => ({ id: group, name: group, group, incidents: 1, firingSec })
  const rows = [r('A', 60), r('B', 50), r('C', 40), r('D', 30), r('E', 20), r('F', 10)]
  assert.equal(byGroup(rows).length, 6, 'the whole roll-up by default (so the sum stays whole)')
  assert.deepEqual(byGroup(rows, 5).map(g => g.group), ['A', 'B', 'C', 'D', 'E'], 'the five that fired longest; the sixth is dropped')
})
