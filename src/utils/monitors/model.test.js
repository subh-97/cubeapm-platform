// What the Monitors pages say (docs/monitors/DESIGN.md 5.4), over the real
// seed and the real alerts store: the order of the list, the words, which rules
// watch a monitor, and that every way out lands on something.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MONITORS, MONITORS_NOW, checkSpan, setLiveMonitors } from '@/data/monitors'
import { resolveWindow } from '@/data/timeWindow'
import { alertsFor, createAlertsStore } from '@/utils/alerts/store'
import { applyChipsToLog } from '@/components/QueryBuilder'
import { getSpanFieldValue } from '@/utils/traceFields'
import { filtersToChips, traceSamplesFor } from '@/utils/tracesHandoff'
import { sortedBy } from '@/hooks/useSortedRows'
import { highlightsFor, matchesPod, parsePodQuery } from '@/utils/tableQuery'
import {
  MONITOR_FIELDS, NOW_SEC, STATE_META, alertButton, allCountsText, bannerSentence, blockTitle, countsText, failText, fixedFigures,
  formatUptime, groupFailed, heldText, incidentRows, isWatched, lastIncidentText, monitorGroups, monitorHandoffs, monitorRows, monitorsOfRule,
  requestText, stampText, stateSearch, stripLabel, targetOf, totalsText, unwatchedNote, uptimeTitle, whenText,
} from './model.js'

const preset = value => ({ kind: 'preset', value })
const HOUR = preset('1h')
const byId = id => MONITORS.find(m => m.id === id)

// A store of its own per test: a monitor paused or a rule saved in one is not
// in the next.
function listOf(range = HOUR, store = createAlertsStore({})) {
  const { monitors, rules } = alertsFor(store.getState())
  const rows = monitorRows(monitors, rules, checkSpan(range))
  return { store, rules, rows, groups: monitorGroups(rows), row: id => rows.find(r => r.id === id) }
}
const addRule = (store, query, patch = {}) => {
  const like = store.getState().rules.find(r => r.id === 426)
  return store.actions.saveRule({ ...like, id: null, name: 'Shop down', query, ...patch }).rule
}
const names = rows => rows.map(r => r.name)

test('the failing monitor leads its group, which leads the list; paused ones close it', () => {
  const { groups, rows } = listOf()
  assert.deepEqual(names(groups), ['Cubedemo Shop', 'External Deps', 'CubeAPM Public'])
  assert.deepEqual(names(groups[0].kids), ['Payment API health', 'Order API health', 'Search API health', 'Storefront', 'Admin console'])
  assert.deepEqual(names(groups[1].kids), ['Cloudflare', 'GitHub Status'], 'the one that failed in the range, though both are up')
  assert.equal(allCountsText(rows), '1 unhealthy, 8 up, 1 paused')
  assert.deepEqual(groups.map(groupFailed), [true, true, false])
  assert.deepEqual(groups.map(g => formatUptime(g.uptimePct)), ['91.25%', '99.16%', '100%'])
})

// A group row shows no last check and no last incident, so an order by either
// has nothing to say about groups; a value left on one moved it unexplained.
test('an order by last check or last incident is the monitors\' own, inside their groups', () => {
  const { groups } = listOf(preset('7d'))
  for (const key of ['lastCheck', 'lastIncidentAt']) {
    for (const dir of ['desc', 'asc']) assert.deepEqual(names(sortedBy(groups, { key, dir })), names(groups), `${key} ${dir}`)
  }
  const shop = groups.find(g => g.name === 'Cubedemo Shop').kids
  assert.equal(sortedBy(shop, { key: 'lastCheck', dir: 'asc' })[0].name, 'Admin console', 'the paused one was checked longest ago')
  assert.equal(sortedBy(shop, { key: 'lastIncidentAt', dir: 'asc' })[0].name, 'Payment API health', 'none in a week is last either way')
  assert.equal(sortedBy(shop, { key: 'uptimePct', dir: 'desc' }).at(-1).name, 'Payment API health')
})

