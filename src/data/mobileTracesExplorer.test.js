// The Mobile Traces data: sessions from the Cubedemo Shop app, sampled per
// window, a histogram calibrated to prod's Last 1 hour legend, and trace ids
// that rebuild their request from nothing but the id.
//
// What these guard is the page's promises rather than the generator's
// internals: every facet value prod lists is there to click, the rare records
// (a crash, an ANR, an install, a request that never got an answer, a 4xx and a
// 5xx) are in every window long enough to ask about them, a field a record does
// not have is absent rather than blank, the hour's bars add up to the legend,
// and an id opened from any window — or typed in — resolves to that request or
// to nothing, never to a backend trace.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE_TIME, REFERENCE_WINDOW, INCIDENT_START_MIN, resolveWindow } from './timeWindow.js'
import {
  MOBILE_SERVICE, MOBILE_EVENT_TYPES, MOBILE_CATEGORIES, MOBILE_EVENT_DOMAINS, MOBILE_FACET_FIELDS,
  MOBILE_BAND_KEYS, mobileRowsForWindow, mobileVolumeForWindow, buildMobileFacets, mobileReferenceRows,
  mobileRecordForTraceId,
  MOBILE_SCENARIO, MOBILE_CRASHES, MOBILE_ANRS, MOBILE_TARGETS,
  mobileWord, mobileIdentity, buildMobileSession, mobileRecordAt,
} from './mobileTracesExplorer.js'
import { spanRows } from './tracesExplorer.js'
import { errorSpanRowsForWindow } from './errors.js'

const preset = v => resolveWindow({ kind: 'preset', value: v })
const DAY_MS = 86400000
// A past absolute window, so the generator is tested on a range that does not
// end at now as well as the trailing presets.
const yesterdayAfternoon = resolveWindow({
  kind: 'absolute', from: BASE_TIME.getTime() - DAY_MS - 3 * 3600000, to: BASE_TIME.getTime() - DAY_MS,
})
const WINDOWS = {
  '5m': preset('5m'), '15m': preset('15m'), '30m': preset('30m'), '1h': REFERENCE_WINDOW, '6h': preset('6h'),
  '24h': preset('24h'), '7d': preset('7d'), today: preset('today'), 'yesterday 3h': yesterdayAfternoon,
}
const ROWS = Object.fromEntries(Object.entries(WINDOWS).map(([k, w]) => [k, mobileRowsForWindow(w)]))
const LONG = Object.keys(WINDOWS).filter(k => WINDOWS[k].pastMinutes >= 15)

const hasKey = (row, k) => Object.prototype.hasOwnProperty.call(row.tags, k)
const eventType = r => r.tags.eventType
const isRequest = r => eventType(r) === 'MobileRequest' || eventType(r) === 'MobileRequestError'
const isScreen = r => eventType(r) === 'Mobile' && r.tags.category === 'Interaction'
const isCustom = r => r.tags['event.domain'] === 'nr.mobile.custom'
const isInstall = r => r.spanName === 'Mobile/App/Install'

test('the same window builds the same rows every time', () => {
  for (const k of ['1h', '7d', 'yesterday 3h']) {
    assert.deepEqual(mobileRowsForWindow(WINDOWS[k]), ROWS[k], k)
  }
  assert.deepEqual(mobileRowsForWindow(REFERENCE_WINDOW), mobileReferenceRows)
})

test('rows sit inside the window and before now, newest first', () => {
  for (const [k, win] of Object.entries(WINDOWS)) {
    const lo = win.start * 1000
    const hi = Math.min(win.end, win.nowSec) * 1000
    const rows = ROWS[k]
    // Today is only as long as the day so far, which a run just after
    // midnight makes too short to promise anything in.
    if (win.pastMinutes >= 5) assert.ok(rows.length > 0, `${k} has rows`)
    for (const r of rows) {
      const t = r.time.getTime()
      assert.ok(t >= lo && t < hi, `${k}: ${r.id} at ${r.time.toISOString()} outside the window`)
    }
    for (let i = 1; i < rows.length; i++) {
      assert.ok(rows[i - 1].time >= rows[i].time, `${k}: rows ${i - 1} and ${i} out of order`)
    }
  }
})

