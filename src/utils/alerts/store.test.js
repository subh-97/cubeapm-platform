// The Alerts store (docs/alerts/DESIGN.md D15, D16; signed off as Q9). Risks:
// an edit that does not survive a reload, a reload that freezes the seed's
// relative times, an Undo that restores the wrong thing, and a deletion that
// strands rules (a receiver group still in use).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAlertsStore, applyOverlay, alertsFor } from './store.js'
import { alertsSeed, SEED_VERSION, ALERTS_NOW } from '@/data/alerts'
import { resolveWindow } from '@/data/timeWindow'
import { MONITORS, MONITORS_NOW, liveMonitors, monitorNow } from '@/data/monitors'
import { listMetricNames, labelValues } from '@/data/explore/metricsStore'

const memoryStorage = () => {
  const m = new Map()
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: m }
}
const rule = (store, id) => store.getState().rules.find(r => r.id === id)

test('an overlay replaces, removes and adds by id, keeping seed order', () => {
  const seed = { rules: [{ id: 1, n: 'a' }, { id: 2, n: 'b' }, { id: 3, n: 'c' }], receiverGroups: [], muteGroups: [], silences: [] }
  const out = applyOverlay(seed, { rules: { 2: null, 1: { id: 1, n: 'A' }, 9: { id: 9, n: 'new' } } })
  assert.deepEqual(out.rules.map(r => r.n), ['A', 'c', 'new'])
})

test('a new rule never takes a deleted rule\'s id, so a delete\'s Undo cannot overwrite it', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  const base = { ...rule(store, 501), id: null, state: 'firing', alerts: [], seriesCount: 1 }
  const { rule: first } = store.actions.saveRule({ ...base, name: 'first' })
  const undoDelete = store.actions.remove(first.id)
  const { rule: second } = store.actions.saveRule({ ...base, name: 'second' })
  assert.notEqual(second.id, first.id)
  undoDelete()
  assert.equal(rule(store, first.id).name, 'first')
  assert.equal(rule(store, second.id).name, 'second', 'both rules stand after the Undo')
})

// What was given out lives only as long as the page; the deletions are saved.
test('an id made and deleted before a reload is not given out after it', () => {
  const storage = memoryStorage()
  const before = createAlertsStore({ storage })
  const { monitor } = before.actions.saveMonitor({ ...MONITORS[0], id: null, name: 'Handbook' })
  before.actions.removeMonitor(monitor.id)
  const slo = { ...before.getState().slos[0], id: null, service: 'search-service', endpoint: 'GET /v1/search' }
  const { slo: made } = before.actions.saveSlo(slo)
  before.actions.removeSlo(made.id)

  const after = createAlertsStore({ storage })
  assert.equal(after.actions.saveMonitor({ ...MONITORS[0], id: null, name: 'Status page' }).monitor.id, monitor.id + 1, 'a rule may still name the deleted one')
  assert.equal(after.actions.saveSlo(slo).slo.id, made.id + 1)
  after.actions.reset()
})

test('a rule somebody deleted is not brought back by saving it', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  const opened = rule(store, 501)
  const undo = store.actions.remove(501)
  assert.equal(store.actions.saveRule({ ...opened, name: 'typed into since' }), null)
  assert.equal(rule(store, 501), undefined)
  undo()
  assert.equal(store.actions.saveRule({ ...opened, name: 'typed into since' }).rule.name, 'typed into since', 'nor lost, once it is back')
})

test('pause and resume, each with an Undo that puts back exactly what was there', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  const undo = store.actions.pause(501)
  assert.equal(rule(store, 501).status, 'PAUSED')
  assert.equal(store.actions.pause(501), null, 'pausing a paused rule changes nothing')
  undo()
  assert.equal(rule(store, 501).status, 'ACTIVE')
  assert.equal(store.actions.resume(9011), null, 'an SLO\'s rule is not stored here')
})

test('only edits are saved, so a reload keeps them and rebuilds the seed\'s relative times', () => {
  const storage = memoryStorage()
  const first = createAlertsStore({ storage })
  first.actions.pause(502)
  const saved = JSON.parse(storage.getItem('cubeapm.alerts.edits'))
  assert.equal(saved.version, SEED_VERSION)
  assert.deepEqual(Object.keys(saved.overlay.rules), ['502'])
  assert.deepEqual(saved.overlay.silences, {}, 'the seed\'s snoozes are not frozen into storage')
  const second = createAlertsStore({ storage })
  assert.equal(rule(second, 502).status, 'PAUSED')
  assert.equal(second.getState().silences.length, alertsSeed().silences.length)
})