test('a wider range moves what failed in it up, and its groups add up their minutes', () => {
  const { groups } = listOf(preset('7d'))
  assert.deepEqual(groups.map(g => formatUptime(g.uptimePct)), ['99.95%', '99.56%', '99.93%'])
  assert.equal(groups[2].kids[0].name, 'Marketing Site')
  assert.ok(groups.every(groupFailed))
})

test('a past range orders by what failed then, below what is failing now', () => {
  // An hour that ends ten minutes into the Marketing Site's outage.
  const to = (MONITORS_NOW - (27 * 60 + 10) * 60) * 1000
  const { groups, row } = listOf({ kind: 'absolute', from: to - 3600000, to })
  assert.deepEqual(names(groups).slice(0, 2), ['Cubedemo Shop', 'CubeAPM Public'])
  assert.equal(formatUptime(row(14).uptimePct), '83.33%')
  assert.equal(row(14).stateWord, 'Up', 'the state is now\'s whatever the range')
  const [incident, ...rest] = incidentRows(byId(14), checkSpan({ kind: 'absolute', from: to - 3600000, to }))
  assert.equal(rest.length, 0)
  assert.deepEqual([incident.state, incident.minutes, incident.inRange, incident.ongoing], ['down', 20, 10, false])
})

test('a group with a paused monitor never reads All up', () => {
  const store = createAlertsStore({})
  store.actions.setMonitorStatus(20, 'PAUSED')
  const shop = listOf(HOUR, store).groups.find(g => g.name === 'Cubedemo Shop')
  assert.equal(shop.countsText, '3 up, 2 paused')
  assert.equal(shop.kids.at(-1).state, 'paused')
  store.actions.setMonitorStatus(18, 'PAUSED')
  store.actions.setMonitorStatus(19, 'PAUSED')
  assert.equal(listOf(HOUR, store).groups.find(g => g.name === 'External Deps').countsText, 'Paused')
  assert.equal(countsText({ up: 1, down: 2, unknown: 1 }), '2 down, 1 up, 1 not checked')
})

test('uptime is cut, never rounded up: 100% is only for a monitor that did not fail once', () => {
  const said = [[100, '100%'], [99.999, '99.99%'], [99.99999999, '99.99%'], [65, '65.00%'], [0.29 * 100, '29.00%'], [59 / 60 * 100, '98.33%'], [0, '0.00%'], [null, '—']]
  for (const [pct, words] of said) assert.equal(formatUptime(pct), words)
})

test('a failure is counted in incidents and minutes, the two kinds apart', () => {
  assert.equal(failText({ incidents: 0, down: 0, unhealthy: 0 }), 'No incidents')
  assert.equal(failText({ incidents: 1, down: 20, unhealthy: 1 }), '1 incident, 20m down, 1m unhealthy')
  assert.equal(failText({ incidents: 88, down: 5, unhealthy: 83 }), '88 incidents, 5m down, 1h 23m unhealthy')
  assert.equal(totalsText(fixedFigures(byId(20), 1).figures), '1 incident, 21m unhealthy')
  assert.equal(totalsText(fixedFigures(byId(24), 7).figures), 'No incidents · 3d 1h not checked')
  assert.equal(totalsText(fixedFigures(byId(24), 1).figures), 'Nothing was checked')
})