test('a table-sized sample: a few hundred an hour, capped for a week, enough for five minutes', () => {
  assert.ok(ROWS['1h'].length >= 300 && ROWS['1h'].length <= 600, `1h: ${ROWS['1h'].length}`)
  assert.ok(ROWS['5m'].length >= 60, `5m: ${ROWS['5m'].length}`)
  for (const k of ['6h', '24h', '7d']) assert.ok(ROWS[k].length <= 650, `${k}: ${ROWS[k].length}`)
})

test('row ids are unique, deterministic and in their own space', () => {
  for (const [k, rows] of Object.entries(ROWS)) {
    const ids = new Set(rows.map(r => r.id))
    assert.equal(ids.size, rows.length, `${k} has duplicate ids`)
    for (const r of rows) assert.ok(r.id.startsWith('mob_'), r.id)
  }
})

test('the hour holds every eventType, category and event.domain prod lists', () => {
  const rows = mobileReferenceRows
  const values = f => new Set(rows.map(r => r.tags[f]).filter(v => v != null && v !== ''))
  assert.deepEqual([...values('eventType')].sort(), [...MOBILE_EVENT_TYPES].sort())
  assert.deepEqual([...values('category')].sort(), [...MOBILE_CATEGORIES].sort())
  assert.deepEqual([...values('event.domain')].sort(), [...MOBILE_EVENT_DOMAINS].sort())
  assert.deepEqual([...values('service')], [MOBILE_SERVICE])
  assert.deepEqual([...values('span_kind')], ['client'])
  assert.deepEqual([...values('env')], ['UNSET'])
  assert.deepEqual([...values('cube.eventType')].sort(), ['ANR', 'MobileSession'])
})

test('every window of 15 minutes or more shows each rare record', () => {
  for (const k of LONG) {
    const rows = ROWS[k]
    const has = (what, fn) => assert.ok(rows.some(fn), `${k} has ${what}`)
    has('a crash', r => eventType(r) === 'MobileCrash')
    has('an ANR', r => eventType(r) === 'ANR')
    has('an install', isInstall)
    has('a request that never got an answer', r => r.tags.status_code === '0' && r.tags.errorType === 'NetworkError')
    has('a 4xx', r => /^4\d\d$/.test(r.tags.status_code ?? ''))
    has('a 5xx', r => /^5\d\d$/.test(r.tags.status_code ?? ''))
    has('a failed payment-provider request', r => r.tags.category === 'payments' && eventType(r) === 'MobileRequestError')
  }
})

test('a field a record does not have is absent, not blank', () => {
  for (const [k, rows] of Object.entries(ROWS)) {
    for (const r of rows) {
      for (const [key, v] of Object.entries(r.tags)) {
        assert.equal(typeof v, 'string', `${k}: ${r.id} ${key} is ${typeof v}`)
        assert.notEqual(v, '', `${k}: ${r.id} ${key} is blank`)
      }
    }
  }
  const rows = mobileReferenceRows
  const noStatus = rows.filter(r => eventType(r) === 'MobileCrash' || eventType(r) === 'ANR' || isCustom(r))
  assert.ok(noStatus.length > 0)
  for (const r of noStatus) {
    for (const key of ['status_code', 'duration', 'trace_id', 'span_id']) assert.ok(!hasKey(r, key), `${r.spanName} has ${key}`)
    assert.equal(r.statusCode, '')
    assert.equal(r.durationNs, null)
    assert.equal(r.traceId, '')
  }
  const screens = rows.filter(isScreen)
  assert.ok(screens.length > 0)
  for (const r of screens) {
    assert.ok(/^Display \w+(ViewController|Activity)$/.test(r.spanName), r.spanName)
    assert.equal(r.tags.status_code, 'UNSET')
    for (const key of ['duration', 'trace_id', 'span_id']) assert.ok(!hasKey(r, key), `${r.spanName} has ${key}`)
    assert.equal(r.durationNs, null)
  }
})