test('edits made against an older seed are dropped, not mixed in', () => {
  const storage = memoryStorage()
  storage.setItem('cubeapm.alerts.edits', JSON.stringify({ version: 'alerts-seed-0', overlay: { rules: { 501: null } } }))
  assert.ok(rule(createAlertsStore({ storage }), 501))
  storage.setItem('cubeapm.alerts.edits', '{not json')
  assert.ok(rule(createAlertsStore({ storage }), 501), 'and so is garbage')
})

test('storage that throws keeps edits for the session and breaks nothing', () => {
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('quota') } }
  const store = createAlertsStore({ storage: throwing })
  store.actions.pause(501)
  assert.equal(rule(store, 501).status, 'PAUSED')
})

test('a preset snooze starts on the minute and lasts what it says; Custom keeps its reason', () => {
  const store = createAlertsStore({ storage: memoryStorage(), now: () => 1_000_030 })
  store.actions.snooze(501, 30)
  const s = store.getState().silences.at(-1)
  assert.equal(Date.parse(s.startsAt) / 1000, 1_000_020, 'floored to the minute, as production does')
  assert.equal(Date.parse(s.endsAt) / 1000, 1_000_020 + 1800)
  assert.deepEqual(s.matchers, [{ name: 'rule_id', value: '501', isEqual: true, isRegex: false }])
  assert.equal(s.createdBy, 'you')
  store.actions.snooze(9011, { start: 1_100_000, end: 1_103_600, comment: 'Planned failover' })
  const later = store.getState().silences.at(-1)
  assert.equal(later.comment, 'Planned failover')
  assert.equal(later.status.state, 'pending', 'a snooze can be scheduled')
  assert.equal(store.actions.snooze(501, { start: 10, end: 5 }), null, 'one that ends before it starts is refused')
})

test('ending a snooze in force expires it now, keeping its history; ending a scheduled one removes it', () => {
  const store = createAlertsStore({ storage: memoryStorage(), now: () => ALERTS_NOW })
  const active = store.getState().silences.find(s => s.matchers[0].value === '507')
  const undo = store.actions.unsnooze(active.id)
  const after = store.getState().silences.find(s => s.id === active.id)
  assert.equal(Date.parse(after.endsAt) / 1000, ALERTS_NOW)
  assert.equal(after.status.state, 'expired')
  undo()
  assert.equal(store.getState().silences.find(s => s.id === active.id).endsAt, active.endsAt)
  const scheduled = store.getState().silences.find(s => s.matchers[0].value === '510')
  store.actions.unsnooze(scheduled.id)
  assert.equal(store.getState().silences.find(s => s.id === scheduled.id), undefined)
  const expired = store.getState().silences.find(s => s.matchers[0].value === '508')
  assert.equal(store.actions.unsnooze(expired.id), null, 'nothing to end')
})

test('a deleted rule comes back with Undo; a saved new rule gets the next id and no evaluated state', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  const undo = store.actions.remove(509)
  assert.equal(rule(store, 509), undefined)
  undo()
  assert.ok(rule(store, 509))
  const { rule: made } = store.actions.saveRule({ ...rule(store, 501), id: null, name: 'Copy of payment-service error rate', state: 'firing', alerts: [], seriesCount: 1 })
  assert.equal(made.id, 1001)
  assert.ok(!('state' in made) && !('alerts' in made) && !('seriesCount' in made))
  assert.equal(rule(store, 1001).name, 'Copy of payment-service error rate')
  const { rule: edited } = store.actions.saveRule({ ...rule(store, 501), name: 'renamed' })
  assert.equal(edited.id, 501)
  assert.equal(rule(store, 501).name, 'renamed')
})

test('a receiver group or mute schedule still in use cannot be deleted', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  assert.equal(store.actions.removeReceiverGroup(7), null, 'rule 437 sends to it')
  store.actions.remove(437)
  assert.ok(store.actions.removeReceiverGroup(7))
  assert.equal(store.actions.removeMuteGroup(2), null, 'rule 509 is muted by it')
  const { group } = store.actions.saveMuteGroup({ id: null, name: 'Weekends', mute: { time_intervals: [] } })
  assert.ok(group.id > 100)
  assert.ok(store.actions.removeMuteGroup(group.id))
})

