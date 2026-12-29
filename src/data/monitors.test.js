// Monitors' data (docs/monitors/DESIGN.md 5.1 to 5.3). Risks: two figures for
// one monitor that cannot both be right (a strip that does not add up to the
// uptime over it), an edit or a pause that rewrites what was already checked,
// unchecked time counted as up or as down, and a monitor that answers wrongly
// read as one that does not answer. With locations and scripts (ours): a
// location's own trouble that fails a monitor most of the world can reach, a
// response time for a check nobody answered, and a scripted flow whose failures
// are not the payments' own.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CHECK_SEC, LOCATIONS, LOCATION_IDS, MONITORS, MONITORS_NOW, REGIONS, checkSpan, codeMatcher, dayBefore, errorSample, failedRuns, isScript, lastIncident, latestRun, liveMonitors, locationRuns, locationsOf,
  monitorFigures, monitorIdOfQuery, monitorIncidents, monitorNow, monitorRuns, monitorStateAt, pausedMonitor, resumedMonitor, revisedMonitor, scriptRuns,
  setLiveMonitors, spanBefore, spanFor, stripBlocks, upSample, usualResponse,
} from './monitors'
import { outagesOf } from './monitorAddresses'
import { HIDDEN, shopWalk } from './monitorScripts'
import { HISTORY_FROM } from './monitorClock'
import { findEndpoint } from './endpoints'
import { BASE_TIME, INCIDENT_START_MIN, incidentWeight, valueAtWeight } from './timeWindow'
import { FIELDS } from '@/components/shared/shop/shopCatalogue'
import { maskOf } from '@/components/shared/shop/shopLayout'
import { statusForErrorRate } from '@/utils/status'

const MIN = 60
const DAY = 86400
const NOW = MONITORS_NOW
const byId = id => MONITORS.find(m => m.id === id)
const span = value => checkSpan({ kind: 'preset', value })
const over = (m, value) => { const s = span(value); return monitorFigures(m, s.from, s.to) }
const floor2 = pct => Math.floor(pct * 100) / 100
const ofGroup = (group, value) => {
  const all = MONITORS.filter(m => m.group_name === group).map(m => over(m, value))
  return floor2((all.reduce((a, f) => a + f.up, 0) / all.reduce((a, f) => a + f.checked, 0)) * 100)
}
const [DOCS, MARKETING, CLOUDFLARE, PAYMENT, STOREFRONT, ADMIN, CHECKOUT, LOGIN] = [15, 14, 18, 20, 23, 24, 9, 10].map(byId)
const ADDRESSES = MONITORS.filter(m => !isScript(m))

test('the seed: the five monitors there were, unchanged and first, then the shop\'s five and its two scripts', () => {
  assert.deepEqual(MONITORS.map(m => m.id), [15, 14, 16, 18, 19, 20, 21, 22, 23, 24, 9, 10])
  assert.deepEqual(DOCS, {
    id: 15, group_name: 'CubeAPM Public', name: 'Docs', method: 'GET', url: 'https://docs.cubeapm.com', headers: {}, success_codes_regex: '200', status: 'ACTIVE',
  })
  assert.equal(liveMonitors(), MONITORS, 'Explore reads the seed until a store says otherwise')
  assert.equal(NOW % MIN, 0)
  assert.ok(NOW * 1000 <= BASE_TIME.getTime() && BASE_TIME.getTime() < (NOW + MIN) * 1000)
})

test('checkSpan is whole minutes: 60, 1,440 and 10,080, and never past now', () => {
  for (const [value, minutes] of [['1h', 60], ['24h', 1440]]) {
    assert.deepEqual(span(value), { from: NOW - minutes * MIN, to: NOW, minutes, endsNow: true, beforeFrom: NOW - 2 * minutes * MIN }, value)
  }
  // Calendar days: an hour either way across a clock change.
  assert.ok(Math.abs(span('7d').minutes - 10080) <= 60)
  assert.deepEqual(spanBefore(span('1h')), { from: NOW - 120 * MIN, to: NOW - 60 * MIN, minutes: 60, endsNow: false })
  const past = checkSpan({ kind: 'absolute', from: (NOW - 7200) * 1000 + 1500, to: (NOW - 3600) * 1000 + 1500 })
  assert.deepEqual(past, { from: NOW - 7200, to: NOW - 3600 + MIN, minutes: 61, endsNow: false, beforeFrom: NOW - 7200 - 61 * MIN }, 'the start down, the end up')
  const ahead = checkSpan({ kind: 'absolute', from: (NOW + 60) * 1000, to: (NOW + 600) * 1000 })
  assert.deepEqual([ahead.from, ahead.to], [NOW, NOW + MIN], 'a range in the future is still a span: the minute in progress')
})

// Where a day is not 24 hours long, midnight is not 86,400 seconds before
// midnight, and yesterday can be shorter than today has been so far.
test('yesterday starts at its own midnight across a clock change, and ends at the next one', () => {
  const zone = process.env.TZ
  const year = new Date(NOW * 1000).getFullYear()
  try {
    process.env.TZ = 'America/New_York'
    const midnight = (m, d) => new Date(year, m, d).getTime() / 1000
    // The clocks change on a Sunday: the days of 2 months that are not 24 hours.
    const odd = m => Array.from({ length: 28 }, (_, i) => i + 1).find(d => midnight(m, d + 1) - midnight(m, d) !== DAY)
    for (const [month, hours] of [[2, 23], [10, 25]]) {
      const d = odd(month)
      const today = { from: midnight(month, d + 1), to: midnight(month, d + 2), beforeFrom: dayBefore(midnight(month, d + 1)) }
      assert.equal(today.beforeFrom, midnight(month, d))
      const before = spanBefore(today)
      assert.deepEqual([before.from, before.minutes], [midnight(month, d), Math.min(hours, 24) * 60], `a day of ${hours} hours`)
    }
  } finally {
    if (zone == null) delete process.env.TZ
    else process.env.TZ = zone
  }
})