test('requests carry a code, a duration and a trace; an install carries its trace', () => {
  const requests = mobileReferenceRows.filter(isRequest)
  assert.ok(requests.length > 100)
  for (const r of requests) {
    assert.ok(/^HTTP (GET|POST) [\w.-]+$/.test(r.spanName), r.spanName)
    assert.ok(/^\d+$/.test(r.tags.status_code), r.tags.status_code)
    assert.equal(r.tags.statusCode, r.tags.status_code)
    assert.equal(r.statusCode, r.tags.status_code)
    assert.ok(Number(r.tags.duration) > 0)
    assert.equal(r.durationNs, Number(r.tags.duration))
    assert.ok(/^[0-9a-f]{32}$/.test(r.traceId) && r.traceId === r.tags.trace_id)
    assert.ok(/^[0-9a-f]{16}$/.test(r.spanId) && r.spanId === r.tags.span_id)
    assert.equal(r.tags.requestUrl, `https://${r.tags.requestDomain}${r.tags.requestPath}`)
    if (eventType(r) === 'MobileRequest') assert.equal(r.tags.status_code, '200')
    else assert.ok(['HTTPError', 'NetworkError'].includes(r.tags.errorType))
    if (r.tags.errorType === 'NetworkError') {
      assert.equal(r.tags.status_code, '0')
      assert.equal(r.tags.bytesReceived, '0')
      assert.ok(r.tags.networkError && /^-\d+$/.test(r.tags.networkErrorCode))
    }
  }
  const installs = mobileReferenceRows.filter(isInstall)
  assert.ok(installs.length > 0)
  for (const r of installs) {
    assert.ok(!hasKey(r, 'eventType') && !hasKey(r, 'category'))
    assert.equal(r.tags['event.domain'], 'nr.mobile')
    assert.equal(r.tags.status_code, 'UNSET')
    assert.ok(/^[0-9a-f]{32}$/.test(r.traceId))
    assert.equal(r.spanId, '0000000000000001')
    assert.equal(r.tags.count, '1')
  }
})

test('no tag that would change how the shared drawer reads a record', () => {
  const banned = [
    'host', 'host.name', 'hostname', 'pod_name', 'db.system', 'endpoint', 'http.route', 'root_name',
    'http.status_code', 'exception.type', 'error.type', 'error.class', 'status',
  ]
  for (const r of mobileReferenceRows) {
    for (const key of Object.keys(r.tags)) {
      assert.ok(!banned.includes(key) && !key.startsWith('k8s.'), `${r.spanName} carries ${key}`)
    }
  }
})

test('every record of a session ran on one device, build, country and connection', () => {
  const SESSION_FIELDS = ['device_id', 'device_model', 'os_name', 'os_version', 'platform', 'app_build', 'countryCode', 'connectionType']
  for (const k of ['1h', '7d']) {
    const bySession = new Map()
    for (const r of ROWS[k]) {
      const key = r.tags.session_id
      assert.ok(key, `${r.id} has a session`)
      if (!bySession.has(key)) bySession.set(key, r)
      const first = bySession.get(key)
      for (const f of SESSION_FIELDS) assert.equal(r.tags[f], first.tags[f], `${k}: ${f} changes within ${key}`)
    }
    assert.ok(bySession.size >= 10, `${k}: ${bySession.size} sessions`)
  }
})

test('a crash carries the trail its session left, and its stack, as JSON strings', () => {
  for (const k of LONG) {
    for (const crash of ROWS[k].filter(r => eventType(r) === 'MobileCrash')) {
      // Swift crashes on an iPhone and Kotlin on an Android phone: the file and
      // the device can never say two different things.
      const swift = /^\w+\.swift line \d+ in Cubedemo\./.test(crash.tags.crash_location)
      const kotlin = /^\w+\.kt line \d+ in com\.cubedemo\.shop\./.test(crash.tags.crash_location)
      assert.ok(swift || kotlin, crash.tags.crash_location)
      assert.equal(crash.tags.platform, swift ? 'ios' : 'android')
      const trail = JSON.parse(crash.tags.analytics_events)
      assert.ok(Array.isArray(trail) && trail.length > 0 && trail.length <= 8)
      for (const e of trail) assert.ok(e.timestamp < crash.time.getTime(), 'trail entries precede the crash')
      // The request whose failure left the app in the state it crashed in.
      const last = trail[trail.length - 1]
      assert.equal(last.eventType, 'MobileRequestError')
      assert.equal(last.statusCode, 0)
      const stack = JSON.parse(crash.tags.stacktrace)
      assert.equal(stack.crashed, true)
      assert.ok(stack.stack.length > 0 && stack.stack[0].fileName && stack.stack[0].methodName)
      assert.ok(crash.tags.crash_location.startsWith(stack.stack[0].fileName))
    }
    for (const anr of ROWS[k].filter(r => eventType(r) === 'ANR')) {
      assert.equal(anr.tags.platform, 'android')
      assert.ok(anr.tags.thread_dump.includes('"main"'))
    }
  }
})

