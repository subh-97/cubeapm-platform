// The Mobile page's words (docs/mobile/DESIGN.md 6 and 7).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REFERENCE_WINDOW as win } from '@/data/timeWindow'
import { mobileErrorGroupsForWindow, mobileFilterOptions } from '@/data/mobile'
import { mobileFatalEvents, mobileFatalSample } from '@/data/mobileSamples'
import { parseMobileSearch } from '@/utils/mobileUrl'
import {
  FILTER_SELECTS, JUDGED, answerText, backendSentence, codesText, countryWord, crashStackText, droppedText,
  errorGroupFilters, errorRow, eventWords, failedRequestText, filterOptionsOf, filterText, fmtGap, fmtPctWord,
  fmtSession, isMobileAppFrame, kindWord, phoneFilters, phonePatch, plural, ratingFor, reasonWord, reasonsText,
  recordJson, requestFilters, shortException, shortId, shortLocation, tracesFilters,
} from './mobileLabels'

test('a session is as long as it is said to be, with its seconds until an hour', () => {
  assert.equal(fmtSession(42), '42s')
  assert.equal(fmtSession(295), '4m 55s')
  assert.equal(fmtSession(294.6), '4m 55s')
  assert.equal(fmtSession(300), '5m')
  assert.equal(fmtSession(3900), '1h 5m')
  // Never "4m 60s": the seconds are rounded before they are split.
  assert.equal(fmtSession(299.7), '5m')
  assert.equal(fmtSession(null), '')
})

test('a gap between two events reads as short as it is', () => {
  assert.equal(fmtGap(366), '366 ms')
  assert.equal(fmtGap(6490), '6.49 s')
  assert.equal(fmtGap(125000), '2m 5s')
  // Five taps before a request that took a minute are five different gaps.
  assert.deepEqual([56730, 59996, 60000, 63600, 119400].map(fmtGap), ['56.73 s', '59.99 s', '1m', '1m 4s', '1m 59s'])
})

test('percentages and counts in a sentence', () => {
  assert.equal(fmtPctWord(23.766), '23.8%')
  assert.equal(fmtPctWord(null), '')
  assert.equal(plural(1, 'crash', 'crashes'), '1 crash')
  assert.equal(plural(1204, 'crash', 'crashes'), '1,204 crashes')
})

test('an answer is its code and its reason, and no answer is said in words', () => {
  assert.equal(answerText('503'), '503 Service Unavailable')
  assert.equal(answerText('0'), 'No answer')
  assert.equal(answerText(0), 'No answer')
  assert.equal(answerText('599'), '599')
})

test('the phones\' own network errors become three plain words, on both platforms', () => {
  assert.equal(reasonWord('NSURLErrorTimedOut'), 'timed out')
  assert.equal(reasonWord('java.net.SocketTimeoutException: timeout'), 'timed out')
  assert.equal(reasonWord('java.net.UnknownHostException'), 'offline')
  assert.equal(reasonWord('a new one'), 'a new one')
  assert.equal(reasonsText([
    { value: 'NSURLErrorTimedOut', count: 9 }, { value: 'NSURLErrorNetworkConnectionLost', count: 30 },
    { value: 'java.net.SocketTimeoutException', count: 6 },
  ]), 'Connection lost 30, timed out 15')
  assert.equal(reasonsText([]), '')
  // Every reason the app has is one of them, so none reaches the page raw.
  const said = mobileErrorGroupsForWindow(win).groups.flatMap(g => g.reasons.map(r => reasonWord(r.value)))
  assert.ok(said.length > 0)
  assert.deepEqual([...new Set(said)].filter(w => !['timed out', 'connection lost', 'offline'].includes(w)), [])
})

test('an address\'s answers, and what a call was for', () => {
  assert.equal(codesText([{ value: '503', count: 126 }, { value: '0', count: 9 }]), '503 126, no answer 9')
  assert.equal(codesText([{ value: '0', count: 1200 }]), 'No answer 1,200')
  assert.equal(kindWord('api'), 'App API')
  assert.equal(kindWord('constructor'), 'constructor')
  assert.equal(kindWord('new-kind'), 'new-kind')
})