// The label says "the same stretch of yesterday", and the figure was the hours
// before midnight.
test('Today is compared with yesterday from its own midnight, for as long; every other range with the time just before it', () => {
  const at = (days, min = 0) => { const d = new Date(NOW * 1000); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - days).getTime() / 1000 + min * MIN }
  const [today, before] = [span('today'), spanBefore(span('today'))]
  assert.equal(today.from, at(0))
  // In the first minute of the day there is no whole one to count.
  assert.equal(today.to, Math.max(NOW, at(0) + MIN), 'Today ends at midnight; the checks end now')
  assert.equal(today.endsNow, true)
  assert.equal(before.from, at(1))
  assert.equal(before.to, Math.min(at(0), at(1) + today.to - today.from))
  assert.equal(before.minutes, (before.to - before.from) / MIN)

  // Twenty minutes of yesterday, from its first minute: in the comparison for as
  // much of them as have passed today, whatever the hour this runs.
  const dayOff = pausedMonitor({ ...DOCS, url: 'https://x.invalid' }, at(1, 20))
  assert.equal(monitorFigures(dayOff, before.from, before.to).down, Math.min(20, before.minutes))
  const soFar = span('todayf')
  assert.deepEqual([spanBefore(soFar).from, spanBefore(soFar).to], [2 * soFar.from - soFar.to, soFar.from], 'Today so far says "before midnight", and is')
})

test('the last hour', () => {
  const f = over(PAYMENT, '1h')
  assert.deepEqual([f.up, f.checked, f.unhealthy, f.down, f.incidents, floor2(f.uptimePct)], [39, 60, 21, 0, 1, 65])
  const c = over(CLOUDFLARE, '1h')
  assert.deepEqual([c.up, c.checked, c.unhealthy, c.incidents, floor2(c.uptimePct)], [59, 60, 1, 1, 98.33])
  const a = over(ADMIN, '1h')
  assert.deepEqual([a.checked, a.unchecked, a.uptimePct, a.incidents], [0, 60, null, 0], 'not checked is neither 0% nor 100%')
  for (const m of MONITORS.filter(x => ![PAYMENT, CLOUDFLARE, ADMIN, CHECKOUT].includes(x))) assert.equal(over(m, '1h').uptimePct, 100, m.name)
  assert.deepEqual(['External Deps', 'CubeAPM Public'].map(g => ofGroup(g, '1h')), [99.16, 100])
})

test('wider ranges', () => {
  const uptime = (m, value) => floor2(over(m, value).uptimePct)
  const back = (m, min) => floor2(monitorFigures(m, NOW - min * MIN, NOW).uptimePct)
  assert.deepEqual([uptime(PAYMENT, '6h'), uptime(PAYMENT, '24h'), back(PAYMENT, 2880), back(PAYMENT, 10080)], [94.16, 98.54, 99.27, 99.79])
  assert.deepEqual([uptime(CLOUDFLARE, '6h'), uptime(CLOUDFLARE, '24h'), back(CLOUDFLARE, 2880), back(CLOUDFLARE, 10080)], [98.88, 99.23, 99.13, 99.12])
  const week = monitorFigures(CLOUDFLARE, NOW - 7 * DAY, NOW)
  assert.deepEqual([week.incidents, week.unhealthy, week.down], [88, 83, 5])
  assert.equal(uptime(MARKETING, '24h'), 100)
  assert.equal(floor2(monitorFigures(MARKETING, NOW - 2 * DAY, NOW - DAY).uptimePct), 98.61, 'the outage was yesterday')
  assert.deepEqual([back(MARKETING, 2880), monitorFigures(MARKETING, NOW - 2 * DAY, NOW).down], [99.3, 20])
  const admin = monitorFigures(ADMIN, NOW - 7 * DAY, NOW)
  assert.deepEqual([admin.checked, admin.uptimePct, admin.unchecked], [5665, 100, 3 * 1440 + 95])
})

test('payment-service\'s monitor fails while the service\'s own errors are critical, and says since when', () => {
  assert.equal(statusForErrorRate(5.8), 'critical')
  const now = monitorNow(PAYMENT)
  assert.deepEqual([now.state, (NOW - now.since) / MIN, now.open], ['unhealthy', 21, false])
  assert.deepEqual([upSample(PAYMENT, NOW), errorSample(PAYMENT, NOW)], [0, 0], 'it answers, so it is not an error')
  assert.deepEqual(monitorNow(DOCS), { state: 'up', since: NOW - 90 * DAY, open: true, lastCheck: Math.floor(BASE_TIME.getTime() / 1000 / CHECK_SEC) * CHECK_SEC })
  const admin = monitorNow(ADMIN)
  assert.equal(admin.state, 'paused')
  assert.equal(admin.lastCheck, admin.since - CHECK_SEC, 'the last check before the pause')
})

test('runs have no gaps, both checks of a minute agree, and nothing is known of the future', () => {
  for (const m of MONITORS) {
    const runs = monitorRuns(m)
    assert.equal(runs[0].start, NOW - 90 * DAY)
    assert.equal(runs.at(-1).end, NOW + MIN)
    runs.slice(1).forEach((r, i) => {
      assert.equal(r.start, runs[i].end)
      assert.notEqual(r.state, runs[i].state, 'a change of state, or it is one run')
    })
    for (let t = NOW - 120 * MIN; t <= NOW; t += MIN) assert.equal(monitorStateAt(m, t), monitorStateAt(m, t + CHECK_SEC))
  }
  assert.equal(monitorRuns(PAYMENT), monitorRuns(PAYMENT), 'worked out once')
  for (const t of [NOW + MIN, NOW - 91 * DAY, NaN]) assert.equal(upSample(DOCS, t), null, String(t))
})

