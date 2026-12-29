// The rule page's own logic, on the seeded incident (docs/alerts/DESIGN.md D5,
// D14). The risks are quiet ones: a notification link that re-centres the
// range when it should not (or stays put when it is old), a banner whose
// numbers drift from the words describe.js uses everywhere else, an alert_id
// that names an instance's other tier and finds no row, a state strip that
// leaves a gap or overlaps itself, and bands that are not the rule's tiers.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ReferenceArea, ReferenceLine } from 'recharts'
import { resolveWindow, REFERENCE_WINDOW } from '@/data/timeWindow'
import { createAlertsStore, alertsFor } from '@/utils/alerts/store'
import { formatElapsed, formatValue, formatThreshold, multipleText } from '@/utils/alerts/describe'
import { draftFromPayload, ruleFromDraft } from '@/utils/alerts/editorDraft'
import { alertPayloadForMonitor } from '@/utils/alerts/editorPayloads'
import { logRows } from '@/utils/alerts/notificationLog'
import {
  notifyRange, NOTIFY_STALE_SEC, bannerSentence, rootCauseFor, crossedTier, instanceRows, rowForAlertId, seriesName,
  stripSegments, incidentsStarted, recentEvents, shiftedWindow, sendCounts, stretchesToNow,
} from './rulePage.js'
import { seriesTrend } from '@/components/alerts/list/ruleDisplay'
import { tierBands } from './ruleOverlays.jsx'
import { ruleChartModel, firingShades } from './chartModel.js'

const win = resolveWindow({ kind: 'preset', value: '1h' })
const nowSec = win.nowSec
const alerts = alertsFor(createAlertsStore({ storage: null }).getState(), win)
const view = id => alerts.byId(id)

// ---------- notifyTime (production §1.3) ----------

test('an old notification link moves the range to the hour around it, as an absolute range', () => {
  const notifyTime = win.end - 2 * 3600
  assert.deepEqual(notifyRange(notifyTime, win.end), {
    kind: 'absolute', from: (notifyTime - 1800) * 1000, to: (notifyTime + 1800) * 1000,
  })
})

test('a recent link leaves the range alone, up to and including 35 minutes after it', () => {
  assert.equal(notifyRange(win.end - 600, win.end), null)
  assert.equal(notifyRange(win.end - NOTIFY_STALE_SEC, win.end), null, 'exactly 35 minutes is not yet old')
  assert.ok(notifyRange(win.end - NOTIFY_STALE_SEC - 1, win.end), 'one second more is')
  // An absolute range that already ends near the notification is not moved.
  assert.equal(notifyRange(1_760_000_000, 1_760_000_000 + 1200), null)
  for (const bad of [null, undefined, NaN, 'x']) assert.equal(notifyRange(bad, win.end), null)
})

// ---------- the banner ----------

test('the banner sentence says how long, the reading against the crossed threshold, and the cause, in describe.js\'s words', () => {
  const v = view(501)
  assert.equal(v.state, 'firing')
  assert.equal(v.severity, 'critical')
  const s = bannerSentence(v, nowSec, rootCauseFor(v.scope.service))
  const expected = `Firing for ${formatElapsed(nowSec - v.since)}. `
    + `${formatValue(v, v.value)} now, ${multipleText(v)} the ${formatThreshold(v, v.tiers.critical.threshold)} threshold. `
    + 'Likely cause: Redis connection pool exhaustion (redis.0).'
  assert.equal(s.text, expected)
  // The incident is 22 minutes old; the rule waits 5 minutes before firing.
  assert.ok(nowSec - v.since >= 15 * 60 && nowSec - v.since <= 18 * 60, `fired ${(nowSec - v.since) / 60} minutes ago`)
  assert.ok(v.value > 10 && v.value < 20, `about 14% now: ${v.value}`)
})

test('a warning rule crosses its warning tier; a rule that is not firing has no banner sentence', () => {
  const demo = view(437)
  assert.equal(demo.severity, 'warning')
  assert.equal(crossedTier(demo).severity, 'warning')
  assert.match(bannerSentence(demo, nowSec, null).text, /the 0\.1% threshold\.$/)
  for (const id of [503, 510, 512, 513, 427]) assert.equal(bannerSentence(view(id), nowSec), null, String(id))
  assert.equal(rootCauseFor('notify-service'), null)
  assert.equal(rootCauseFor('order-service'), 'Downstream call to payment-service')
})

// ---------- instances and alert_id ----------

