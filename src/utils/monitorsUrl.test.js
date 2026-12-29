// The Monitors pages' query strings: what a production link lands on, and that
// the address a page corrects itself to is one it then leaves alone.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TIME_PRESETS } from '@/utils/timeRange'
import {
  isMonitorsList, parseMonitorSearch, monitorSearch, parseMonitorsSearch, monitorsSearch, parseMonitorEditorSearch, monitorEditorSearch, monitorCloneUrl, monitorsTime,
} from './monitorsUrl.js'

test('a production link opens its monitor, and its other keys are read past', () => {
  assert.deepEqual(parseMonitorsSearch('?account=1&monitor_id=16&refresh=1791403390990&service=cubedemo-web&view=graph&time=24h'),
    { q: '', monitorId: '16' })
  assert.deepEqual(parseMonitorsSearch(''), { q: '', monitorId: '' })
  assert.deepEqual(parseMonitorsSearch('monitor_id=16'), parseMonitorsSearch('?monitor_id=16'), 'the leading ? is optional')
})

test('the list writes monitor_id then q, and nothing at its default', () => {
  assert.equal(monitorsSearch(), '')
  assert.equal(monitorsSearch({ q: '  ', monitorId: '' }), '')
  assert.equal(monitorsSearch({ q: 'docs', monitorId: '16' }), '?monitor_id=16&q=docs')
  assert.equal(monitorsSearch({ monitorId: 16 }), '?monitor_id=16', 'an id may be a number')
  assert.equal(monitorsSearch({ q: 'docs', time: '24h' }), '?q=docs', 'the range is never written')
})

test('a printed search parses to itself, awkward text included', () => {
  for (const q of ['docs', 'https://docs.cubedemo.example/a?b=1&c=2', 'a+b c%20d', "it's", '#5 "quoted"', 'toString']) {
    const url = monitorsSearch({ q, monitorId: 'm 1' })
    const back = parseMonitorsSearch(url)
    assert.deepEqual(back, { q, monitorId: 'm 1' }, url)
    assert.equal(monitorsSearch(back), url)
  }
})

test('a range is taken from a link only when it can be read', () => {
  for (const { value } of TIME_PRESETS) assert.equal(monitorsTime(`?time=${value}`), value)
  for (const q of ['', '?time=', '?time=constructor', '?time=9y', '?time=2025-12-28T11:00:00Z~2025-12-28T10:00:00Z']) {
    assert.equal(monitorsTime(q), null, q)
  }
})

test('the list is known by its address, under any search, from a monitor and the forms', () => {
  for (const at of ['/synthetic', '/synthetic?q=docs']) assert.equal(isMonitorsList(at), true, at)
  for (const at of ['/synthetic/20', '/synthetic/new?clone=20', '/alerts/426', '', null, undefined]) assert.equal(isMonitorsList(at), false, String(at))
})

test('a script\'s page names its run and its step, and neither for the latest run as it opens', () => {
  assert.equal(monitorSearch(), '')
  assert.equal(monitorSearch({ run: '1798565400', step: 7 }), '?run=1798565400&step=7')
  assert.equal(monitorSearch({ step: 3 }), '?step=3')
  assert.deepEqual(parseMonitorSearch('?run=1798565400&step=7&account=1'), { run: '1798565400', step: 7 })
  for (const search of ['', '?run=abc&step=x', '?run=-5&step=0', '?run=1.5&step=1.5']) {
    assert.deepEqual(parseMonitorSearch(search), { run: '', step: null }, search)
    assert.equal(monitorSearch(parseMonitorSearch(search)), '', search)
  }
})

test('the form names the monitor it copies', () => {
  assert.deepEqual(parseMonitorEditorSearch('?clone=16&account=1'), { cloneOf: '16' })
  assert.deepEqual(parseMonitorEditorSearch(''), { cloneOf: '' })
  assert.equal(monitorEditorSearch(), '')
  assert.equal(monitorCloneUrl(16), '/synthetic/new?clone=16')
  assert.equal(monitorEditorSearch(parseMonitorEditorSearch('?clone=a%20b')), '?clone=a+b')
})