test('an incident keeps its true start and end, whatever the range cuts', () => {
  const outage = { from: NOW - (27 * 60 + 20) * MIN, to: NOW - 27 * 60 * MIN }
  const [i, ...rest] = monitorIncidents(MARKETING, NOW - 7 * DAY, NOW)
  assert.equal(rest.length, 0)
  assert.deepEqual(i, { state: 'down', start: outage.from, end: outage.to, ongoing: false, endedBy: 'up', down: 20, unhealthy: 0, inRange: 20 })
  const cut = monitorIncidents(MARKETING, NOW - 28 * 3600, outage.from + 10 * MIN)
  assert.deepEqual(cut, [{ ...i, inRange: 10 }], 'half of it in the range, resolved all the same')
  const [on] = monitorIncidents(PAYMENT, NOW - 3600, NOW)
  assert.deepEqual([on.ongoing, on.end, on.endedBy, on.unhealthy], [true, null, null, 21])
  const week = monitorIncidents(CLOUDFLARE, NOW - 7 * DAY, NOW)
  assert.ok(week.every((x, k) => k === 0 || x.start < week[k - 1].start), 'newest first')
  assert.equal((NOW - lastIncident(CLOUDFLARE).start) / MIN, 34)
  assert.equal(lastIncident(DOCS), null)
  assert.equal(lastIncident({ ...CLOUDFLARE, versions: [{ until: NOW - 8 * DAY, url: CLOUDFLARE.url, success_codes_regex: '2..' }], url: DOCS.url }), null, 'older than a week')
})

test('a run holding both kinds is Down, and its minutes stay apart', () => {
  // The wrong code for 11 minutes, then no answer for 10.
  const both = { ...PAYMENT, url: 'https://nope.invalid', versions: [{ until: NOW - 10 * MIN, url: PAYMENT.url, success_codes_regex: '200' }] }
  const [i, ...rest] = monitorIncidents(both, NOW - 3600, NOW)
  assert.equal(rest.length, 0, 'one incident')
  assert.deepEqual([i.state, i.unhealthy, i.down, i.ongoing], ['down', 11, 10, true])
  assert.deepEqual([errorSample(both, NOW), errorSample(both, NOW - 11 * MIN)], [1, 0])
})

test('an edit is judged from then on; what was already checked stands', () => {
  const edited = revisedMonitor(PAYMENT, { ...PAYMENT, success_codes_regex: '200|503' }, NOW)
  assert.deepEqual(edited.versions, [{ until: NOW, url: PAYMENT.url, success_codes_regex: '200', locations: PAYMENT.locations }])
  assert.deepEqual(revisedMonitor(DOCS, { ...DOCS, success_codes_regex: '2..' }, NOW).versions, [{ until: NOW, url: DOCS.url, success_codes_regex: '200' }], 'only what the record holds')
  assert.equal(monitorStateAt(edited, NOW), 'up')
  assert.equal(monitorStateAt(edited, NOW - MIN), 'unhealthy')
  const [i] = monitorIncidents(edited, NOW - 3600, NOW)
  assert.deepEqual([i.ongoing, i.endedBy, i.end], [false, 'up', NOW])
  assert.deepEqual(over(edited, '1h'), over(PAYMENT, '1h'), 'the hour before the edit reads the same')

  assert.equal(revisedMonitor(PAYMENT, { ...PAYMENT, name: 'Pay', headers: { a: 'b' } }, NOW).versions, undefined, 'a new name changes nothing that is judged')
  const twice = revisedMonitor(edited, { ...edited, url: 'https://nope.invalid' }, NOW)
  assert.deepEqual(twice.versions, edited.versions, 'two saves inside a minute are one edit')
  assert.equal(monitorStateAt(twice, NOW), 'down')
  const later = revisedMonitor({ ...edited, versions: [{ ...edited.versions[0], until: NOW - 600 }] }, { ...edited, url: 'https://nope.invalid' }, NOW)
  assert.equal(later.versions.length, 2)

  // The form hands over fields, not history.
  const paused = pausedMonitor({ ...PAYMENT, created_at: NOW - 600 }, NOW)
  const saved = revisedMonitor(paused, { id: 20, name: 'Pay', status: 'ACTIVE', url: PAYMENT.url, success_codes_regex: '200' }, NOW)
  assert.deepEqual([saved.status, saved.created_at, saved.pauses], ['PAUSED', NOW - 600, paused.pauses])
})

test('a pause stops the checks and rewrites nothing; resuming starts them again', () => {
  const paused = pausedMonitor(PAYMENT, NOW - 5 * MIN)
  assert.deepEqual([upSample(paused, NOW), errorSample(paused, NOW), upSample(paused, NOW - 6 * MIN)], [null, null, 0])
  const [i] = monitorIncidents(paused, NOW - 3600, NOW)
  assert.deepEqual([i.endedBy, i.end, i.ongoing], ['paused', NOW - 5 * MIN, false], 'cut short, not recovered')
  const f = over(paused, '1h')
  assert.deepEqual([f.up, f.checked, f.unchecked], [39, 55, 5])
  assert.equal(pausedMonitor(paused, NOW), paused, 'pausing twice keeps the first')

  const resumed = resumedMonitor(paused, NOW - 2 * MIN)
  assert.deepEqual([resumed.status, resumed.pauses], ['ACTIVE', [{ from: NOW - 5 * MIN, to: NOW - 2 * MIN }]])
  assert.deepEqual([monitorStateAt(resumed, NOW - 3 * MIN), monitorStateAt(resumed, NOW)], ['paused', 'unhealthy'])
  assert.deepEqual(resumedMonitor(pausedMonitor(DOCS, NOW), NOW).pauses, [], 'paused and resumed inside a minute: never paused')
  assert.equal(monitorRuns(resumedMonitor(ADMIN, NOW)).at(-1).state, 'up')
})