test('instances are one row per label set, worst first, with every alert id of the series on its row', () => {
  const v = view(515)
  const rows = instanceRows(v, alerts.seriesFor(515))
  assert.ok(rows.length >= 3)
  assert.equal(new Set(rows.map(r => r.name)).size, rows.length, 'one row per series')
  for (const a of v.rule.alerts) {
    const row = rowForAlertId(rows, a.id)
    assert.ok(row, `alert ${a.id} finds its row`)
    assert.equal(row.labels['host.name'], a.labels['host.name'])
  }
  const rank = r => ({ critical: 0, warning: 1, pending: 2 }[r.state === 'firing' ? r.severity : r.state] ?? 3)
  for (let i = 1; i < rows.length; i++) assert.ok(rank(rows[i - 1]) <= rank(rows[i]), 'worst first')
})

test('a row says what its series reads now, in alert or not, whatever range the chart covers', () => {
  const past = resolveWindow({ kind: 'absolute', from: (nowSec - 6 * 3600) * 1000, to: (nowSec - 3 * 3600) * 1000 })
  const then = alertsFor(createAlertsStore({ storage: null }).getState(), past)
  const cpu = view(515)
  const now = new Map(cpu.readings.map(r => [r.labels['host.name'], r.value]))
  const rows = instanceRows(then.byId(515), then.seriesFor(515))
  assert.equal(rows.length, now.size)
  for (const r of rows) assert.equal(r.value, now.get(r.labels['host.name']), r.name)
  const quiet = rows.filter(r => r.state === 'ok')
  assert.ok(quiet.some(r => r.value !== r.points.findLast(p => p.value != null).value), 'the line ended three hours ago, on another reading')
  for (let i = 1; i < quiet.length; i++) assert.ok(quiet[i - 1].value >= quiet[i].value, 'the busiest first')
})

test('an alert_id for the warning tier of a series firing critical lands on the same row', () => {
  const v = view(501)
  const rows = instanceRows(v, alerts.seriesFor(501))
  assert.equal(rows.length, 1)
  const ids = v.rule.alerts.map(a => a.id)
  assert.equal(ids.length, 2, 'a warning and a critical alert for one series')
  for (const id of ids) assert.equal(rowForAlertId(rows, id), rows[0])
  assert.equal(rowForAlertId(rows, '123'), null)
  assert.equal(rowForAlertId(rows, null), null)
})

// ---------- a rule over monitors ----------
//
// A monitor's series carries the monitor's `group`, which is also what the
// evaluator calls the rule's own group on every alert.

// Monitor 20, Payment API health in the group Cubedemo Shop, is down as the demo loads.
const monitors = createAlertsStore({ storage: null }).getState().monitors
const DOWN = monitors.find(m => m.id === 20)
// The rule its page makes, over `query` when one is given, as the pages read it.
function monitorRule(query = null, patch = {}) {
  const store = createAlertsStore({ storage: null })
  const made = ruleFromDraft(draftFromPayload(alertPayloadForMonitor(DOWN)))
  const config = { ...made.config, ...(query ? { model: null } : null), receiver_group_ids: [11] }
  const { rule } = store.actions.saveRule({ ...made, ...(query ? { query: `${query} == 0` } : null), config, ...patch })
  const all = alertsFor(store.getState(), win)
  return { v: all.byId(rule.id), series: all.seriesFor(rule.id), log: all.log.filter(r => r.rule_id === rule.id), all }
}

test('a monitor\'s rule that fires is one instance, called what its line on the chart is called', () => {
  const { v, series } = monitorRule()
  assert.equal(v.state, 'firing')
  assert.equal(series.length, 1)
  const rows = instanceRows(v, series)
  assert.deepEqual(rows.map(r => [r.state, r.name]), [['firing', seriesName(series[0], v)]], 'not a second, Normal, row for the same monitor')
  assert.deepEqual(rows[0].labels, { id: '20', group: DOWN.group_name, name: DOWN.name })
  assert.ok(rows[0].points.length > 1, 'its line is drawn in the row')
  assert.equal(rowForAlertId(rows, v.rule.alerts[0].id), rows[0])
  assert.equal(ruleChartModel({ view: v, series, selected: rows[0].name }).drawnIndex, 0)
})

test('a rule over every monitor has a row for each, and picking one isolates its line', () => {
  const { v, series, log, all } = monitorRule('max(cube_synthetic_monitor) by (id, group, name)', { groupingDisable: true })
  const rows = instanceRows(v, series)
  assert.ok(series.length > 2 && v.instances.length > 0)
  assert.equal(rows.length, series.length)
  assert.equal(rows.filter(r => r.state === 'firing').length, v.instances.filter(i => i.state === 'firing').length)
  for (const row of rows) assert.equal(seriesName(series[ruleChartModel({ view: v, series, selected: row.name }).drawnIndex], v), row.name)
  // The list's row for an alert draws that monitor's line, not the first one read.
  for (const inst of v.instances) {
    const own = series.find(s => s.labels.id === inst.labels.id)
    assert.deepEqual(seriesTrend(v, all.seriesFor, inst.labels).points, own.points.filter(p => p.value != null))
  }
  // A send names its series in the same words, so it can open it.
  const [sent] = logRows(log, { views: all.rules }).filter(r => r.labels.id === '20')
  assert.equal(sent.instanceId, v.instances.find(i => i.labels.id === '20').id)
})