test('a service\'s own rate is explained only where the phones fail more often', () => {
  const backend = { service: 'payment-service', errPct: 5.8 }
  assert.equal(backendSentence(backend, 23.8),
    'payment-service itself failed 5.8% of the calls it handled. Phones also count calls that never reached it.')
  assert.equal(backendSentence(backend, 5.8), 'payment-service itself failed 5.8% of the calls it handled.')
  assert.equal(backendSentence(backend, 2), 'payment-service itself failed 5.8% of the calls it handled.')
  assert.equal(backendSentence({ service: 'x', errPct: null }, 9), '')
  assert.equal(backendSentence(null, 9), '')
})

test('a judged figure has a chip from its first line on, and none below it or unmeasured', () => {
  assert.equal(ratingFor('crashRate', 0.5), null)
  assert.equal(ratingFor('crashRate', null), null)
  assert.equal(ratingFor('crashRate', 1).status, 'warning')
  assert.equal(ratingFor('crashRate', 4).status, 'critical')
  assert.equal(ratingFor('anrRate', 2.21).status, 'warning')
  assert.equal(ratingFor('httpErrPct', 23.8).status, 'critical')
  assert.equal(ratingFor('httpErrPct', 3.96).label, 'Warning')
  assert.equal(JUDGED.httpErrPct.lines, 'Warning from 3%, critical from 8%.')
})

test('the toast names what a link asked for and this page cannot', () => {
  assert.equal(droppedText({ fields: ['requestDomain'] }),
    'This link also filtered by requestDomain, which Mobile cannot filter by, so it was left out.')
  assert.equal(droppedText({ fields: ['requestDomain', 'category'] }),
    'This link also filtered by requestDomain and category, which Mobile cannot filter by, so they were left out.')
  assert.equal(droppedText({ unreadable: true, fields: [] }), 'This link\'s filters could not be read, so Mobile opened without them.')
  // The page has a Release filter, so what it cannot do is said, not that it has none.
  const link = (...filters) => droppedText(parseMobileSearch(`?filters=${encodeURIComponent(JSON.stringify(filters))}`).dropped)
  const release = (operator, ...values) => ({ field: 'service.version', operator, values })
  assert.equal(link(release('!=', '4.2.8')),
    'This link also asked for every release but 4.2.8. Mobile can filter by one release only, so that was left out.')
  assert.equal(link(release('in', '4.2.8', '4.2.1')),
    'This link also asked for releases 4.2.8 and 4.2.1. Mobile can filter by one release only, so that was left out.')
  assert.equal(link({ field: 'device_model', operator: '=~', values: ['Pixel.*'] }),
    'This link also filtered by device_model in a way Mobile cannot, so it was left out.')
  assert.equal(link({ field: 'requestDomain', operator: '=', values: ['x'] }, release('!in', '4.2.8', '4.2.1')),
    'This link also filtered by requestDomain, which Mobile cannot filter by, so it was left out.'
    + ' It also asked for every release but 4.2.8 and 4.2.1. Mobile can filter by one release only, so that was left out.')
})

test('a select offers what the phones carry, and says what a link brought', () => {
  const options = mobileFilterOptions()
  const by = field => FILTER_SELECTS.find(s => s.field === field)
  for (const select of FILTER_SELECTS) {
    const { words, valueOf } = filterOptionsOf(select, options)
    assert.ok(words.length > 1, select.field)
    // There and back: the word picked is the word then shown.
    for (const word of words) assert.equal(filterText(select, [{ field: select.field, operator: '=', values: [valueOf(word)] }], options), word)
  }
  assert.equal(countryWord('US'), 'United States')
  assert.equal(countryWord('ZZ'), 'ZZ')
  const device = by('device_model')
  assert.equal(filterText(device, [{ field: 'device_model', operator: '!=', values: ['Pixel 8'] }], options), 'Not Pixel 8')
  assert.equal(filterText(device, [{ field: 'device_model', operator: 'in', values: ['Pixel 8', 'Pixel 7a'] }], options), 'Pixel 8, Pixel 7a')
  assert.equal(filterText(device, [{ field: 'os_name', operator: '=', values: ['iOS'] }], options), '')
})