test('a monitor made a moment ago has one check and no past', () => {
  const made = { ...DOCS, id: 27, created_at: NOW }
  assert.deepEqual([monitorStateAt(made, NOW), monitorStateAt(made, NOW - MIN)], ['up', 'unknown'])
  assert.deepEqual([monitorNow(made).since, monitorNow(made).open], [NOW, false])
  assert.equal(over(made, '1h').uptimePct, null)
  const wrong = { ...made, url: 'https://nope.invalid' }
  assert.equal(monitorNow(wrong).state, 'down')
  assert.equal(monitorIncidents(wrong, NOW - 3600, NOW).length, 0, 'nothing was checked in the range')
  assert.equal(lastIncident(wrong).ongoing, true, 'and yet it is failing')
  assert.equal(monitorNow(pausedMonitor(made, NOW)).lastCheck, null, 'paused before its first check')
  for (const url of ['nonsense', '', undefined]) assert.equal(monitorNow({ ...made, url }).state, 'down', String(url))
  assert.equal(monitorNow({ ...made, success_codes_regex: '2(' }).state, 'unhealthy', 'a pattern nothing can match')
  assert.equal(monitorNow({ ...made, success_codes_regex: '20' }).state, 'unhealthy', 'the whole code has to match')
})

// Such a page said Down, last checked seconds ago, and nothing was checked; or
// Unhealthy, beside 100% uptime and no incidents.
test('a monitor made, resumed or edited this minute is counted up to and with it', () => {
  const over = (m, s) => { const own = spanFor(m, s); return { own, ...monitorFigures(m, own.from, own.to) } }
  const made = { ...DOCS, id: 27, created_at: NOW, url: 'https://x.invalid' }
  const resumed = resumedMonitor(ADMIN, NOW)
  for (const value of ['5m', '1h', '24h', '7d', 'today']) {
    const s = span(value)
    const f = over(made, s)
    assert.deepEqual([f.minutes, f.checked, f.down, f.incidents, f.uptimePct], [s.minutes, 1, 1, 1, 0], value)
    const { blocks, blockMin } = stripBlocks(made, f.own.from, f.own.to)
    assert.equal(blocks.at(-1).state, 'down', value)
    assert.deepEqual([blockMin, blocks.length], (({ blockMin: b, blocks: l }) => [b, l.length])(stripBlocks(DOCS, s.from, s.to)), 'its blocks line up with the row above')
  }
  assert.deepEqual([over(resumed, span('1h')).up, over(resumed, span('1h')).checked], [1, 1], 'back on after three days')

  const week = { from: NOW - 7 * DAY, to: NOW }
  assert.deepEqual([over(resumed, week).minutes, over(resumed, week).unchecked], [10080, 3 * 1440 + 95], 'the week, and the minute it is back')

  // An edit judges from its own minute on, either way.
  const failing = revisedMonitor(DOCS, { ...DOCS, success_codes_regex: '500' }, NOW)
  for (const value of ['5m', '1h', '24h', '7d']) {
    const s = span(value)
    const f = over(failing, s)
    assert.deepEqual([f.minutes, f.checked, f.unhealthy, f.incidents], [s.minutes, s.minutes, 1, 1], value)
    assert.ok(f.uptimePct < 100, value)
    assert.equal(stripBlocks(failing, f.own.from, f.own.to).blocks.at(-1).state, 'unhealthy', value)
    assert.deepEqual(monitorIncidents(failing, f.own.from, f.own.to).map(i => [i.state, i.ongoing, i.inRange]), [['unhealthy', true, 1]], value)
  }
  const mended = over(revisedMonitor(PAYMENT, { ...PAYMENT, success_codes_regex: '200|503' }, NOW), span('1h'))
  assert.deepEqual([mended.up, mended.unhealthy, mended.checked], [39, 21, 60], 'its first good minute is in, and its last bad ones stay')

  // Not where nothing changed in it, or nothing was checked.
  const same = (m, s, why) => assert.equal(spanFor(m, s), s, why)
  const hour = span('1h')
  same(revisedMonitor(failing, { ...failing, success_codes_regex: '200' }, NOW), hour, 'put back within the minute')
  same(failing, spanBefore(hour), 'the hour before')
  same(pausedMonitor(DOCS, NOW), hour, 'paused this minute')
  same({ ...made, created_at: NOW - MIN }, hour, 'a minute old')
  for (const m of ADDRESSES) same(m, hour, m.name)
  same(pausedMonitor(made, NOW), hour, 'paused before its first check')
  same(made, spanBefore(hour), 'an hour that ended before it was made')
})

test('one rule for which codes pass: the form says what the check will do', () => {
  assert.equal(codeMatcher('2('), null)
  assert.deepEqual([200, 503, 20, 2000].map(codeMatcher('200|503')), [true, true, false, false])
})