test('a rule over groups of monitors keeps the groups apart', () => {
  const { v, series } = monitorRule('min(cube_synthetic_monitor) by (group)')
  assert.ok(series.length > 1)
  const rows = instanceRows(v, series)
  assert.deepEqual(rows.map(r => r.labels.group).sort(), series.map(s => s.labels.group).sort())
  assert.ok(rows.some(r => r.state === 'firing' && r.labels.group === DOWN.group_name))
})

test('a monitor\'s banner says it is failing; a reading with no multiple says the condition it met', () => {
  const { v } = monitorRule()
  assert.equal(bannerSentence(v, nowSec).text, `Firing for ${formatElapsed(nowSec - v.since)}. ${DOWN.name} is failing its checks.`)
  // Over several monitors there is no one name to give.
  const every = monitorRule('max(cube_synthetic_monitor) by (id, group, name)').v
  assert.match(bannerSentence(every, nowSec).text, /\. 0 now, critical when equal to 0\.$/)
  // And a rule that fires while the monitor is up is not about it failing.
  assert.match(bannerSentence({ ...v, value: 1, tiers: { warning: null, critical: { op: '==', threshold: 1 } } }, nowSec).text, /\. 1 now, critical when equal to 1\.$/)
})

// ---------- the state strip ----------

test('the strip covers the window without gaps: OK, then pending, then firing, until now', () => {
  const v = view(501)
  const lane = alerts.timeline.find(t => String(t.ruleId) === '501').intervals
  const segs = stripSegments(lane, win, nowSec)
  assert.deepEqual(segs.map(s => s.key), ['ok', 'pending', 'warning', 'critical'].filter(k => segs.some(s => s.key === k)))
  assert.equal(segs[0].from, win.start)
  for (let i = 1; i < segs.length; i++) assert.equal(segs[i].from, segs[i - 1].to, 'abutting')
  const last = segs[segs.length - 1]
  assert.equal(last.key === 'future' ? segs[segs.length - 2].key : last.key, 'critical')
  const width = segs.reduce((a, s) => a + s.widthPct, 0)
  assert.ok(Math.abs(width - 100) < 1e-6, `${width}%`)
  assert.equal(segs.find(s => s.key === 'critical').tone, v.tone)
  for (const s of segs) assert.match(s.tone, /^(healthy|info|warning|critical|neutral)$/)
})

test('a paused rule, one that cannot evaluate and one with no data are one segment that says so', () => {
  for (const [id, key] of [[427, 'paused'], [513, 'error'], [512, 'nodata']]) {
    const segs = stripSegments([], win, nowSec, view(id).state)
    assert.equal(segs[0].key, key, String(id))
    assert.equal(segs[0].tone, 'neutral')
  }
})

// ---------- counts ----------

test('incidents count firing that began in the range; an escalation is the same incident', () => {
  const ivs = [
    { state: 'pending', start: 100, end: 400 },
    { state: 'firing', severity: 'warning', start: 400, end: 500 },
    { state: 'firing', severity: 'critical', start: 500, end: 900 },
    { state: 'firing', severity: 'warning', start: 1200, end: null },
  ]
  assert.equal(incidentsStarted(ivs, 0, 2000), 2)
  assert.equal(incidentsStarted(ivs, 450, 2000), 1, 'one began before the range')
  assert.equal(incidentsStarted([{ state: 'firing', start: 0, end: 50, openStart: true }], 0, 100), 0, 'already open when we looked')
  const lane = alerts.timeline.find(t => String(t.ruleId) === '501').intervals
  assert.equal(incidentsStarted(lane, win.start, nowSec), 1, 'the payment incident')
})

test('a stretch that began with the minute in progress is counted by a window that ends on it', () => {
  const at = { start: 1000 * 60, end: 1060 * 60 }
  const now = at.end + 40
  const lane = [{ state: 'pending', start: at.end - 60, end: at.end }]
  const firing = { state: 'firing', severity: 'critical', since: at.end, sinceOpen: false }
  const { intervals, to } = stretchesToNow(lane, firing, at, now)
  assert.equal(incidentsStarted(intervals, at.start, to), 1)
  const events = view => { const s = stretchesToNow(lane, view, at, now); return recentEvents({ intervals: s.intervals, view, from: at.start, to: s.to }).map(e => e.kind) }
  assert.deepEqual(events(firing), ['fired', 'pending'])
  assert.deepEqual(events({ state: 'pending', since: at.end, sinceOpen: false }), ['pending', 'pending'])

  // Not one the timeline has already, one it cannot date, or a window in the past.
  const same = (view, win, why) => assert.deepEqual(stretchesToNow(lane, view, win, now), { intervals: lane, to: win.end }, why)
  same({ ...firing, since: at.end - 60 }, at, 'began inside the window')
  same({ ...firing, sinceOpen: true }, at, 'was on before the history')
  same({ ...firing, state: 'ok' }, at, 'over')
  same(firing, { start: at.start - 3600, end: at.end - 60 }, 'a window that ended before it')
})