test('a receiver group an SLO names for its burn-rate rules cannot be deleted, its alerts on or off', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  const { group } = store.actions.saveReceiverGroup({ id: null, name: 'Payments SLO', receiver: {} })
  const slo = store.getState().slos.find(s => s.id === 1)
  const { undo } = store.actions.saveSlo({ ...slo, alertsEnabled: false, slowBurnGroupIds: [group.id] })
  assert.equal(store.actions.removeReceiverGroup(group.id), null)
  undo()
  assert.ok(store.actions.removeReceiverGroup(group.id))
})

test('monitors: saved, paused, deleted, each with its Undo, and what was already checked stands', () => {
  const store = createAlertsStore({ storage: memoryStorage(), clock: () => MONITORS_NOW })
  const monitor = id => store.getState().monitors.find(m => m.id === id)
  const docs = monitor(15)
  // A clone arrives with its original's past and state; a new monitor has neither.
  const { monitor: made, undo } = store.actions.saveMonitor({ ...monitor(24), id: null, name: 'Handbook' })
  assert.equal(made.id, 25)
  assert.deepEqual([made.status, made.created_at, made.pauses], ['ACTIVE', MONITORS_NOW, undefined])
  undo()
  assert.equal(monitor(25), undefined)
  assert.equal(store.actions.saveMonitor({ ...docs, id: null }).monitor.id, 26, 'an undone id is not used again')

  const { monitor: moved } = store.actions.saveMonitor({ ...docs, url: 'https://handbook.cubeapm.com', status: 'PAUSED', created_at: 5, versions: [] })
  assert.equal(moved.url, 'https://handbook.cubeapm.com')
  assert.deepEqual([moved.status, moved.created_at], [docs.status, docs.created_at], 'the form does not pause a monitor or date it')
  assert.equal(moved.versions.length, 1, 'the old address keeps the minutes it was checked')

  const resume = store.actions.setMonitorStatus(14, 'PAUSED')
  assert.equal(monitor(14).status, 'PAUSED')
  assert.equal(monitor(14).pauses.at(-1).to, null)
  assert.equal(store.actions.setMonitorStatus(14, 'PAUSED'), null)
  resume()
  assert.deepEqual(monitor(14), MONITORS.find(m => m.id === 14))

  const back = store.actions.removeMonitor(26)
  assert.equal(monitor(26), undefined)
  assert.equal(store.actions.saveMonitor({ ...docs, id: null }).monitor.id, 27, 'nor a deleted one\'s, its rules still name it')
  back()
  assert.equal(monitor(26).name, 'Docs')
  assert.equal(store.actions.removeMonitor(404), null)
  assert.equal(store.actions.saveMonitor({ ...docs, id: 404 }), null)
})

test('Explore and the engine hear of a monitor before the page does, and of its Undo', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  assert.ok(listMetricNames().includes('cube_synthetic_monitor'))
  const names = () => labelValues('name', ['cube_synthetic_monitor'])
  let heard = null
  const off = store.subscribe(() => { heard = names() })
  const { undo } = store.actions.saveMonitor({ ...MONITORS[0], id: null, name: 'Handbook' })
  assert.ok(heard.includes('Handbook'), 'by the time anyone is told')
  assert.equal(liveMonitors(), store.getState().monitors)
  const list = liveMonitors()
  store.actions.pause(501)
  assert.equal(liveMonitors(), list, 'an edit to something else leaves the list, and what was worked out from it')
  undo()
  assert.ok(!names().includes('Handbook'))
  assert.equal(liveMonitors(), store.getState().monitors)
  off()
  store.actions.reset()
  assert.deepEqual(liveMonitors(), MONITORS)
})