test('the strip is the figures again, in 30 blocks or fewer', () => {
  for (const value of ['5m', '15m', '1h', '2h', '6h', '24h', '2d', '7d', 'today']) {
    const s = span(value)
    for (const m of MONITORS) {
      const { blockMin, blocks } = stripBlocks(m, s.from, s.to)
      const f = monitorFigures(m, s.from, s.to)
      assert.ok(blocks.length >= 1 && blocks.length <= 30, `${m.name}, ${value}: ${blocks.length}`)
      assert.deepEqual([blocks[0].from, blocks.at(-1).to], [s.from, s.to])
      for (const k of ['minutes', 'up', 'down', 'unhealthy', 'unchecked', 'checked']) {
        assert.equal(blocks.reduce((a, b) => a + b[k], 0), f[k], `${m.name}, ${value}: ${k}`)
      }
      assert.ok(blocks.every(b => b.minutes <= blockMin && b.bad >= 0 && b.bad <= 1))
    }
  }
  const { blockMin, blocks } = stripBlocks(PAYMENT, NOW - 3600, NOW)
  assert.equal(blockMin, 2)
  assert.deepEqual(blocks.map(b => b.bad), [...Array(19).fill(0), 0.5, ...Array(10).fill(1)])
  assert.deepEqual([stripBlocks(DOCS, NOW - DAY, NOW).blockMin, stripBlocks(DOCS, NOW - 2 * DAY, NOW).blockMin, stripBlocks(DOCS, NOW - 7 * DAY, NOW).blockMin], [60, 120, 480])
  const uneven = stripBlocks(DOCS, NOW - 61 * MIN, NOW)
  assert.deepEqual([uneven.blockMin, uneven.blocks.length, uneven.blocks.at(-1).minutes], [5, 13, 1], 'the last says how short it is')
  assert.ok(stripBlocks(ADMIN, NOW - 3600, NOW).blocks.every(b => b.state === 'unknown' && b.bad === 0))
  assert.ok(stripBlocks(DOCS, NOW - 400 * DAY, NOW).blocks.length <= 30, 'longer than the widest block allows')
  // One minute failed, the next was paused: all of what was checked failed.
  const halfPaused = stripBlocks(pausedMonitor(PAYMENT, NOW - 5 * MIN), NOW - 3600, NOW).blocks.find(b => b.checked === 1)
  assert.deepEqual([halfPaused.minutes, halfPaused.unhealthy, halfPaused.bad], [2, 1, 1])
})

test('time before the history starts was not checked, and is said to be so', () => {
  const f = monitorFigures(DOCS, NOW - 91 * DAY, NOW - 89 * DAY)
  assert.deepEqual([f.minutes, f.checked, f.unchecked, f.uptimePct], [2880, 1440, 1440, 100])
})

test('the monitor a query names: one id, on either metric', () => {
  assert.equal(monitorIdOfQuery('max(cube_synthetic_monitor{id="15"}) by (id, group, name) == 0'), 15)
  assert.equal(monitorIdOfQuery('max(cube_synthetic_monitor_error{ name=~"a}b", id = "20" }) by (id) == 1'), 20)
  assert.equal(monitorIdOfQuery('cube_synthetic_monitor{id="7"} or cube_synthetic_monitor_error{id="7"}'), 7)
  for (const q of [
    'cube_synthetic_monitor', 'cube_synthetic_monitor{group="Cubedemo Shop"}', 'cube_synthetic_monitor{id=~"20|21"}', 'cube_synthetic_monitor{id!="20"}',
    'cube_synthetic_monitor{id="1"} or cube_synthetic_monitor{id="2"}', 'cube_synthetic_monitor{id="1"} or cube_synthetic_monitor',
    'my_cube_synthetic_monitor_total{id="3"}', 'cube_synthetic_monitor{slo_id="3"}', '', null, undefined,
  ]) assert.equal(monitorIdOfQuery(q), null, String(q))
})

test('what Explore reads follows what it is told', () => {
  const list = MONITORS.slice(1)
  setLiveMonitors(list)
  assert.equal(liveMonitors(), list)
  setLiveMonitors(MONITORS)
})

// ---------- Locations ----------

const HOUR = { from: NOW - 3600, to: NOW }

test('eight locations in four regions; a record that names none is checked from all of them', () => {
  assert.equal(LOCATIONS.length, 8)
  assert.deepEqual(REGIONS, ['Asia Pacific', 'Europe', 'North America', 'South America'])
  assert.deepEqual(locationsOf(DOCS), LOCATION_IDS)
  assert.deepEqual(locationsOf(STOREFRONT), LOCATION_IDS)
  assert.deepEqual(locationsOf({ locations: ['us-east-1', 'nowhere', 'ap-south-1'] }), ['ap-south-1', 'us-east-1'], 'in one order, and only those there are')
  assert.deepEqual(locationsOf({ locations: ['nowhere'] }), LOCATION_IDS)
  for (const m of MONITORS) assert.ok(locationsOf(m).length >= 3, `${m.name}: one location never fails it alone`)
})

test('a monitor\'s failures are seen from every location', () => {
  for (const m of [PAYMENT, CLOUDFLARE]) {
    const bad = monitorRuns(m).filter(r => r.state === 'unhealthy' || r.state === 'down')
    for (const id of locationsOf(m)) {
      for (const r of bad) assert.ok(['unhealthy', 'down'].includes(monitorStateOf(m, id, r.start)), `${m.name}, ${id}`)
    }
  }
  function monitorStateOf(m, id, t) { return locationRuns(m, id).find(r => t >= r.start && t < r.end).state }
  assert.deepEqual(locationRuns(PAYMENT, 'sa-east-1').map(r => r.state), ['unknown'], 'and nothing is known from where it is not checked')
  assert.equal(locationRuns(PAYMENT, 'ap-south-1'), locationRuns(PAYMENT, 'ap-south-1'), 'worked out once')
})

test('the storefront has been out of reach from one location for minutes, and is up', () => {
  const states = LOCATION_IDS.map(id => monitorNow(STOREFRONT, id).state)
  assert.deepEqual(states, [...Array(7).fill('up'), 'down'])
  const out = monitorNow(STOREFRONT, 'sa-east-1')
  assert.deepEqual([(NOW - out.since) / MIN, out.open], [9, false])
  assert.equal(monitorNow(STOREFRONT).state, 'up')
  assert.equal(over(STOREFRONT, '1h').uptimePct, 100)
  const f = monitorFigures(STOREFRONT, HOUR.from, HOUR.to, 'sa-east-1')
  assert.deepEqual([f.down, f.up, f.incidents], [9, 51, 1])
  assert.equal(stripBlocks(STOREFRONT, HOUR.from, HOUR.to, 'sa-east-1').blocks.reduce((a, b) => a + b.down, 0), 9)
})