test('a monitor edited this minute is judged with it everywhere: no Unhealthy beside 100% uptime', () => {
  const store = createAlertsStore({})
  const docs = store.getState().monitors.find(m => m.id === 15)
  store.actions.saveMonitor({ ...docs, success_codes_regex: '500' })
  const { row, groups } = listOf(HOUR, store)
  assert.equal(row(15).state, 'unhealthy')
  assert.deepEqual([formatUptime(row(15).uptimePct), totalsText(row(15).figures)], ['98.33%', '1 incident, 1m unhealthy'])
  assert.equal(row(15).strip.blocks.at(-1).state, 'unhealthy')
  assert.deepEqual(incidentRows(row(15).monitor, row(15).span).map(i => [i.state, i.ongoing]), [['unhealthy', true]])
  assert.ok(groups.find(g => g.kids.includes(row(15))).uptimePct < 100, 'its group too')
  for (const days of [1, 7, 30]) {
    const { figures } = fixedFigures(row(15).monitor, days)
    assert.deepEqual([totalsText(figures), figures.minutes], ['1 incident, 1m unhealthy', days * 1440], `${days} days`)
  }
  assert.deepEqual([row(14).figures.up, row(15).figures.minutes - row(14).figures.minutes], [60, 0], 'and its neighbours as they were')
  store.actions.reset()
})

test('a monitor made or resumed this minute is counted by the check it has had, on every span', () => {
  const store = createAlertsStore({})
  const { monitor: { id } } = store.actions.saveMonitor({ name: 'Nope', group_name: 'X', method: 'GET', url: 'https://nope.invalid', headers: {}, success_codes_regex: '2..' })
  store.actions.setMonitorStatus(24, 'ACTIVE')
  const { row } = listOf(HOUR, store)
  assert.equal(totalsText(row(id).figures), '1 incident, 1m down · 59m not checked')
  assert.equal(uptimeTitle(row(id).figures, row(id).before, HOUR), '0 of 1 minute up in Last 1 hour. 59m was not checked, and is left out.')
  assert.equal(totalsText(fixedFigures(row(id).monitor, 1).figures), '1 incident, 1m down · 23h 59m not checked')
  assert.equal(totalsText(fixedFigures(row(id).monitor, 7).figures), '1 incident, 1m down · 6d 23h not checked')
  // The incidents under the strip are those of the same span.
  const [incident, ...rest] = incidentRows(row(id).monitor, row(id).span)
  assert.deepEqual([rest.length, incident.state, incident.ongoing], [0, 'down', true])
  assert.equal(row(id).strip.blocks.at(-1).state, 'down')
  assert.deepEqual([formatUptime(row(24).uptimePct), totalsText(row(24).figures)], ['100%', 'No incidents · 59m not checked'])
  const { figures, before } = fixedFigures(row(24).monitor, 7)
  assert.deepEqual([figures.unchecked, before.unchecked], [3 * 1440 + 95, 0], 'a week with whole days in it counts them')
  store.actions.reset()
})

test('a time is a clock time today and dated on any other day, across midnight too', () => {
  const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime() / 1000
  const now = at(28, 9, 41)
  assert.equal(whenText(at(28, 9, 20), now), '09:20')
  assert.equal(whenText(at(28, 0, 0), now), '00:00')
  assert.equal(whenText(at(27, 23, 59), now), 'Dec 27, 23:59')
  assert.equal(stampText(at(27, 6, 21)), 'Dec 27, 06:21:00')
  const block = { from: at(27, 23, 41), to: at(28, 1, 41), checked: 120, down: 0, unhealthy: 0 }
  assert.equal(blockTitle(block, now), 'Dec 27, 23:41 to Dec 28, 01:41: up')
})

test('a block says how much of it failed and how', () => {
  const at = m => new Date(2026, 11, 28, 9, m).getTime() / 1000
  const now = at(41)
  const block = f => blockTitle({ from: at(19), to: at(21), checked: 2, down: 0, unhealthy: 0, ...f }, now)
  assert.equal(block({ unhealthy: 1 }), '09:19 to 09:21: 1 of 2 minutes unhealthy')
  assert.equal(block({ down: 2 }), '09:19 to 09:21: 2 of 2 minutes down')
  assert.equal(block({ down: 1, unhealthy: 1 }), '09:19 to 09:21: 2 of 2 minutes failed, 1 down and 1 unhealthy')
  assert.equal(block({ checked: 0 }), '09:19 to 09:21: not checked')
})