test('the same rows in Mobile Traces: an address, a failure, a phone, and the page\'s own filters once', () => {
  const eq = (field, value) => ({ field, op: 'eq', value })
  assert.deepEqual(requestFilters({ endpoint: 'POST api.stripe.com', path: '/v1/tokens' }),
    [eq('requestMethod', 'POST'), eq('requestDomain', 'api.stripe.com'), eq('requestPath', '/v1/tokens')])
  assert.equal(requestFilters({ endpoint: 'POST api.stripe.com' }).length, 2)
  const g = { method: 'POST', domain: 'api.cubedemo.com', path: '/v1/payments', code: '503', category: 'api' }
  assert.deepEqual(errorGroupFilters(g, 'status').at(-1), eq('statusCode', '503'))
  assert.deepEqual(errorGroupFilters(g, 'path').at(-1), eq('eventType', 'MobileRequestError'))
  assert.deepEqual(errorGroupFilters(g, 'kind'), [eq('category', 'api'), eq('statusCode', '503')])
  const phone = { device_model: 'Pixel 8', os_name: 'Android', os_version: '14', release: '4.2.8' }
  assert.deepEqual(phoneFilters('os', phone), [eq('os_name', 'Android'), eq('os_version', '14')])
  const state = { sv: '4.2.8', filters: [{ field: 'device_model', operator: '=', values: ['Pixel 8'] }] }
  const asked = tracesFilters(phoneFilters('device', phone), state)
  assert.equal(asked.filter(f => f.field === 'device_model').length, 1)
  assert.ok(asked.some(f => f.field === 'service.version' && f.value === '4.2.8'))
})

test('a breakdown row\'s phones as the page\'s own filter, in place of the one there', () => {
  const phone = { device_model: 'Pixel 8', os_name: 'Android', os_version: '14', release: '4.2.8' }
  assert.deepEqual(phonePatch('release', phone, { filters: [] }), { sv: '4.2.8' })
  const now = { filters: [{ field: 'device_model', operator: '=', values: ['Pixel 7a'] }, { field: 'countryCode', operator: '=', values: ['IN'] }] }
  assert.deepEqual(phonePatch('device', phone, now).filters, [
    { field: 'countryCode', operator: '=', values: ['IN'] }, { field: 'device_model', operator: '=', values: ['Pixel 8'] },
  ])
})

test('an error row says what failed and what came back, however it was grouped', () => {
  const [byStatus] = mobileErrorGroupsForWindow(win, undefined, 'status').groups
  const [byPath] = mobileErrorGroupsForWindow(win, undefined, 'path').groups
  const byKind = mobileErrorGroupsForWindow(win, undefined, 'kind').groups
  assert.equal(errorRow(byStatus, 'status').exception, answerText(byStatus.code))
  assert.equal(errorRow(byStatus, 'status').message, 'App API')
  assert.match(errorRow(byPath, 'path').exception, /^(\d{3}|No answer) \d/)
  assert.ok(byKind.every(g => errorRow(g, 'kind').endpoint === kindWord(g.category)))
})

test('a crash is read whole off its record: its stack, its events, nothing unset', () => {
  assert.equal(shortLocation('ImageCache.swift line 133 in Cubedemo.ImageCache.evict'), 'ImageCache.swift line 133')
  assert.equal(shortException('java.lang.NullPointerException'), 'NullPointerException')
  assert.equal(shortId('0e0d1111222233337d36'), '0e0d…7d36')
  assert.equal(shortId('short'), 'short')
  const day = mobileFatalEvents(win, 'crash')
  for (const e of day.slice(0, 12)) {
    const { row, trail } = mobileFatalSample(e.id)
    const text = crashStackText(row.tags)
    assert.match(text.split('\n')[0], /^\S+: .+/)
    assert.ok(text.split('\n').slice(1).some(l => isMobileAppFrame(l.trim().replace(/^at /, ''))), text)
    assert.doesNotMatch(`${text}${recordJson(row)}`, /UNSET|undefined/)
    for (const { ev } of trail) {
      const words = eventWords(ev)
      assert.ok(words.kind && words.text, ev.kind)
      assert.doesNotMatch(JSON.stringify(words), /undefined|UNSET/)
    }
    assert.equal(eventWords(trail.at(-1).ev).kind, 'Crash')
  }
  assert.equal(crashStackText({ stacktrace: 'not json' }), '')
  assert.equal(crashStackText(null), '')
})

test('the request a crash followed is said with how it ended', () => {
  const target = { method: 'GET', domain: 'cdn.cubedemo.com', path: '/a.webp' }
  assert.equal(failedRequestText({ target, code: '0', durMs: 554, network: { message: 'NSURLErrorNetworkConnectionLost' } }),
    'GET cdn.cubedemo.com/a.webp got no answer (connection lost) after 554 ms')
  assert.equal(failedRequestText({ target, code: '503', durMs: 1750 }),
    'GET cdn.cubedemo.com/a.webp came back 503 Service Unavailable after 1.75 s')
})