test('an endpoint\'s SLO: one each, new ids never an old one\'s, its rules following it and its Undo', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  const rule9011 = () => alertsFor(store.getState()).byId(9011)
  const slo = store.getState().slos.find(s => s.id === 1)
  const { undo } = store.actions.saveSlo({ ...slo, errorBudget: 1 })
  assert.equal(rule9011().stateKey, 'ok', 'at 1% nothing is burning fast')
  undo()
  assert.equal(rule9011().stateKey, 'critical')

  const own = { ...slo, id: null, service: 'search-service', endpoint: 'GET /v1/search', alertsEnabled: false }
  const { slo: made } = store.actions.saveSlo(own)
  assert.equal(made.id, 5)
  assert.equal(store.actions.saveSlo({ ...own, errorBudget: 0.2 }).slo.id, 5, 'a second one for the endpoint is the first, changed')
  const back = store.actions.removeSlo(5)
  assert.equal(store.actions.saveSlo({ ...own, endpoint: 'GET /v1/search/list' }).slo.id, 6)
  back()
  assert.deepEqual(store.getState().slos.map(s => s.id), [1, 2, 3, 4, 5, 6])
  assert.equal(store.actions.removeSlo(404), null)
})

test('the default targets save as one change with one Undo, and only the ones that changed', () => {
  const storage = memoryStorage()
  const store = createAlertsStore({ storage })
  const before = store.getState().sloTargets
  const blank = { id: 'demo-nodejs-service', errorBudget: null, slowThreshold: null, slowBudget: null, downtimeBudget: null, errorExcluded: false, slowExcluded: false }
  let heard = 0
  store.subscribe(() => heard++)
  assert.equal(store.actions.saveSloTargets([...before.map(t => ({ ...t })), blank]), null, 'saved as it was opened')
  assert.equal(heard, 0)
  const undo = store.actions.saveSloTargets([...before.map(t => (t.id === 'global' || t.id === 'order-service' ? { ...t, errorBudget: 0.7 } : t)), blank])
  assert.equal(heard, 1)
  assert.deepEqual(Object.keys(JSON.parse(storage.getItem('cubeapm.alerts.edits')).overlay.sloTargets).sort(), ['global', 'order-service'])
  undo()
  assert.deepEqual(store.getState().sloTargets, before)
})

test('an Undo puts back its own change, not the ones made since', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  const undo = store.actions.pause(501)
  store.actions.setMonitorStatus(15, 'PAUSED')
  store.actions.pause(502)
  undo()
  assert.deepEqual([501, 502].map(id => rule(store, id).status), ['ACTIVE', 'PAUSED'])
  assert.equal(store.getState().monitors.find(m => m.id === 15).status, 'PAUSED')
})

test('an Undo leaves alone what was changed again since, here or in another tab', () => {
  const storage = memoryStorage()
  const a = createAlertsStore({ storage })
  const undo = a.actions.saveRule({ ...rule(a, 501), name: 'from tab one' }).undo
  const b = createAlertsStore({ storage })
  b.actions.saveRule({ ...rule(b, 501), name: 'from tab two' })
  assert.equal(undo(), false, 'and says it did not')
  assert.equal(rule(a, 501).name, 'from tab two')
  assert.equal(rule(createAlertsStore({ storage }), 501).name, 'from tab two')

  // Of a change to several, the ones nobody has touched still go back.
  const was = Object.fromEntries(a.getState().sloTargets.map(t => [t.id, t.errorBudget]))
  const both = a.actions.saveSloTargets(a.getState().sloTargets.map(t => (['global', 'order-service'].includes(t.id) ? { ...t, errorBudget: 0.7 } : t)))
  a.actions.saveSloTargets(a.getState().sloTargets.map(t => (t.id === 'global' ? { ...t, errorBudget: 0.9 } : t)))
  assert.equal(both(), true)
  const budget = id => a.getState().sloTargets.find(t => t.id === id).errorBudget
  assert.deepEqual([budget('global'), budget('order-service')], [0.9, was['order-service']])

  // Pressed twice, the second has nothing left to put back.
  const pause = a.actions.pause(502)
  assert.deepEqual([pause(), pause()], [true, false])
  assert.equal(rule(a, 502).status, 'ACTIVE')
})

test('a rule form opened before a pause or a resume leaves the rule paused or resumed', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  for (const [press, status] of [['pause', 'PAUSED'], ['resume', 'ACTIVE']]) {
    const opened = rule(store, 501)
    store.actions[press](501)
    const { rule: saved } = store.actions.saveRule({ ...opened, name: `edited before the ${press}` })
    assert.deepEqual([saved.name, saved.status], [`edited before the ${press}`, status])
    assert.equal(rule(store, 501).status, status)
  }
  assert.equal(store.actions.saveRule({ ...rule(store, 501), id: null, status: 'PAUSED' }).rule.status, 'PAUSED', 'a new one starts as its form says')
})