test('the row says its request, how long it has been so, and its last incident', () => {
  const { row } = listOf()
  assert.equal(row(20).requestText, 'GET https://payment.cubedemo.com/actuator/health, up on 200')
  assert.equal(requestText(byId(18)), 'GET https://www.cloudflare.com, up on 200-299')
  assert.deepEqual([20, 21, 24].map(id => heldText(row(id))), ['21m', '90d+', '3d 1h'])
  assert.equal(lastIncidentText(row(20).lastIncident), 'Ongoing, 21m')
  assert.equal(lastIncidentText(row(18).lastIncident), '33m ago, for 1m')
  assert.equal(lastIncidentText(row(21).lastIncident), 'None in 7 days')
  assert.equal(uptimeTitle(row(20).figures, row(20).before, HOUR), '39 of 60 minutes up in Last 1 hour. 100% in the previous hour.')
  assert.equal(uptimeTitle(row(24).figures, row(24).before, HOUR), 'Nothing was checked in Last 1 hour.')
  assert.equal(stripLabel(row(20).name, row(20).figures, HOUR), 'Payment API health, Last 1 hour: 39 of 60 minutes up, 21 unhealthy')
  assert.equal(stripLabel(row(24).name, row(24).figures, HOUR), 'Admin console, Last 1 hour: 60 minutes not checked')
})

test('the search reads name, group and address in plain words, and the state only by name', () => {
  const { rows } = listOf()
  const found = q => names(rows.filter(r => matchesPod(parsePodQuery(q, MONITOR_FIELDS).node, r, MONITOR_FIELDS)))
  assert.deepEqual(found('state:unhealthy'), ['Payment API health'])
  assert.equal(found('state:up').length, 8)
  assert.deepEqual(found('paused'), [], 'a state is not a plain word')
  assert.deepEqual(found('group:external AND url:cloudflare'), ['Cloudflare'])
})

test('a pasted address finds its monitor, as typed, by field or in a list', () => {
  const { rows } = listOf()
  const parsed = q => parsePodQuery(q, MONITOR_FIELDS)
  const found = q => { const p = parsed(q); assert.equal(p.error, null, q); return names(rows.filter(r => matchesPod(p.node, r, MONITOR_FIELDS))) }
  for (const q of [
    'https://docs.cubeapm.com', 'https://docs.cubeapm.com/', 'http://docs.cubeapm.com', 'HTTPS://DOCS.CUBEAPM.COM', 'docs.cubeapm.com',
    'url:https://docs.cubeapm.com', 'url:(https://docs.cubeapm.com)', 'https://docs.cubeapm.com AND state:up',
  ]) assert.deepEqual(found(q), ['Docs'], q)
  assert.deepEqual(found('https://payment.cubedemo.com/actuator/health'), ['Payment API health'])
  assert.deepEqual(found('url:(https://docs.cubeapm.com OR https://payment.cubedemo.com/)').sort(), ['Docs', 'Payment API health'])
  assert.deepEqual(found('https://nobody.example:8443/a?b=c:d'), [], 'a port and a colon are the address\'s own')
  assert.deepEqual(highlightsFor(parsed('https://docs.cubeapm.com/').node, MONITOR_FIELDS).url, ['docs.cubeapm.com'], 'marked as the column writes it')
  // Halfway through typing one is not a mistake yet.
  for (const q of ['https', 'https:', 'https:/', 'https://']) assert.equal(found(q).length, rows.length, q)
  // Any other word before a colon is still a field, and has to be one.
  const bad = parsed('host:docs https://docs.cubeapm.com')
  assert.deepEqual([bad.error, bad.span], ['Unknown field "host". Search monitor, group, url or state.', [0, 4]])
  assert.deepEqual(parsed('https://docs.cubeapm.com/ :up').span, [0, 25], 'what is wrong is marked as it was typed')
  assert.equal(parsePodQuery('https://docs.cubeapm.com').ok, false, 'no other table reads one')
})