/* ---- the app's crashes and freezes, over every identity that is forced into one ---- */

const DAY_AGO = BASE_TIME.getTime() - 26 * 3600000 // clear of the incident
const forced = scenario => Array.from({ length: 4096 }, (_, slot) => buildMobileSession(mobileWord(scenario, slot), DAY_AGO))
const share = (list, key) => {
  const n = new Map()
  for (const v of list) n.set(key(v), (n.get(key(v)) ?? 0) + 1)
  return k => (n.get(k) ?? 0) / list.length
}

test('every crash the app has happens, as often as its weight, and always reaches its record', () => {
  assert.equal(MOBILE_CRASHES.length, 7)
  assert.equal(new Set(MOBILE_CRASHES.map(c => c.location)).size, 7)
  const sessions = forced(MOBILE_SCENARIO.crash)
  const total = MOBILE_CRASHES.reduce((a, c) => a + c.weight, 0)
  const got = share(sessions, s => s.crash.location)
  for (const c of MOBILE_CRASHES) {
    assert.ok(Math.abs(got(c.location) - c.weight / total) < 0.04, `${c.location}: ${got(c.location)}`)
    assert.ok(MOBILE_TARGETS[c.trigger], c.trigger)
    assert.ok(c.firstSeenDays > 0 && /^4\.\d\.\d$/.test(c.firstSeenIn))
    assert.equal(c.platform, c.location.includes('.swift') ? 'ios' : 'android')
    // The stack says the same place the location does.
    const [top] = c.frames
    assert.ok(c.location.startsWith(`${top.fileName} line ${top.lineNumber} in `), c.location)
    assert.ok(c.platform === 'ios' || c.frames.length === 6, `${c.location}: ${c.frames.length} frames`)
  }
  for (const s of sessions) {
    const last = s.events[s.events.length - 1]
    assert.equal(last.kind, 'crash', `${s.word}: ends on ${last.kind}`)
    assert.equal(s.platform, s.crash.platform)
    // What the phone's own error says is in its own platform's words.
    const trigger = s.events[s.events.length - 2]
    assert.equal(trigger.key, s.crash.trigger)
    assert.match(trigger.network.message, s.platform === 'ios' ? /^NSURLError/ : /^java/)
  }
})

test('the crash the newest build brought happens on no other build', () => {
  const sessions = forced(MOBILE_SCENARIO.crash)
  const imageCache = sessions.filter(s => s.crash.location.startsWith('ImageCache.swift'))
  assert.ok(imageCache.length > 1000)
  assert.deepEqual([...new Set(imageCache.map(s => s.appBuild))], ['4.2.8'])
  assert.ok(imageCache.every(s => s.common.app_build === '4.2.8' && s.common['service.version'] === '4.2.8'))
  assert.ok(new Set(sessions.filter(s => !s.crash.build).map(s => s.appBuild)).size > 1, 'the others happen on several')
})

test('every freeze the app has happens, reaches its record, and waits exactly five seconds', () => {
  assert.equal(MOBILE_ANRS.length, 3)
  const sessions = forced(MOBILE_SCENARIO.anr)
  const got = share(sessions, s => s.anr.description)
  for (const a of MOBILE_ANRS) assert.ok(Math.abs(got(a.description) - a.weight / 21) < 0.04, a.description)
  for (const s of sessions) {
    const idx = s.events.length - 1
    assert.equal(s.events[idx].kind, 'anr')
    assert.equal(s.platform, 'android')
  }
  for (const a of MOBILE_ANRS) {
    const s = sessions.find(x => x.anr === a)
    const { tags } = mobileRecordAt(s, s.events.length - 1)
    assert.equal(tags.description, a.description)
    assert.equal(tags.importance, a.importance)
    assert.equal(tags.app_state, a.app_state)
    assert.equal(tags.thread_dump, a.dump)
    assert.match(a.dump, /^"main" /)
    assert.equal(a.dump.split('\n\n').length, 2, 'the main thread and the one it waits on')
  }
  // Only the tap names a lock, and both ends of it are in its dump.
  const [tap, ...others] = MOBILE_ANRS
  assert.match(tap.description, /Waited 5000ms/)
  const lock = tap.dump.match(/waiting to lock (<0x[0-9a-f]+>).* held by thread (\d+)/)
  assert.ok(tap.dump.includes(`tid=${lock[2]} `) && tap.dump.includes(`- locked ${lock[1]}`))
  for (const a of others) assert.ok(!a.dump.includes('held by'), a.description)
})