test('edits saved before monitors and SLOs could be edited load as they were', () => {
  const storage = memoryStorage()
  storage.setItem('cubeapm.alerts.edits', JSON.stringify({ version: 'alerts-seed-2', overlay: { rules: { 501: null }, receiverGroups: {}, muteGroups: {}, silences: {} } }))
  const store = createAlertsStore({ storage })
  assert.equal(rule(store, 501), undefined, 'the edit stands')
  const seed = alertsSeed()
  for (const name of ['monitors', 'slos', 'sloTargets']) assert.deepEqual(store.getState()[name], seed[name], name)
  assert.ok(store.actions.setMonitorStatus(15, 'PAUSED'), 'and they can be edited from here')
  store.actions.reset()
})

// Two tabs over one storage. `win` is how a tab hears of the other's write; a
// tab that has not heard yet is one made without it.
const KEY = 'cubeapm.alerts.edits'
const fakeWindow = () => {
  const handlers = new Set()
  return { addEventListener: (type, fn) => type === 'storage' && handlers.add(fn), send: e => handlers.forEach(fn => fn(e)) }
}
const statusOf = (store, id) => store.getState().monitors.find(m => m.id === id)?.status

test('a change lands on top of what another tab saved, and a new id is new in both', () => {
  const storage = memoryStorage()
  const [a, b] = [createAlertsStore({ storage }), createAlertsStore({ storage })]
  const first = a.actions.saveMonitor({ ...MONITORS[0], id: null, name: 'Made in tab one' }).monitor
  const { monitor: second, undo } = b.actions.saveMonitor({ ...MONITORS[0], id: null, name: 'Made in tab two' })
  assert.deepEqual([first.id, second.id], [25, 26])
  a.actions.setMonitorStatus(23, 'PAUSED')
  b.actions.setMonitorStatus(22, 'PAUSED')
  const aRule = a.actions.saveRule({ ...rule(a, 501), id: null, name: 'one' }).rule
  const bRule = b.actions.saveRule({ ...rule(b, 501), id: null, name: 'two' }).rule
  assert.notEqual(aRule.id, bRule.id)

  const reloaded = createAlertsStore({ storage })
  assert.deepEqual([25, 26].map(id => reloaded.getState().monitors.find(m => m.id === id).name), ['Made in tab one', 'Made in tab two'])
  assert.deepEqual([22, 23].map(id => statusOf(reloaded, id)), ['PAUSED', 'PAUSED'])
  assert.deepEqual([aRule.id, bRule.id].map(id => rule(reloaded, id).name), ['one', 'two'])

  // An Undo, too: it takes back its own entry and nobody else's.
  a.actions.setMonitorStatus(14, 'PAUSED')
  undo()
  const after = createAlertsStore({ storage })
  assert.deepEqual(after.getState().monitors.map(m => m.id).filter(id => id > 24), [25])
  assert.deepEqual([14, 22, 23].map(id => statusOf(after, id)), ['PAUSED', 'PAUSED', 'PAUSED'])
  assert.equal(b.getState().monitors.find(m => m.id === 25).name, 'Made in tab one', 'and it is on this tab\'s screen')
  a.actions.reset()
})

test('what another tab saves arrives by itself, is told to the page, and is not written back', () => {
  const storage = memoryStorage()
  const win = fakeWindow()
  const here = createAlertsStore({ storage, win })
  const there = createAlertsStore({ storage })
  let heard = 0
  here.subscribe(() => heard++)
  there.actions.setMonitorStatus(23, 'PAUSED')
  const written = storage.getItem(KEY)
  storage.setItem = () => assert.fail('a tab that only listens writes nothing')

  win.send({ key: 'something.else' })
  assert.deepEqual([statusOf(here, 23), heard], ['ACTIVE', 0])
  win.send({ key: KEY })
  assert.deepEqual([statusOf(here, 23), heard], ['PAUSED', 1])
  assert.equal(liveMonitors(), here.getState().monitors, 'Explore and the engine have heard too')
  win.send({ key: KEY })
  assert.equal(heard, 1, 'the same text again is no news')
  assert.equal(storage.getItem(KEY), written)

  // Another tab clearing all of storage sends a null key.
  storage.raw.clear()
  win.send({ key: null })
  assert.deepEqual([statusOf(here, 23), heard], ['ACTIVE', 2])
})