test('a state typed as a plain word is told how to ask for it, while there is one to find', () => {
  const { rows } = listOf()
  assert.equal(stateSearch('unhealthy', rows), 'state:unhealthy')
  assert.equal(stateSearch(' Paused ', rows), 'state:paused')
  for (const q of ['down', 'unhealthy docs', 'state:unhealthy', 'unheal', '']) assert.equal(stateSearch(q, rows), null, q)
})

test('the monitors a rule reads are found however it names them', () => {
  const read = query => monitorsOfRule({ query }).sort()
  assert.deepEqual(read('max(cube_synthetic_monitor{id="20"}) by (id, group, name) == 0'), [20])
  assert.deepEqual(read('cube_synthetic_monitor{name="Docs"} == 0'), [15])
  assert.deepEqual(read('max(cube_synthetic_monitor{group="Cubedemo Shop"}) by (name) == 0'), [20, 21, 22, 23, 24])
  assert.deepEqual(read('max(cube_synthetic_monitor{id=~"20|21"}) by (id) == 0'), [20, 21])
  assert.deepEqual(read('max(cube_synthetic_monitor_error{id="14"}) == 1'), [14])
  assert.equal(read('min(cube_synthetic_monitor) == 0').length, MONITORS.length)
  assert.deepEqual(read('max(cube_synthetic_monitor{id="15"} == 0'), [15], 'a query the parser cannot read')
  for (const other of ['sum(rate(cube_apm_calls_total[5m]))', 'max(cube_synthetic_monitor{id="99"}) == 0', '', undefined]) assert.deepEqual(read(other), [])
})

test('the button says whether anybody will be told', () => {
  const { row } = listOf()
  const labels = Object.fromEntries([20, 14, 15, 18].map(id => [id, alertButton(row(id).rules, byId(id)).label]))
  assert.deepEqual(labels, { 20: 'Create alert', 14: '1 rule, paused', 15: '1 rule', 18: '1 rule, paused' })
  assert.equal(unwatchedNote(row(20).rules), 'No alert rule watches this monitor, so nobody is told when it fails.')
  assert.equal(unwatchedNote(row(14).rules), 'Its alert rule is paused, so nobody is told when it fails.')
  assert.equal(unwatchedNote(row(15).rules), null)
  assert.equal(unwatchedNote([...row(14).rules, ...row(18).rules]), 'Its alert rules are paused, so nobody is told when it fails.')
  assert.equal(alertButton([...row(14).rules, ...row(18).rules], byId(14)).label, '2 rules, paused')
})

test('a rule over a group counts on all of it, and fires only for the one it is about', () => {
  const store = createAlertsStore({})
  const rule = addRule(store, 'max(cube_synthetic_monitor{group="Cubedemo Shop"}) by (name) == 0')
  const { row } = listOf(HOUR, store)
  const labels = [20, 21, 22, 23, 24].map(id => alertButton(row(id).rules, byId(id)).label)
  assert.deepEqual(labels, ['1 firing', '1 rule', '1 rule', '1 rule', '1 rule'])
  for (const id of [20, 23]) {
    const [watch] = row(id).rules
    assert.equal(watch.rule.id, rule.id)
    assert.equal(watch.alone, false)
    assert.ok(isWatched(row(id).rules))
  }
  // Added up, its labels name nobody: it is about what is failing.
  const total = createAlertsStore({})
  addRule(total, 'min(cube_synthetic_monitor{group="Cubedemo Shop"}) == 0')
  const summed = listOf(HOUR, total)
  assert.deepEqual([20, 23].map(id => alertButton(summed.row(id).rules, byId(id)).label), ['1 firing', '1 rule'])
})