test('a phone, its maker and its Android version go together', () => {
  const seen = new Map()
  for (let slot = 0; slot < 4096; slot++) {
    const { common } = mobileIdentity(mobileWord(MOBILE_SCENARIO.natural, slot), DAY_AGO)
    const key = common.device_model
    if (!seen.has(key)) seen.set(key, new Set())
    seen.get(key).add(`${common.device_manufacturer} ${common.os_name} ${common.os_version}`)
    assert.equal(common.os_major_version, common.os_version.split('.')[0])
  }
  assert.deepEqual([...seen.get('Galaxy S23')], ['Samsung Android 13'])
  assert.deepEqual([...seen.get('Redmi Note 12')], ['Xiaomi Android 12'])
  assert.deepEqual([...seen.get('Pixel 8')], ['Google Android 14'])
  assert.equal(seen.size, 7)
})

test('in a session that ends in a crash or a freeze, a request starts after what came before it', () => {
  let longest = 0
  for (const scenario of [MOBILE_SCENARIO.crash, MOBILE_SCENARIO.anr]) {
    for (let slot = 0; slot < 4096; slot += 3) {
      const word = mobileWord(scenario, slot)
      const { events } = buildMobileSession(word, DAY_AGO)
      events.forEach((ev, i) => {
        if (ev.kind !== 'request') return
        // Recorded at `at`, so it was sent its own duration before that.
        assert.ok(ev.at - ev.durMs >= events[i - 1].at, `${word}, event ${i}: ${ev.at} less ${ev.durMs} against ${events[i - 1].at}`)
        longest = Math.max(longest, ev.durMs)
      })
      // And the same wherever it is put, the outage included.
      const now = buildMobileSession(word, BASE_TIME.getTime() - 5 * 60000).events
      assert.deepEqual(now.map(ev => [ev.kind, ev.at, ev.code]), events.map(ev => [ev.kind, ev.at, ev.code]))
    }
  }
  assert.ok(longest > 30000, 'none of them waited long enough to prove it')
})

test('a session with the outage settled is itself wherever it is put', () => {
  const [quiet, inside] = [DAY_AGO, BASE_TIME.getTime() - 10 * 60000]
  const of = (scenario, slot, at) => buildMobileSession(mobileWord(scenario, slot), at).events.map(ev => [ev.kind, ev.at, ev.code])
  for (let slot = 0; slot < 4096; slot += 7) {
    assert.deepEqual(of(MOBILE_SCENARIO.calm, slot, inside), of(MOBILE_SCENARIO.natural, slot, quiet))
    assert.deepEqual(of(MOBILE_SCENARIO.outage, slot, quiet), of(MOBILE_SCENARIO.natural, slot, inside))
  }
})

test('a session lasts to its last event and then as long as the last screen is read', () => {
  const lengths = []
  for (let slot = 0; slot < 4096; slot++) {
    const s = buildMobileSession(mobileWord(MOBILE_SCENARIO.natural, slot), DAY_AGO)
    const idx = s.events.findIndex(ev => ev.kind === 'session')
    const { timeSinceLoad } = mobileRecordAt(s, idx).tags
    assert.equal(typeof timeSinceLoad, 'string')
    assert.match(timeSinceLoad, /^\d+\.\d{3}$/)
    assert.equal(timeSinceLoad, s.lengthSec.toFixed(3))
    const last = s.events[s.events.length - 1]
    const after = s.lengthSec - last.at / 1000
    if (last.kind === 'crash' || last.kind === 'anr') assert.equal(after, 0)
    else assert.ok(after >= 25 && after < 1000, `${slot}: ${after}s after the last event`)
    lengths.push(s.lengthSec)
  }
  lengths.sort((a, b) => a - b)
  const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length
  assert.ok(Math.abs(mean - 295.7) < 1, `mean ${mean}`)
  assert.ok(Math.abs(lengths[2048] - 193) < 2, `median ${lengths[2048]}`)
  assert.ok(lengths[4095] < 1100, `longest ${lengths[4095]}`)
})