test('a monitor fails with half of its locations, and never with fewer', () => {
  const only = (...locations) => ({ ...STOREFRONT, locations })
  assert.equal(monitorNow(only('sa-east-1')).state, 'down')
  assert.equal(monitorNow(only('sa-east-1', 'ap-south-1')).state, 'down', 'one of two is half')
  assert.equal(monitorNow(only('sa-east-1', 'ap-south-1', 'eu-west-2')).state, 'up')
  assert.equal(monitorNow(only('ap-south-1', 'eu-west-2')).state, 'up')
  for (const host of ['shop.cubedemo.com', 'docs.cubeapm.com', 'example.com']) {
    const list = outagesOf(host)
    assert.ok(list.length > 20 && list.length < 200, `${host}: ${list.length} in 90 days`)
    list.slice(1).forEach((o, i) => assert.ok(o.from >= list[i].to, 'one at a time'))
  }
})

test('response time is the distance and the address\'s own time, and there is none where nothing answered', () => {
  const ms = (m, id, span = HOUR) => usualResponse(m, id, span.from, span.to)
  const byDistance = ['ap-south-1', 'ap-southeast-1', 'eu-west-2', 'eu-central-1', 'ap-southeast-2', 'us-east-1', 'us-west-2', 'sa-east-1'].map(id => ms(STOREFRONT, id))
  byDistance.slice(1).forEach((v, i) => assert.ok(v > byDistance[i], `${byDistance.join(', ')}`))
  assert.ok(byDistance[0] < 150 && byDistance.at(-1) < 1200)
  assert.equal(ms(STOREFRONT, 'sa-east-1', { from: NOW - 8 * MIN, to: NOW }), null)
  assert.equal(ms(ADMIN, 'ap-south-1'), null, 'paused')
  assert.equal(ms({ ...DOCS, url: 'https://x.invalid' }, 'ap-south-1'), null)
  // The wrong code is an answer, and a slow one while the service is.
  const during = ms(PAYMENT, 'ap-south-1', { from: NOW - 15 * MIN, to: NOW })
  assert.ok(during > 600 && ms(PAYMENT, 'ap-south-1', spanBefore(HOUR_SPAN)) < 60, String(during))
  assert.ok(ms(STOREFRONT, 'ap-south-1', { from: NOW - 15 * MIN, to: NOW }) < 150, 'the storefront is not on the incident\'s path')
  // The middle of a quarter costs what the middle of an hour does.
  assert.ok(ms(STOREFRONT, 'eu-west-2', { from: NOW - 90 * DAY, to: NOW }) > 0)
})
const HOUR_SPAN = checkSpan({ kind: 'preset', value: '1h' })

test('changing where a monitor is checked from is an edit like any other', () => {
  const edited = revisedMonitor(STOREFRONT, { ...STOREFRONT, locations: ['sa-east-1'] }, NOW)
  assert.deepEqual(edited.versions, [{ until: NOW, url: STOREFRONT.url, success_codes_regex: '2..' }])
  assert.deepEqual([monitorStateAt(edited, NOW), monitorStateAt(edited, NOW - MIN)], ['down', 'up'])
  assert.deepEqual([monitorNow(edited, 'eu-west-2').state, monitorStateAt(STOREFRONT, NOW)], ['unknown', 'up'])
})

// ---------- Scripts ----------

const WEEK = { from: NOW - 7 * DAY, to: NOW + MIN }

test('checkout fails at Pay now, as often as the payments have since the incident began', () => {
  const runs = scriptRuns(CHECKOUT, { from: NOW - 59 * MIN, to: NOW + MIN })
  assert.equal(runs.length, 60, 'every minute')
  runs.slice(1).forEach((r, i) => assert.equal(r.atSec, runs[i].atSec - 60, 'newest first'))
  const failed = runs.filter(r => !r.ok)
  assert.ok(failed.every(r => r.failedStep === 7 && r.steps[6].target === 'Pay now' && r.state === 'unhealthy'))
  assert.ok(failed.every(r => (NOW - r.atSec) / MIN < INCIDENT_START_MIN))
  const { err } = findEndpoint('payment-service', 'POST /v1/payments')
  const expected = Array.from({ length: INCIDENT_START_MIN }, (_, k) => valueAtWeight(err, incidentWeight(k)) / 100).reduce((a, b) => a + b, 0)
  assert.equal(failed.length, 4)
  assert.ok(Math.abs(failed.length - expected) < 1, `${expected.toFixed(2)} at the endpoint's own rate`)
  assert.ok(!runs[0].ok && !runs[1].ok, 'the newest run is one of them, and not alone')
})

test('a failed run says what it saw, and what it did not get to', () => {
  const run = latestRun(CHECKOUT)
  assert.equal(run.id, scriptRuns(CHECKOUT, WEEK)[0].id)
  assert.equal(run.atSec, NOW)
  assert.deepEqual(run.steps.map(s => s.status), [...Array(6).fill('passed'), 'failed', 'skipped'])
  const { detail } = run.steps[6]
  assert.deepEqual([detail.service, detail.endpoint, detail.code], ['payment-service', 'POST /v1/payments', 503])
  assert.equal((detail.afterMs / 1000).toFixed(1), '1.9')
  assert.equal(run.steps[7].ms, null)
  assert.equal(run.durationMs, run.steps.reduce((a, s) => a + (s.ms ?? 0), 0))
  assert.ok(run.steps[6].ms > detail.afterMs)
})

test('a checkout that goes through waits at Pay now for what payment-service added', () => {
  const pay = (from, to) => scriptRuns(CHECKOUT, { from, to }).filter(r => r.ok && r.location === 'ap-south-1').map(r => r.steps[6].ms)
  const [before, during] = [pay(NOW - 120 * MIN, NOW - 60 * MIN), pay(NOW - 17 * MIN, NOW)]
  const { avg } = findEndpoint('payment-service', 'POST /v1/payments')
  const added = valueAtWeight(avg, 1) - avg.baseline
  assert.ok(added > 500)
  assert.ok(Math.min(...during) - Math.max(...before) > added - 60 && Math.max(...during) - Math.min(...before) < added + 60)
})