test('an address is the service or the Browser app that answers there, or nobody we know', () => {
  assert.deepEqual(targetOf('https://payment.cubedemo.com/actuator/health'), { kind: 'service', id: 'payment-service' })
  assert.deepEqual(targetOf('https://shop.cubedemo.com/cart'), { kind: 'browser', id: 'cubedemo-web' })
  assert.deepEqual(targetOf('https://admin.cubedemo.com/login'), { kind: 'browser', id: 'cubedemo-admin' })
  for (const url of ['https://docs.cubeapm.com', 'https://nobody.cubedemo.com', 'https://payment.cubedemo.com.example', 'nonsense', '']) assert.equal(targetOf(url), null, url)
})

test('a failing monitor hands off to its service, to failing traces that are there, and to its errors', () => {
  const { row } = listOf()
  const out = monitorHandoffs(row(20))
  assert.deepEqual(out.map(h => h.label), ['Open payment-service', 'Failing traces', 'Errors', 'Open in Explore'])
  const links = out.map(h => h.follow())
  assert.deepEqual(links[0].link, { view: 'service', serviceId: 'payment-service', subTab: 'errors' })
  assert.deepEqual(links[2].link, { view: 'errors', service: 'payment-service' })
  assert.deepEqual(links[3].link, { view: 'explore', datasource: 'prometheus', query: 'max(cube_synthetic_monitor{id="20"})' })
  const { link, range } = links[1]
  assert.equal(range.to - range.from, 600000)
  assert.ok(range.to <= NOW_SEC * 1000)
  const chips = filtersToChips(link.filters)
  const rows = traceSamplesFor(resolveWindow(range), chips).filter(r => applyChipsToLog(r, chips, getSpanFieldValue))
  assert.ok(rows.length > 0, 'Failing traces lands on rows')
  assert.ok(!JSON.stringify(links).includes('endpoint'), 'a health address is not one of the service\'s endpoints')
})

test('one that is not failing, or that nothing we trace answers, offers what there is', () => {
  const { row } = listOf()
  const labels = id => monitorHandoffs(row(id)).map(h => h.label)
  assert.deepEqual(labels(21), ['Open order-service', 'Open in Explore'])
  assert.equal(monitorHandoffs(row(21))[0].follow().link.subTab, 'overview')
  assert.deepEqual(labels(23), ['Open cubedemo-web in Browser', 'Open in Explore'])
  assert.deepEqual(labels(15), ['Open in Explore'])
})

test('the banner says how long and how, and that a check does not record why', () => {
  const { row } = listOf()
  assert.equal(bannerSentence(row(21)), null)
  const s = bannerSentence(row(20))
  assert.equal(s.lead, 'Unhealthy for 21m.')
  assert.equal(s.reading, 'It answers, but with a status code that does not match 200.')
  assert.match(s.cause, /^A check records only pass or fail; payment-service answers/)
  const store = createAlertsStore({})
  const { monitor } = store.actions.saveMonitor({ name: 'Nope', group_name: 'X', method: 'GET', url: 'https://nope.invalid', headers: {}, success_codes_regex: '2..' })
  const down = listOf(HOUR, store).row(monitor.id)
  assert.equal(down.stateWord, 'Down')
  assert.equal(bannerSentence(down).reading, 'It does not answer.')
  assert.match(bannerSentence(down).cause, /no service CubeAPM traces answers at this address\.$/)
  setLiveMonitors(MONITORS)
})

test('no word a screen prints has a dash for a pause, or a status code a check received', () => {
  const { rows } = listOf(preset('7d'))
  const said = JSON.stringify([STATE_META, rows.map(r => [
    r.requestText, bannerSentence(r), totalsText(r.figures), r.strip.blocks.map(b => blockTitle(b)), monitorHandoffs(r).map(h => [h.label, h.title]), unwatchedNote(r.rules),
  ])])
  assert.ok(!said.includes('—'))
  assert.doesNotMatch(said, /\b(503|403)\b/)
})