test('row level follows the record severity', () => {
  for (const r of mobileReferenceRows) {
    const code = r.tags.status_code ?? ''
    const fatal = eventType(r) === 'MobileCrash' || eventType(r) === 'ANR'
    const want = fatal || code === '0' || /^5\d\d$/.test(code) ? 'error' : /^4\d\d$/.test(code) ? 'warn' : 'info'
    assert.equal(r.level, want, `${r.spanName} ${code}`)
    assert.equal(r.message, 'UNSET')
    assert.equal(r.spanKind, 'client')
    assert.equal(r.service, MOBILE_SERVICE)
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(r.dateStr) && /^\d{2}:\d{2}:\d{2}\.\d{3}$/.test(r.timeStr))
  }
})

test('the outage reaches the phone: payment calls fail inside the incident', () => {
  const nowMs = REFERENCE_WINDOW.nowSec * 1000
  const inIncident = r => (nowMs - r.time.getTime()) / 60000 < INCIDENT_START_MIN
  const failedPayments = mobileReferenceRows.filter(r =>
    r.tags.requestDomain === 'api.cubedemo.com' && r.tags.requestPath === '/v1/payments' && /^5\d\d$/.test(r.tags.status_code ?? ''))
  assert.ok(failedPayments.some(inIncident), 'a 5xx on POST /v1/payments during the incident')
  assert.ok(failedPayments.every(r => r.tags.category === 'api'))
})

/* ---- volume ---- */

const sum = (vol, k) => vol.reduce((a, b) => a + b[k], 0)

test('one volume entry per bucket, labelled as the axis is, future buckets empty', () => {
  for (const k of ['5m', '1h', '7d', 'today']) {
    const win = WINDOWS[k]
    const vol = mobileVolumeForWindow(win)
    assert.equal(vol.length, win.buckets.length)
    vol.forEach((e, i) => {
      const b = win.buckets[i]
      assert.equal(e.label, b.label)
      assert.equal(e.t, b.t)
      assert.equal(e.m, b.m)
      assert.equal(e.exactTime, b.exactTime)
      assert.equal(e.total, MOBILE_BAND_KEYS.reduce((a, key) => a + e[key], 0))
      if (b.future) for (const key of [...MOBILE_BAND_KEYS, 'total']) assert.equal(e[key], 0)
    })
  }
  // Today's 30-minute bars have all begun by 23:30, so read it at noon, where
  // the afternoon is still to come and has to be drawn empty.
  const noon = new Date(BASE_TIME)
  noon.setHours(12, 0, 0, 0)
  const todayAtNoon = resolveWindow({ kind: 'preset', value: 'today' }, noon.getTime())
  const future = mobileVolumeForWindow(todayAtNoon).filter((e, i) => todayAtNoon.buckets[i].future)
  assert.ok(future.length > 0, 'no bucket of today is still to come at noon')
  for (const e of future) assert.equal(e.total, 0)
})

test('Last 1 hour adds up to prod\'s legend, band by band', () => {
  const vol = mobileVolumeForWindow(REFERENCE_WINDOW)
  const targets = { ok: 86200, none: 9790, warn: 692, fail: 1570 }
  for (const [k, want] of Object.entries(targets)) {
    const got = sum(vol, k)
    assert.ok(Math.abs(got - want) / want <= 0.02, `${k}: ${got} vs ${want}`)
  }
  const total = sum(vol, 'total')
  assert.ok(Math.abs(total - 98270) / 98270 <= 0.02, `total ${total}`)
})

test('the failing band carries the incident: high inside it, diluted by a wider window', () => {
  const vol = mobileVolumeForWindow(REFERENCE_WINDOW)
  const inside = vol.filter((e, i) => REFERENCE_WINDOW.buckets[i].w >= 1)
  const before = vol.filter((e, i) => REFERENCE_WINDOW.buckets[i].w === 0)
  const rate = es => sum(es, 'fail') / es.length
  assert.ok(rate(inside) > 2.5 * rate(before), `${rate(inside)} vs ${rate(before)}`)

  const perMin = k => sum(mobileVolumeForWindow(WINDOWS[k]), 'fail') / WINDOWS[k].pastMinutes
  const share = k => { const v = mobileVolumeForWindow(WINDOWS[k]); return sum(v, 'fail') / sum(v, 'total') }
  // Against the hour, not 7d against 24h: both are far enough out that the
  // incident is under 2% of either, and the bucket noise is wider than that.
  assert.ok(perMin('24h') < 0.75 * perMin('1h') && perMin('7d') < 0.75 * perMin('1h'))
  assert.ok(share('24h') < share('1h') && share('7d') < share('1h'))
  assert.ok(share('15m') > share('1h'), 'a window inside the incident reads worse than the hour')
})