test('before the incident the flows pass, but for a location that could not open the shop', () => {
  const old = scriptRuns(CHECKOUT, { from: WEEK.from, to: NOW - INCIDENT_START_MIN * MIN }).filter(r => !r.ok)
  assert.ok(old.length >= 1 && old.length <= 2, String(old.length))
  const lost = outagesOf('shop.cubedemo.com')
  for (const r of old.filter(x => x.failedStep === 1)) {
    assert.equal(r.state, 'down')
    assert.ok(lost.some(o => o.location === r.location && r.atSec >= o.from && r.atSec < o.to), 'the storefront\'s own check lost it too')
  }
  const logins = scriptRuns(LOGIN, WEEK)
  assert.ok([2016, 2017].includes(logins.length), String(logins.length))
  assert.ok(logins.every(r => r.ok))
})

// A link to a run opened the next one a few minutes later, or silently the
// latest: runs were counted back from the moment the page loaded.
test('when a script runs, and where from, is read off the clock and not off the load', () => {
  for (const m of [CHECKOUT, LOGIN]) {
    for (const r of scriptRuns(m, { from: NOW - 3600, to: NOW + MIN })) {
      assert.equal((r.atSec - m.id * MIN) % m.every, 0, m.name)
      assert.equal(r.location, locationsOf(m)[Math.floor(r.atSec / m.every) % m.locations.length], m.name)
    }
  }
  // As far back as they go, the oldest one the one in force there.
  const oldest = scriptRuns(LOGIN, { from: HISTORY_FROM, to: HISTORY_FROM + 3600 }).at(-1)
  assert.ok(oldest.atSec - HISTORY_FROM < LOGIN.every)
  assert.equal(monitorRuns(LOGIN)[0].start, HISTORY_FROM)
})

test('a script\'s state is its last run\'s: the runs, the uptime and what an alert reads are one count', () => {
  for (const m of [CHECKOUT, LOGIN]) {
    for (const r of scriptRuns(m, { from: NOW - 6 * 3600, to: NOW + MIN })) {
      for (let t = r.atSec; t < Math.min(r.atSec + m.every, NOW + MIN); t += MIN) {
        assert.equal(monitorStateAt(m, t), r.state, m.name)
        assert.equal(upSample(m, t), r.ok ? 1 : 0)
      }
    }
    assert.deepEqual([...new Set(scriptRuns(m, HOUR).map(r => r.location))].sort(), [...m.locations].sort(), 'from each location in turn')
  }
  const own = spanFor(CHECKOUT, span('1h'))
  assert.deepEqual([own.from, own.to], [NOW - 59 * MIN, NOW + MIN], 'counted with its newest run')
  const f = monitorFigures(CHECKOUT, own.from, own.to)
  assert.deepEqual([f.checked, f.unhealthy], [60, scriptRuns(CHECKOUT, own).filter(r => !r.ok).length])
  assert.equal(monitorNow(CHECKOUT).lastCheck, NOW)
  assert.deepEqual(failedRuns(CHECKOUT, own.from, own.to), { down: 0, unhealthy: f.unhealthy }, 'and counted without being drawn up')
  assert.equal(failedRuns(DOCS, own.from, own.to), null, 'an address has no runs')
  const { lastCheck } = monitorNow(LOGIN)
  assert.equal(lastCheck, scriptRuns(LOGIN, WEEK)[0].atSec)
  assert.ok(NOW - lastCheck < LOGIN.every)
  assert.ok(NOW - monitorNow(LOGIN).since > 7 * DAY)
})

test('a script made here runs at once, and passes unless its first page does not open', () => {
  const made = { ...LOGIN, id: 40, created_at: NOW - 12 * MIN, steps: [{ id: 1, action: 'open', target: 'https://docs.cubeapm.com' }, { id: 2, action: 'expectText', target: 'Docs' }] }
  assert.deepEqual(scriptRuns(made, WEEK).map(r => (NOW - r.atSec) / MIN), [2, 7, 12])
  assert.ok(scriptRuns(made, WEEK).every(r => r.ok))
  assert.equal(shopWalk(made.steps), null, 'nobody can draw its pages')
  const lost = { ...made, steps: [{ ...made.steps[0], target: 'https://x.invalid' }, made.steps[1]] }
  assert.equal(monitorNow(lost).state, 'down')
  assert.deepEqual(latestRun(lost).steps.map(s => s.status), ['failed', 'skipped'])
  assert.equal(latestRun({ ...made, created_at: NOW }).atSec, NOW)
  // A clone of the checkout meets the same payments.
  const clone = { ...CHECKOUT, id: 41, created_at: NOW - 30 * MIN }
  assert.deepEqual(scriptRuns(clone, WEEK).filter(r => !r.ok).map(r => r.atSec), scriptRuns(CHECKOUT, { from: NOW - 30 * MIN, to: NOW + MIN }).filter(r => !r.ok).map(r => r.atSec))
})

test('a script edited or paused keeps the runs it had, with the steps they ran', () => {
  const edited = revisedMonitor(CHECKOUT, { ...CHECKOUT, steps: CHECKOUT.steps.slice(0, 5) }, NOW)
  assert.deepEqual(edited.versions, [{ until: NOW, type: 'browser', url: CHECKOUT.url, locations: CHECKOUT.locations, every: 60, steps: CHECKOUT.steps }])
  const [newest, older] = scriptRuns(edited, WEEK)
  assert.deepEqual([newest.ok, newest.steps.length, older.ok, older.steps.length], [true, 5, false, 8])
  assert.equal(monitorNow(edited).state, 'up')
  // Paused later in the minute of a run, which had already ended.
  const paused = pausedMonitor(CHECKOUT, NOW - 3 * MIN)
  assert.equal(scriptRuns(paused, WEEK)[0].atSec, NOW - 3 * MIN)
  assert.equal(monitorNow(paused).lastCheck, NOW - 3 * MIN)
  assert.equal(latestRun(paused).atSec, NOW - 3 * MIN)
  assert.equal(monitorNow(paused).since, NOW - 3 * MIN)
  // An address turned into a script, and the other way round.
  const turned = revisedMonitor(STOREFRONT, { ...LOGIN, id: 23 }, NOW)
  assert.equal(scriptRuns(turned, WEEK).length, 1)
  assert.equal(monitorStateAt(turned, NOW - MIN), 'up')
})

