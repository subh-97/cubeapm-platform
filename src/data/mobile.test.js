// The Mobile page's figures (docs/mobile/DESIGN.md 5). The suite runs on a live
// clock, so what is pinned is what 5.8 found true at every hour: a range,
// widened by a tenth of the figure, or a relation.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INCIDENT_START_MIN, REFERENCE_WINDOW, resolveWindow } from '@/data/timeWindow'
import { MOBILE_CRASHES, mobileVolumeForWindow } from '@/data/mobileTracesExplorer'
import { endpointFiguresForWindow, endpointsOf } from '@/data/endpoints'
import { previousWindow } from '@/data/errors'
import { mobileFirstSeen, mobileRates, quietPhones } from '@/data/mobileSamples'
import {
  MOBILE_APPS, MOBILE_BACKENDS, mobileAnrsForWindow, mobileAppsForWindow, mobileCrashesForWindow, mobileEndpointFor,
  mobileErrorGroupsForWindow, mobileErrorKindsForWindow, mobileExternalForWindow, mobileFatalForWindow,
  mobileFilterOptions, mobileGroupsForWindow, mobilePathsForWindow, mobileScope, mobileSummaryForWindow,
} from '@/data/mobile'

const windowOf = value => resolveWindow({ kind: 'preset', value })
const W = Object.fromEntries(['5m', '15m', '1h', '3h', '24h', '7d'].map(v => [v, windowOf(v)]))
const total = list => list.reduce((a, b) => a + b, 0)
const close = (a, b, said) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${said}: ${a} against ${b}`)
const between = (v, lo, hi, said) => assert.ok(v >= lo && v <= hi, `${said}: ${v} is not in ${lo} to ${hi}`)
// A range as 5.8 gives it, a tenth of the figure wider each way.
const pinned = (v, lo, hi, said) => between(v, lo * 0.9, hi * 1.1, said)
const only = (field, value, operator = '=') => mobileScope({ filters: [{ field, operator, values: [value] }] })
const values = series => series.map(p => p.value)

test('failed requests, crashes and ANRs are Mobile Traces\' own graph, in every bucket', () => {
  for (const value of ['5m', '1h', '24h', '7d']) {
    const { series } = mobileSummaryForWindow(W[value])
    mobileVolumeForWindow(W[value]).forEach((v, i) => {
      if (series.failed[i].value == null) return
      assert.equal(series.failed[i].value + series.crashes[i].value + series.anrs[i].value, v.warn + v.fail, `${value}, bucket ${i}`)
    })
  }
})

test('the last hour, as large and as broken as the design has it', () => {
  const s = mobileSummaryForWindow(W['1h'])
  pinned(s.launches, 3418, 3428, 'launches')
  pinned(s.crashes, 123, 126, 'crashes')
  pinned(s.crashRate, 3.59, 3.68, 'crash rate')
  between(s.crashFree, 95.9, 96.8, 'crash-free users')
  pinned(s.anrs, 31, 32, 'ANRs')
  pinned(s.anrRate, 2.14, 2.22, 'ANR rate')
  pinned(s.requests, 53100, 53300, 'requests')
  pinned(s.failed, 2100, 2112, 'failed requests')
  pinned(s.httpErrPct, 3.95, 3.97, 'HTTP error rate')
  pinned(s.responseMs, 329, 368, 'response time')
  pinned(s.noAnswer, 445, 504, 'no answer')
  pinned(s.sessionMs / 1000, 294, 296, 'session length')
  const call = (path) => {
    const at = mobileExternalForWindow(W['1h']).rows.flatMap(r => r.paths).find(p => p.path === path)
    return at
  }
  pinned(call('/v1/payments').errPct, 23.1, 24.6, '/v1/payments')
  pinned(call('/v1/orders').errPct, 10.8, 12.2, '/v1/orders')
})

test('a rate is its own two counts, and what is not measured is not 0', () => {
  for (const win of Object.values(W)) {
    const s = mobileSummaryForWindow(win)
    close(s.crashRate, 100 * s.crashes / s.launches, 'crash rate')
    close(s.httpErrPct, 100 * s.failed / s.requests, 'HTTP error rate')
    assert.equal(total(values(s.series.launches)), s.launches)
    assert.equal(total(values(s.series.requests)), s.requests)
    assert.ok(s.crashedDevices <= s.devices && s.devices <= s.launches)
  }
  const ios = mobileSummaryForWindow(W['1h'], only('os_name', 'iOS'))
  assert.equal(ios.anrRate, null)
  assert.equal(ios.anrUserRate, null)
  assert.equal(ios.hasAndroid, false)
  assert.ok(ios.series.anrRate.every(p => p.value == null))
  assert.deepEqual(mobileSummaryForWindow(W['1h'], mobileScope({ filters: [
    { field: 'os_name', operator: '=', values: ['iOS'] }, { field: 'device_model', operator: '=', values: ['Pixel 8'] },
  ] })), { empty: 'filters' })
})

test('half of all sessions are shorter than the figure that says so', () => {
  for (const [scope, inside] of [[undefined, () => true], [only('os_name', 'iOS'), p => p.os_name === 'iOS']]) {
    const lengths = quietPhones().filter(s => inside(s.phone)).map(s => s.lengthMs).sort((a, b) => a - b)
    assert.equal(mobileSummaryForWindow(W['1h'], scope).sessionMedianMs, lengths[Math.floor(lengths.length / 2)])
  }
})

// Scopes as narrow as the filter bar can make them, where one crash is a large
// part of what is there.
const NARROW = [
  { os_version: '13', countryCode: 'CA', connectionType: '5G' }, { os_version: '14', connectionType: 'WiFi' },
  { device_model: 'Pixel 8', countryCode: 'DE' }, { device_model: 'Redmi Note 12', countryCode: 'GB', connectionType: '3G' },
  { device_model: 'Apple iPad Air', countryCode: 'IN', connectionType: '4G' }, { countryCode: 'CA', connectionType: '3G' },
].map(want => mobileScope({ filters: Object.entries(want).map(([field, value]) => ({ field, operator: '=', values: [value] })) }))

test('every crash has the launch it ended, so no bucket reads more than 100%', () => {
  for (const [value, win] of Object.entries(W)) {
    for (const scope of [undefined, ...NARROW]) {
      const s = mobileSummaryForWindow(win, scope)
      if (s.empty) continue
      win.buckets.forEach((b, i) => {
        const at = key => s.series[key][i].value
        assert.ok((at('crashes') ?? 0) + (at('anrs') ?? 0) <= (at('launches') ?? 0), `${value}, bucket ${i}: ${at('crashes')} crashes, ${at('launches')} launches`)
        assert.ok(at('crashes') === 0 || at('crashRate') != null || b.future, `${value}, bucket ${i}: a crash off the line`)
        for (const key of ['crashRate', 'anrRate', 'crashFree', 'anrUserRate']) assert.ok(at(key) == null || (at(key) >= 0 && at(key) <= 100), `${value} ${key} ${at(key)}`)
      })
    }
  }
})

test('a phone with requests and no launch is still a row, so a short range adds up too', () => {
  let without = 0
  for (const win of [W['5m'], W['15m']]) {
    for (const scope of NARROW) {
      const s = mobileSummaryForWindow(win, scope)
      if (s.empty) continue
      for (const dim of ['device', 'os', 'release']) {
        const { rows } = mobileGroupsForWindow(win, scope, dim)
        for (const key of ['launches', 'crashes', 'anrs', 'requests', 'failed']) assert.equal(total(rows.map(r => r[key])), s[key], `${dim} ${key}`)
        for (const r of rows.filter(r => !r.launches)) { without++; assert.equal(r.crashRate, null) }
      }
    }
  }
  assert.ok(without > 0, 'no such row to prove it on')
})

test('an address the app never calls has no figures, not everyone\'s', () => {
  for (const at of [{ endpoint: 'GET nope.com', path: '/x' }, { endpoint: 'GET api.cubedemo.com', path: '/v1/nope' }, { endpoint: 'GET nope.com' }]) {
    // Asked after the app itself, whose answer must not be found in its place.
    assert.ok(mobileSummaryForWindow(W['1h']).requests > 0)
    assert.deepEqual(mobileSummaryForWindow(W['1h'], undefined, at), { empty: 'call' })
  }
})

test('one endpoint\'s paths, as lines, are the rows under it', () => {
  for (const win of [W['5m'], W['1h'], W['24h']]) {
    for (const { endpoint, paths } of mobileExternalForWindow(win).rows) {
      const { rows, series } = mobilePathsForWindow(win, mobileScope(), endpoint)
      assert.deepEqual(rows.map(({ nth: _, ...r }) => r), paths)
      assert.equal(new Set(rows.map(r => r.nth)).size, rows.length)
      rows.forEach((r, i) => {
        assert.equal(series.requests[i].endpoint, r.path)
        assert.equal(total(values(series.requests[i].series)), r.requests)
        assert.equal(total(values(series.errors[i].series)), r.errors)
      })
    }
  }
  // A path keeps its colour in every range.
  const nthOf = win => new Map(mobilePathsForWindow(win, mobileScope(), 'POST api.cubedemo.com').rows.map(r => [r.path, r.nth]))
  for (const [path, nth] of nthOf(W['1h'])) assert.equal(nthOf(W['24h']).get(path), nth)
  assert.deepEqual(mobilePathsForWindow(W['1h'], mobileScope(), 'GET nope.com').rows, [])
})

test('every table adds up to its card', () => {
  for (const [value, win] of Object.entries(W)) {
    const s = mobileSummaryForWindow(win)
    const { rows } = mobileExternalForWindow(win)
    assert.equal(total(rows.map(r => r.requests)), s.requests, value)
    assert.equal(total(rows.map(r => r.errors)), s.failed, value)
    for (const r of rows) {
      assert.equal(total(r.paths.map(p => p.requests)), r.requests, `${value} ${r.endpoint}`)
      assert.equal(total(r.paths.map(p => p.errors)), r.errors, `${value} ${r.endpoint}`)
    }
    for (const by of ['status', 'path', 'kind']) {
      const errors = mobileErrorGroupsForWindow(win, undefined, by)
      assert.equal(errors.total, s.failed, `${value} by ${by}`)
      assert.equal(total(errors.groups.map(g => g.count)), s.failed, `${value} by ${by}`)
      assert.ok(errors.groups.every(g => total(g.codes.map(c => c.count)) === g.count && total(values(g.series)) === g.count))
    }
    assert.equal(total(mobileErrorKindsForWindow(win).map(k => k.errors)), s.failed, value)
    for (const dim of ['device', 'os', 'release']) {
      const groups = mobileGroupsForWindow(win, undefined, dim).rows
      for (const key of ['launches', 'crashes', 'requests', 'failed']) assert.equal(total(groups.map(g => g[key])), s[key], `${value} ${dim} ${key}`)
    }
    const release = mobileGroupsForWindow(win, undefined, 'release').rows
    close(total(release.map(r => r.adoption)), 100, `${value} adoption`)
    assert.equal(release.filter(r => r.isNewest).length, 1)
    assert.equal(mobileCrashesForWindow(win).total, s.crashes)
    assert.equal(mobileAnrsForWindow(win).total, s.anrs)
  }
})

test('a picked row\'s cards are its table row', () => {
  const win = W['1h']
  for (const dim of ['device', 'os', 'release']) {
    for (const r of mobileGroupsForWindow(win, undefined, dim).rows) {
      const at = mobileSummaryForWindow(win, undefined, { dim, value: r.value })
      for (const key of ['launches', 'crashRate', 'httpErrPct', 'responseMs', 'crashFree']) assert.equal(at[key], r[key], `${r.value} ${key}`)
    }
  }
  for (const r of mobileExternalForWindow(win).rows) {
    assert.equal(mobileSummaryForWindow(win, undefined, { endpoint: r.endpoint }).failed, r.errors)
    for (const p of r.paths) assert.equal(mobileSummaryForWindow(win, undefined, { endpoint: r.endpoint, path: p.path }).httpErrPct, p.errPct)
  }
})

test('a filter and its opposite are everything', () => {
  for (const [field, value] of [['os_name', 'iOS'], ['device_model', 'Pixel 8'], ['countryCode', 'IN'], ['connectionType', 'WiFi']]) {
    const [a, b, all] = [only(field, value), only(field, value, '!='), undefined].map(scope => mobileSummaryForWindow(W['3h'], scope))
    for (const key of ['launches', 'requests', 'failed', 'crashes', 'anrs', 'installs']) assert.equal(a[key] + b[key], all[key], `${field} ${key}`)
  }
  const s = mobileSummaryForWindow(W['3h'], mobileScope({ sv: '4.2.8' }))
  assert.equal(s.crashes, mobileGroupsForWindow(W['3h'], undefined, 'release').rows.find(r => r.value === '4.2.8').crashes)
  assert.ok(mobileFilterOptions().release[0] === '4.2.8')
})

test('a session that crashed is one of the bucket\'s sessions, not one more', () => {
  const { okPerSession } = mobileRates()
  let more = 0
  for (const value of ['1h', '24h', '7d']) {
    const { series } = mobileSummaryForWindow(W[value])
    mobileVolumeForWindow(W[value]).forEach((v, i) => {
      const launches = series.launches[i].value
      if (launches == null) return
      const ended = series.crashes[i].value + series.anrs[i].value
      assert.equal(launches, Math.max(Math.round(v.ok / okPerSession), ended), `${value}, bucket ${i}`)
      if (launches > ended && ended > 0) more++
    })
  }
  assert.ok(more > 20, 'no bucket could have told')
})

test('crash-free users is worked out from the device counts beside it', () => {
  const few = mobileScope({ filters: [['os_version', '13'], ['countryCode', 'CA'], ['connectionType', '5G']].map(([field, value]) => ({ field, operator: '=', values: [value] })) })
  for (const [value, win] of Object.entries(W)) {
    const rows = ['device', 'os', 'release'].flatMap(dim => mobileGroupsForWindow(win, undefined, dim).rows)
    for (const s of [mobileSummaryForWindow(win), mobileSummaryForWindow(win, few), ...rows]) {
      if (s.devices) close(s.crashFree, 100 * (1 - s.crashedDevices / s.devices), `${value}, ${s.crashedDevices} of ${s.devices}`)
      else assert.ok(s.crashFree == null, `${value}: a rate of no devices`)
    }
  }
})

test('crash-free users falls with the range, and its line ends on the figure', () => {
  const [hour, day, week] = ['1h', '24h', '7d'].map(v => mobileSummaryForWindow(W[v]))
  assert.ok(week.crashFree < day.crashFree && day.crashFree < hour.crashFree)
  for (const s of [hour, day, week]) {
    const line = values(s.series.crashFree).filter(v => v != null)
    close(line.at(-1), s.crashFree, 'the end of the line')
  }
})

test('the outage is the last minutes, so it thins out as the range grows', () => {
  const at = (value, path) => mobileExternalForWindow(W[value]).rows.flatMap(r => r.paths).find(p => p.path === path)
  const pay = v => at(v, '/v1/payments').errPct
  assert.ok(pay('15m') > pay('1h') && pay('1h') > pay('24h'), `${pay('15m')} ${pay('1h')} ${pay('24h')}`)
  // Before it began the same call was fine.
  const s = mobileSummaryForWindow(W['1h'], undefined, { endpoint: 'POST api.cubedemo.com', path: '/v1/payments' })
  const before = s.series.httpErrPct.filter(p => p.value != null).slice(0, 60 - INCIDENT_START_MIN - 2)
  assert.ok(total(values(before)) / before.length < 8)
  assert.ok(s.prev.httpErrPct < s.httpErrPct / 4)
})

test('who else the app calls is untouched by it', () => {
  // The hour against the one before, which is what each card shows. Not against
  // a day: healthy traffic breathes with the hours and quiet failures do not, so
  // a day's rate is lower the later in the evening it is read (5.8).
  const before = previousWindow(W['1h'])
  const change = (pick) => {
    const rate = (win) => {
      const paths = mobileExternalForWindow(win).rows.flatMap(r => r.paths).filter(pick)
      return total(paths.map(p => p.errors)) / total(paths.map(p => p.requests))
    }
    return rate(W['1h']) / rate(before)
  }
  between(change(p => !p.endpoint.endsWith('cubedemo.com')), 0.7, 1.7, 'third parties')
  assert.ok(change(p => p.path === '/v1/payments') > 4)
  // The two slow ones. Razorpay can stand among them: it has some 140 calls an
  // hour, and one that waits 40 seconds for nothing moves its mean by 300 ms.
  const slow = [...mobileExternalForWindow(W['1h']).rows].sort((a, b) => b.responseMs - a.responseMs)
    .map(r => r.endpoint).filter(e => e !== 'POST api.razorpay.com').slice(0, 2)
  assert.deepEqual(slow.sort(), ['POST api.stripe.com', 'POST www.recaptcha.net'])
})

test('the first rows of each list are the ones the page is about', () => {
  const win = W['1h']
  // The app's own API leads. Which half has more failures is a few of them
  // either way; the one that takes payments fails far more often.
  const [first, second] = mobileExternalForWindow(win).rows
  assert.deepEqual([first, second].map(r => r.endpoint).sort(), ['GET api.cubedemo.com', 'POST api.cubedemo.com'])
  const rate = method => [first, second].find(r => r.endpoint.startsWith(method)).errPct
  assert.ok(rate('POST') > 1.5 * rate('GET'), `${rate('POST')} against ${rate('GET')}`)
  const [a, b] = mobileErrorGroupsForWindow(win).groups
  assert.deepEqual([a, b].map(g => `${g.path} ${g.code}`).sort(), ['/v1/payments 502', '/v1/payments 503'])
  assert.equal(mobileCrashesForWindow(win).rows[0].location, 'ImageCache.swift line 133 in Cubedemo.ImageCache.evict')
  assert.deepEqual(mobileGroupsForWindow(win).rows.slice(0, 2).map(r => r.value).sort(), ['Apple iPad Air', 'Apple iPhone 16'])
  const [worst] = mobileGroupsForWindow(win, undefined, 'release').rows
  assert.equal(worst.value, '4.2.8')
  pinned(worst.crashRate, 4.67, 4.79, '4.2.8')
})

test('a crash is one event: the same one in every range that holds it, never before it was first seen', () => {
  const inside = (value) => {
    const found = new Map()
    for (const { location } of mobileCrashesForWindow(W[value]).rows) {
      for (const e of mobileFatalForWindow(W[value], mobileScope(), 'crash', location).events) found.set(e.id, e.tMs)
    }
    return found
  }
  const [hour, three] = [inside('1h'), inside('3h')]
  for (const [id, t] of hour) assert.equal(three.get(id), t, id)
  for (const { location, firstSeen, lastSeen } of mobileCrashesForWindow(W['7d']).rows) {
    assert.equal(firstSeen, mobileFirstSeen(location))
    assert.ok(firstSeen < lastSeen)
    const { events } = mobileFatalForWindow(W['7d'], mobileScope(), 'crash', location)
    assert.ok(events.every(e => e.tMs >= firstSeen), location)
  }
  const own = MOBILE_CRASHES.find(c => c.location.startsWith('ImageCache')).location
  assert.deepEqual(mobileCrashesForWindow(W['24h']).rows.find(r => r.location === own).releases, ['4.2.8'])
})

test('a crash\'s page adds up: its breakdowns to its count, its line inside everyone\'s', () => {
  const win = W['1h']
  for (const { location, count } of mobileCrashesForWindow(win).rows) {
    const f = mobileFatalForWindow(win, mobileScope(), 'crash', location)
    assert.equal(f.count, count)
    assert.equal(f.events.length, count)
    for (const rows of Object.values(f.breakdown)) {
      assert.equal(total(rows.map(r => r.count)), count)
      close(total(rows.map(r => r.share)), 100, location)
    }
    assert.equal(total(values(f.series.here)), count)
    values(f.series.here).forEach((v, i) => assert.ok(v <= f.series.all[i].value))
  }
  assert.equal(mobileFatalForWindow(win, mobileScope(), 'crash', 'Nope.swift line 1').known, false)
  const hidden = mobileFatalForWindow(win, mobileScope({ sv: '4.2.1' }), 'crash', 'ImageCache.swift line 133 in Cubedemo.ImageCache.evict')
  assert.deepEqual([hidden.known, hidden.count, hidden.inRange > 0], [true, 0, true])
})

test('a range that has only just begun holds what has happened, not its whole first bucket', () => {
  // Today a few minutes past midnight, whatever the hour the suite runs at: the
  // buckets are a day's, and only a part of the first one is over.
  const perMin = win => mobileSummaryForWindow(win).requests / win.pastMinutes
  const now = REFERENCE_WINDOW.nowSec * 1000
  for (const minutes of [1 / 3, 7]) {
    const begun = resolveWindow({ kind: 'absolute', from: now - minutes * 60_000, to: now + 86_400_000 })
    const last = begun.pastBuckets.at(-1)
    // Run as a bucket closes, it is whole and there is no part of one to ask about.
    if (last.t + begun.step === begun.nowSec) continue
    assert.ok(last.durMin < begun.step / 60, 'no bucket is part over')
    between(perMin(begun) / perMin(W['5m']), 0.7, 1.35, `${minutes} minutes of a day`)
  }
})

test('the newest release crashes more than the one before it, with a crash only it has', () => {
  const [newest, last] = mobileFilterOptions().release
  assert.equal(newest, '4.2.8')
  for (const value of ['1h', '24h']) {
    const { rows } = mobileGroupsForWindow(W[value], undefined, 'release')
    const rate = release => rows.find(r => r.value === release).crashRate
    assert.ok(rate(newest) > 1.3 * rate(last), `${value}: ${rate(newest)} against ${rate(last)}`)
    const own = mobileCrashesForWindow(W[value]).rows.find(r => r.isNew && r.releases.length === 1 && r.releases[0] === newest)
    assert.match(own.location, /^ImageCache/)
  }
})

test('an address\'s service is a real endpoint of a real service, with that page\'s own figure', () => {
  assert.equal(MOBILE_BACKENDS.size, 4)
  for (const { service, endpoint } of MOBILE_BACKENDS.values()) {
    assert.ok(endpointsOf(service).some(e => (e.endpoint ?? e.name ?? e) === endpoint), `${service} ${endpoint}`)
  }
  for (const value of ['1h', '24h', '7d']) {
    for (const scope of [undefined, only('os_name', 'iOS')]) {
      const paths = mobileExternalForWindow(W[value], scope).rows.flatMap(r => r.paths).filter(p => p.backend)
      assert.equal(paths.length, 4)
      for (const { backend, errPct } of paths) {
        assert.equal(backend.errPct, endpointFiguresForWindow(backend.service, backend.endpoint, W[value]).errPct)
        // Only the outage puts the phones above for certain: a quiet service and
        // a quiet call are a few failures apart.
        if (backend.service === 'payment-service') assert.ok(errPct > backend.errPct, `${value}: phones ${errPct}, itself ${backend.errPct}`)
      }
    }
  }
})

test('a path finds the endpoint that answers it, and the app list reads like its page', () => {
  assert.equal(mobileEndpointFor('/v1/tokens'), 'POST api.stripe.com')
  assert.equal(mobileEndpointFor('/nope'), '')
  assert.deepEqual(mobileAppsForWindow(W['1h']).map(a => [a.id, a.status]), [[MOBILE_APPS[0].id, 'warning']])
})

test('a range that has not begun has no figures, and the same question has one answer', () => {
  const ahead = resolveWindow({ kind: 'absolute', from: Date.now() + 86_400_000, to: Date.now() + 90_000_000 })
  assert.equal(mobileSummaryForWindow(ahead), null)
  assert.deepEqual(mobileExternalForWindow(ahead).rows, [])
  assert.deepEqual(mobileErrorGroupsForWindow(ahead).groups, [])
  assert.deepEqual(mobileCrashesForWindow(ahead).rows, [])
  assert.deepEqual(mobileGroupsForWindow(ahead).rows, [])
  const again = resolveWindow({ kind: 'preset', value: '1h' })
  assert.deepEqual(mobileSummaryForWindow(again), mobileSummaryForWindow(REFERENCE_WINDOW))
})