/* ---- trace ids ---- */

test('every row\'s trace id rebuilds that row, from any window', () => {
  for (const k of ['15m', '1h', '7d', 'yesterday 3h']) {
    const withTrace = ROWS[k].filter(r => r.traceId)
    assert.ok(withTrace.length > 0)
    for (const r of withTrace) {
      const back = mobileRecordForTraceId(r.traceId)
      assert.ok(back, `${k}: ${r.traceId} does not resolve`)
      assert.equal(back.id, r.id)
      assert.equal(back.spanName, r.spanName)
      assert.equal(back.time.getTime(), r.time.getTime())
      assert.equal(back.statusCode, r.statusCode)
      assert.deepEqual(back.tags, r.tags)
    }
  }
})

test('only requests and installs carry a trace id', () => {
  for (const r of mobileReferenceRows) {
    assert.equal(Boolean(r.traceId), isRequest(r) || isInstall(r), `${r.spanName}`)
  }
})

test('an id that is not a mobile trace is not found', () => {
  assert.equal(mobileRecordForTraceId('0123456789abcdef0123456789abcdef'), null)
  assert.equal(mobileRecordForTraceId('f'.repeat(32)), null)
  assert.equal(mobileRecordForTraceId(''), null)
  assert.equal(mobileRecordForTraceId(null), null)
  assert.equal(mobileRecordForTraceId(undefined), null)
  assert.equal(mobileRecordForTraceId('not-a-trace'), null)
  assert.equal(mobileRecordForTraceId(mobileReferenceRows.find(r => r.traceId).traceId.toUpperCase()), null)
  // A backend span's id and an Errors-page sample's id are other datasources'
  // traces, and must not decode here into a request that never happened.
  assert.equal(mobileRecordForTraceId(spanRows[0].traceId), null)
  const sample = errorSpanRowsForWindow(REFERENCE_WINDOW)[0]
  assert.ok(sample?.traceId)
  assert.equal(mobileRecordForTraceId(sample.traceId), null)
  // One flipped digit fails the checksum.
  const real = mobileReferenceRows.find(r => r.traceId).traceId
  const flipped = real.slice(0, 31) + (real[31] === '0' ? '1' : '0')
  assert.equal(mobileRecordForTraceId(flipped), null)
})

/* ---- facets ---- */

test('the rail is pinned to prod\'s stream labels, in prod\'s order', () => {
  const facets = buildMobileFacets(mobileReferenceRows)
  assert.deepEqual(Object.keys(facets), MOBILE_FACET_FIELDS)
  assert.deepEqual(MOBILE_FACET_FIELDS, ['category', 'cube.eventType', 'event.domain', 'eventType', 'service'])
  assert.deepEqual(facets.service, [{ value: MOBILE_SERVICE, count: mobileReferenceRows.length }])
  for (const [field, values] of Object.entries(facets)) {
    for (let i = 1; i < values.length; i++) {
      const a = values[i - 1], b = values[i]
      assert.ok(a.count > b.count || (a.count === b.count && a.value.localeCompare(b.value) < 0), `${field} order`)
    }
    const counted = mobileReferenceRows.filter(r => r.tags[field] != null && r.tags[field] !== '').length
    assert.equal(values.reduce((a, v) => a + v.count, 0), counted, field)
  }
})

test('facets skip blanks and leave out a field no row carries', () => {
  const rows = [
    { tags: { service: MOBILE_SERVICE, eventType: 'MobileRequest', category: 'api', 'event.domain': 'nr.mobile' } },
    { tags: { service: MOBILE_SERVICE, eventType: '', category: 'api', 'event.domain': 'nr.mobile' } },
    { tags: { service: MOBILE_SERVICE, category: 'cdn', 'event.domain': 'nr.mobile' } },
  ]
  const facets = buildMobileFacets(rows)
  assert.deepEqual(Object.keys(facets), ['category', 'event.domain', 'eventType', 'service'])
  assert.deepEqual(facets.eventType, [{ value: 'MobileRequest', count: 1 }])
  assert.deepEqual(facets.category, [{ value: 'api', count: 2 }, { value: 'cdn', count: 1 }])
})