// Pausing took away the run on screen, a failed one, and the uptime rose by it.
test('pausing a script takes back no run, and none after it: its figures stand and nothing reads as failing now', () => {
  const paused = pausedMonitor(CHECKOUT, NOW)
  const own = spanFor(paused, span('1h'))
  assert.deepEqual(own, spanFor(CHECKOUT, span('1h')))
  assert.equal(latestRun(paused).id, latestRun(CHECKOUT).id)
  assert.equal(monitorFigures(paused, own.from, own.to).uptimePct, monitorFigures(CHECKOUT, own.from, own.to).uptimePct)
  assert.deepEqual(failedRuns(paused, own.from, own.to), failedRuns(CHECKOUT, own.from, own.to))
  assert.deepEqual([monitorNow(paused).state, monitorNow(paused).since, monitorStateAt(paused, NOW)], ['paused', NOW, 'paused'])
  assert.deepEqual([upSample(paused, NOW), errorSample(paused, NOW), upSample(paused, NOW - MIN)], [null, null, 0])
  const [incident] = monitorIncidents(paused, own.from, own.to)
  assert.deepEqual([incident.endedBy, incident.end, incident.ongoing], ['paused', NOW, false])
  // Off for two minutes, then on again: the run it was paused after is still there.
  const back = resumedMonitor(pausedMonitor(CHECKOUT, NOW - 2 * MIN), NOW)
  assert.deepEqual(scriptRuns(back, { from: NOW - 3 * MIN, to: NOW + MIN }).map(r => (NOW - r.atSec) / MIN), [0, 2, 3])
})

// The value was printed in the picture of the page and in its address bar.
test('a step made to hide its text hides it in the runs it had, and changes nothing that was checked', () => {
  const hide = (m, ...ids) => ({ ...m, steps: m.steps.map(s => (ids.includes(s.id) ? { ...s, secret: true } : s)) })
  const search = CHECKOUT.steps.find(s => s.action === 'type')
  const hidden = revisedMonitor(CHECKOUT, hide(CHECKOUT, search.id), NOW)
  assert.equal(hidden.versions, undefined, 'the same check')
  assert.deepEqual(scriptRuns(hidden, HOUR).map(r => r.ok), scriptRuns(CHECKOUT, HOUR).map(r => r.ok))
  // Hidden after its text was changed: the old text is as private.
  const retyped = revisedMonitor(CHECKOUT, { ...CHECKOUT, steps: CHECKOUT.steps.map(s => (s === search ? { ...s, value: 'speakers' } : s)) }, NOW - 5 * MIN)
  const later = revisedMonitor(retyped, hide(retyped, search.id), NOW)
  assert.equal(later.versions.length, 1)
  assert.ok(later.versions[0].steps.find(s => s.id === search.id).secret)
  assert.ok(!CHECKOUT.steps.find(s => s.id === search.id).secret, 'the seed is as it was')
})

test('what a step hides is on none of the shop\'s pages: not its field, its address, or where the shop prints it again', () => {
  const step = (action, target, value, secret) => ({ id: target, action, target, value, secret })
  const open = step('open', 'https://shop.cubedemo.com/login')
  const walkOf = (...steps) => JSON.stringify(shopWalk([open, ...steps]))
  const { email, address, card } = FIELDS
  for (const secret of [false, true]) {
    const found = shopWalk([open, step('type', 'Search', 'private words', secret), step('click', 'Halden wireless headphones')])
    assert.equal(JSON.stringify(found).includes('private'), !secret, 'a search, its address and the box over every page after it')
    assert.equal(found[1].url, `https://shop.cubedemo.com/search?q=${secret ? HIDDEN : 'private%20words'}`)
    // The checkout fills in the address a customer signed in with.
    const signedIn = [step('type', 'Email', email.sample, secret), step('click', 'Sign in'), step('click', 'Cart'), step('click', 'Checkout')]
    assert.equal(walkOf(...signedIn).includes(email.sample), !secret)
    const [, , account] = shopWalk([open, ...signedIn])
    assert.deepEqual([account.screen, maskOf(account.state).text], ['account', secret || undefined], 'which prints it')
    const paid = [step('click', 'Checkout'), step('type', address.label, '9 Private Road', secret), step('type', card.label, '4000 private', secret), step('click', 'Pay now')]
    const walk = shopWalk([open, ...paid])
    assert.equal(JSON.stringify(walk).includes('rivate'), !secret)
    assert.equal(maskOf(walk.at(-1).state).text, secret || undefined, 'the order says where it goes')
  }
})

test('the shop is walked page by page, and the last page is the order', () => {
  const walk = shopWalk(CHECKOUT.steps)
  assert.deepEqual(walk.map(w => w.screen), ['home', 'search', 'product', 'product', 'checkout', 'checkout', 'confirmed', 'confirmed'])
  assert.equal(walk[1].url, 'https://shop.cubedemo.com/search?q=headphones')
  assert.equal(walk[3].state.added, true)
  assert.equal(walk[5].state.cart.length, 1)
  assert.equal(shopWalk(CHECKOUT.steps), walk, 'the same pictures every time')
  assert.deepEqual(shopWalk(LOGIN.steps).map(w => w.screen), ['login', 'login', 'login', 'account', 'account'])
})