test('a text this version cannot read leaves the edits of the session standing', () => {
  const storage = memoryStorage()
  const store = createAlertsStore({ storage })
  store.actions.pause(501)
  storage.setItem(KEY, '{not json')
  store.actions.pause(502)
  assert.deepEqual([501, 502].map(id => rule(createAlertsStore({ storage }), id).status), ['PAUSED', 'PAUSED'])
})

// The page's now is the moment it was loaded, and people leave it open. A change
// dated by it came back from a reload as one made that much earlier: a monitor
// checked before it existed, or never checked before it was paused.
test('a change to a monitor is dated by the minute it is made in, and still reads as done here', () => {
  const storage = memoryStorage()
  let late = 0
  const store = createAlertsStore({ storage, clock: () => MONITORS_NOW + late })
  const saved = id => JSON.parse(storage.getItem(KEY)).overlay.monitors[id]
  const here = id => monitorNow(store.getState().monitors.find(m => m.id === id))
  const at = min => MONITORS_NOW + min * 60

  late = 3 * 60 + 17
  const { monitor } = store.actions.saveMonitor({ ...MONITORS[0], id: null, name: 'Handbook', url: 'https://x.invalid' })
  assert.equal(saved(monitor.id).created_at, at(3), 'its own minute, whole')
  assert.deepEqual([here(monitor.id).state, here(monitor.id).since], ['down', MONITORS_NOW], 'by this page\'s clock it has just begun')
  late = 5 * 60
  store.actions.saveMonitor({ ...monitor, url: 'https://docs.cubeapm.com' })
  assert.deepEqual(saved(monitor.id).versions, [{ until: at(5), url: 'https://x.invalid', success_codes_regex: '200' }], 'the two minutes it was down stand')
  assert.equal(here(monitor.id).state, 'up')
  late = 8 * 60 + 59
  store.actions.setMonitorStatus(monitor.id, 'PAUSED')
  assert.deepEqual(saved(monitor.id).pauses, [{ from: at(8), to: null }])
  assert.equal(here(monitor.id).state, 'paused')
  late = 9 * 60
  store.actions.setMonitorStatus(monitor.id, 'ACTIVE')
  assert.deepEqual(saved(monitor.id).pauses, [{ from: at(8), to: at(9) }])
  assert.equal(here(monitor.id).state, 'up')

  late = -600
  const early = store.actions.saveMonitor({ ...MONITORS[0], id: null, name: 'Early' }).monitor
  assert.equal(early.created_at, MONITORS_NOW, 'a clock put back does not date it before the page')
  store.actions.reset()
})

// Each tab's now is the moment it was loaded. Without this a monitor paused in a
// tab opened later read Up here, beside a button that says Resume.
test('what a tab opened later has just done reads as done here, and its times are kept', () => {
  const storage = memoryStorage()
  const here = createAlertsStore({ storage })
  const ahead = MONITORS_NOW + 600
  const later = { from: ahead, to: null }
  const save = (monitors, silences = {}) => storage.setItem(KEY, JSON.stringify({ version: SEED_VERSION, overlay: { monitors, silences } }))
  const of = id => here.getState().monitors.find(m => m.id === id)
  const snooze = (id, start, state) => ({ id, matchers: [{ name: 'rule_id', value: '501', isEqual: true, isRegex: false }], startsAt: new Date(start * 1000).toISOString(), endsAt: new Date((start + 1800) * 1000).toISOString(), createdBy: 'you', comment: '', status: { state } })
  save(
    { 23: { ...MONITORS.find(m => m.id === 23), status: 'PAUSED', pauses: [later] }, 25: { ...MONITORS[0], id: 25, created_at: ahead } },
    { now: snooze('now', ahead, 'active'), planned: snooze('planned', ahead + 86400, 'pending') },
  )
  here.refresh()
  assert.equal(monitorNow(of(23)).state, 'paused')
  assert.equal(monitorNow(of(25)).state, 'up')
  assert.equal(alertsFor(here.getState()).byId(501).snoozes.find(s => s.silenceId === 'now').scheduled, false)
  assert.equal(alertsFor(here.getState()).byId(501).snoozes.find(s => s.silenceId === 'planned').scheduled, true)
  here.actions.saveMonitor({ ...of(23), name: 'Shop front' })
  assert.deepEqual(JSON.parse(storage.getItem(KEY)).overlay.monitors[23].pauses, [later], 'renaming it here does not move the pause')
  here.actions.reset()
})

