// Monitors' data (docs/monitors/DESIGN.md 5.1 to 5.3). Risks: two figures for
// one monitor that cannot both be right (a strip that does not add up to the
// uptime over it), an edit or a pause that rewrites what was already checked,
// unchecked time counted as up or as down, and a monitor that answers wrongly
// read as one that does not answer.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CHECK_SEC, MONITORS, MONITORS_NOW, checkSpan, codeMatcher, dayBefore, errorSample, lastIncident, liveMonitors, monitorFigures, monitorIdOfQuery,
  monitorIncidents, monitorNow, monitorRuns, monitorStateAt, pausedMonitor, resumedMonitor, revisedMonitor, setLiveMonitors,
  spanBefore, spanFor, stripBlocks, upSample,
} from './monitors'
import { BASE_TIME } from './timeWindow'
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
const [DOCS, MARKETING, CLOUDFLARE, PAYMENT, ADMIN] = [15, 14, 18, 20, 24].map(byId)

test('the seed: the five monitors there were, unchanged and first, then the shop\'s five', () => {
  assert.deepEqual(MONITORS.map(m => m.id), [15, 14, 16, 18, 19, 20, 21, 22, 23, 24])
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
  for (const m of MONITORS.filter(x => ![PAYMENT, CLOUDFLARE, ADMIN].includes(x))) assert.equal(over(m, '1h').uptimePct, 100, m.name)
  assert.deepEqual(['Cubedemo Shop', 'External Deps', 'CubeAPM Public'].map(g => ofGroup(g, '1h')), [91.25, 99.16, 100])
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
  assert.deepEqual(edited.versions, [{ until: NOW, url: PAYMENT.url, success_codes_regex: '200' }])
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
  const made = { ...DOCS, id: 25, created_at: NOW }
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
  const made = { ...DOCS, id: 25, created_at: NOW, url: 'https://x.invalid' }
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
  for (const m of MONITORS) same(m, hour, m.name)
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