test('the previous period is the same window one span back, bucket for bucket, before the incident', () => {
  const prev = shiftedWindow(win, win.end - win.start)
  assert.equal(prev.buckets.length, win.buckets.length)
  assert.equal(prev.start, win.start - (win.end - win.start))
  for (let i = 0; i < win.buckets.length; i++) assert.equal(prev.buckets[i].t, win.buckets[i].t - (win.end - win.start))
  assert.ok(prev.buckets.every(b => b.w === 0), 'the hour before the last one never saw the pool fail')
  assert.ok(REFERENCE_WINDOW.buckets.some(b => b.w > 0))
})

// ---------- recent events and sends ----------

test('recent events are newest first: fired and escalated from the lane, each send from the log', () => {
  const v = view(501)
  const lane = alerts.timeline.find(t => String(t.ruleId) === '501').intervals
  const log = alerts.log.filter(r => String(r.rule_id) === '501')
  const events = recentEvents({ intervals: lane, log, view: v, from: win.start, to: nowSec, lookups: alerts.lookups, limit: 20 })
  for (let i = 1; i < events.length; i++) assert.ok(events[i - 1].t >= events[i].t, 'newest first')
  const kinds = new Set(events.map(e => e.kind))
  for (const k of ['pending', 'notified']) assert.ok(kinds.has(k), `${k}: ${[...kinds]}`)
  assert.ok(kinds.has('fired') || kinds.has('escalated'))
  assert.ok(events.some(e => /Payments on-call · Slack/.test(e.text)), events.map(e => e.text).join(' | '))
  const counts = sendCounts(log, win.start, nowSec)
  assert.equal(counts.sent, log.filter(r => r.status === 'SUCCESS').length)
})

// ---------- the chart ----------

test('the bands are the rule\'s stored tiers: good below 1%, amber to 3%, red above', () => {
  const v = view(501)
  const els = tierBands(v)
  const zones = els.filter(e => e.type === ReferenceArea)
  const rules = els.filter(e => e.type === ReferenceLine)
  assert.deepEqual(zones.map(z => [z.props.y1, z.props.y2 ?? null, z.props.fill]), [
    [0, v.tiers.warning.threshold, 'var(--healthy)'],
    [v.tiers.warning.threshold, v.tiers.critical.threshold, 'var(--warning)'],
    [v.tiers.critical.threshold, null, 'var(--critical)'],
  ])
  assert.deepEqual(rules.map(r => [r.props.y, r.props.label.value]), [[1, '1%'], [3, '3%']])
  // A lone critical tier at "== 0" (a monitor down) is a rule, not a zone.
  const synthetic = tierBands(view(426))
  assert.deepEqual(synthetic.map(e => e.type), [ReferenceLine])
  assert.equal(synthetic[0].props.stroke, 'var(--critical)')
  assert.deepEqual(tierBands(view(510)), [], 'an anomaly rule draws its expected range instead')
})

test('the chart keeps both tiers in view, draws series in palette colours, and shades only firing', () => {
  const v = view(501)
  const series = alerts.seriesFor(501)
  const m = ruleChartModel({ view: v, series, compare: series.map(s => ({ ...s, points: s.previousPoints })) })
  assert.ok(m.yTop >= 3 * 1.2, `top ${m.yTop}`)
  assert.ok(m.axisTop >= Math.max(...series[0].points.map(p => p.value ?? 0)))
  assert.equal(m.compareKey, 'ep1', 'the previous period rides past the legend rows')
  assert.equal(m.colorFor(1), m.colorFor(0), 'in its series\' colour')
  assert.doesNotMatch(m.colorFor(0), /#(22C55E|F59E0B|EF4444)/i, 'never a status hue')
  assert.equal(m.formatLabel('', undefined), 'Previous period')
  const lane = alerts.timeline.find(t => String(t.ruleId) === '501').intervals
  const shades = firingShades(lane, nowSec)
  assert.ok(shades.length >= 1)
  assert.ok(shades.every(s => s.tone === 'critical' || s.tone === 'warning'))
})