test('default targets: one the viewer did not touch keeps what another tab made of it', () => {
  const storage = memoryStorage()
  const [a, b] = [createAlertsStore({ storage }), createAlertsStore({ storage })]
  const opened = b.getState().sloTargets.map(t => ({ ...t }))
  const withBudget = (list, id, errorBudget) => list.map(t => (t.id === id ? { ...t, errorBudget } : t))
  a.actions.saveSloTargets(withBudget(a.getState().sloTargets, 'order-service', 0.7))
  b.actions.saveSloTargets(withBudget(opened, 'global', 0.9), opened)
  const budget = id => createAlertsStore({ storage }).getState().sloTargets.find(t => t.id === id).errorBudget
  assert.deepEqual(['order-service', 'global'].map(budget), [0.7, 0.9])
})

test('damaged storage costs the damaged entries and nothing else', () => {
  const load = overlay => {
    const storage = memoryStorage()
    storage.setItem(KEY, JSON.stringify({ version: SEED_VERSION, overlay }))
    return createAlertsStore({ storage })
  }
  const store = load({ monitors: { 15: 'x', 14: [], 16: {}, 23: null }, rules: null, slos: [1], silences: 'x', receiverGroups: { 7: { id: 8 } } })
  const seed = alertsSeed()
  assert.deepEqual(store.getState().monitors, MONITORS.filter(m => m.id !== 23), 'the one deleted stays deleted')
  for (const name of ['rules', 'slos', 'receiverGroups', 'sloTargets']) assert.deepEqual(store.getState()[name], seed[name], name)
  assert.ok(store.actions.setMonitorStatus(15, 'PAUSED'))
  assert.ok(store.actions.pause(501))
  for (const overlay of [null, [], 'x', 7]) assert.ok(load(overlay).actions.setMonitorStatus(15, 'PAUSED'), JSON.stringify(overlay))
  store.actions.reset()
})

test('subscribers hear every change, and the state is the same object until one happens', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  let heard = 0
  const off = store.subscribe(() => heard++)
  const before = store.getState()
  assert.equal(store.getState(), before)
  store.actions.pause(501)
  assert.notEqual(store.getState(), before)
  store.refresh()
  assert.equal(heard, 2)
  off()
  store.actions.resume(501)
  assert.equal(heard, 2)
})

test('reset forgets every edit', () => {
  const storage = memoryStorage()
  const store = createAlertsStore({ storage })
  store.actions.pause(501)
  store.actions.reset()
  assert.equal(rule(store, 501).status, 'ACTIVE')
  assert.deepEqual(JSON.parse(storage.getItem('cubeapm.alerts.edits')).overlay.rules, {})
})

test('what the pages read: views worst first, by id, and the window\'s history only when there is a window', () => {
  const store = createAlertsStore({ storage: memoryStorage() })
  const win = resolveWindow({ kind: 'preset', value: '1h' })
  const a = alertsFor(store.getState(), win)
  assert.equal(a.rules[0].stateKey, 'critical')
  assert.equal(a.byId(501).name, 'payment-service error rate')
  assert.equal(a.byId('501').id, 501, 'an id from the URL is a string')
  assert.equal(a.byId(424242), null)
  assert.ok(a.timeline.length && a.log.length && a.stats.length)
  assert.equal(a.updatedAt, ALERTS_NOW)
  const series = a.seriesFor('502')
  assert.equal(series.length, 1)
  assert.equal(series[0].points.length, win.buckets.length)
  assert.equal(a.seriesFor(502), series, 'memoised per rule')
  const [s502] = series
  assert.equal(s502.previousPoints.length, s502.points.length, 'the previous period on the same buckets')
  assert.deepEqual(s502.previousPoints.map(p => p.t), s502.points.map(p => p.t))
  assert.ok(s502.previous > 100 && s502.previous < 160, `an hour ago, before the incident: ${s502.previous} ms`)
  assert.ok(s502.points.at(-1).value > 450, 'now, in it')
  assert.deepEqual(a.seriesFor(424242), [])
  const b = alertsFor(store.getState())
  assert.deepEqual([b.timeline, b.log, b.stats, b.seriesFor(502)], [[], [], [], []])
  assert.ok(b.lookups.slackChannels.length && b.lookups.jiraProjects.length)
})
