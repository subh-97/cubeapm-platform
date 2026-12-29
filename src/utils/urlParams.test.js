// What a link says about time, and the small readers the newer address modules
// share. The value comes from whoever wrote the link, so most of this is what
// must not get through.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TIME_PRESETS } from '@/utils/timeRange'
import { parseMobileSearch } from '@/utils/mobileUrl'
import { monitorsTime } from '@/utils/monitorsUrl'
import { parseProfilesSearch } from '@/utils/profilesUrl'
import { parseRoute } from '@/utils/route'
import { oneOf, paramsOf, rangeOfTime, text, timeIn } from './urlParams'

const NOW = Date.UTC(2026, 11, 28, 12, 0, 0)
const FROM = '2026-12-28T09:00:00Z'
const TO = '2026-12-28T10:30:00.000Z'
const timeOf = time => timeIn(paramsOf(`?a=1&time=${time}`), NOW)

test('a preset is itself, and the range App is given', () => {
  for (const { value } of TIME_PRESETS) {
    assert.equal(timeOf(value), value)
    assert.deepEqual(rangeOfTime(value, NOW), { kind: 'preset', value })
  }
})

test('two moments joined by ~ are the range between them, in whatever zone they were written', () => {
  const range = { kind: 'absolute', from: Date.UTC(2026, 11, 28, 9), to: Date.UTC(2026, 11, 28, 10, 30) }
  assert.deepEqual(rangeOfTime(`${FROM}~${TO}`, NOW), range)
  // Escaped, as a browser copies it, and with an offset whose + nobody escaped.
  for (const link of [
    `${FROM}~${TO}`, encodeURIComponent(`${FROM}~${TO}`),
    '2026-12-28T14:30:00+05:30~2026-12-28T16:00:00+05:30',
    encodeURIComponent('2026-12-28T14:30:00+05:30~2026-12-28T05:30:00-05:00'),
  ]) assert.deepEqual(rangeOfTime(timeOf(link), NOW), range, link)
  // With no zone named it is the reader's own clock.
  assert.deepEqual(rangeOfTime('2026-12-27T09:00~2026-12-27T10:30:00', NOW), {
    kind: 'absolute', from: new Date(2026, 11, 27, 9).getTime(), to: new Date(2026, 11, 27, 10, 30).getTime(),
  })
})

test('an end still to come is now, and a range wholly to come is none', () => {
  assert.deepEqual(rangeOfTime(`${FROM}~2026-12-28T12:00:05Z`, NOW), { kind: 'absolute', from: Date.UTC(2026, 11, 28, 9), to: NOW })
  assert.equal(timeOf('2026-12-28T12:00:00Z~2026-12-28T13:00:00Z'), null)
})

test('anything else is no range at all', () => {
  for (const bad of [
    '', '9y', 'constructor', '~', `${FROM}~`, `~${TO}`, FROM, `${TO}~${FROM}`, `${FROM}~${FROM}`, `${FROM}~${TO}~${TO}`,
    '1791403390990-1791403990990', '1791403390990~1791403990990', '2026-12-28~2026-12-29', '2026-13-01T00:00:00Z~2026-13-02T00:00:00Z',
  ]) assert.equal(timeOf(bad), null, bad)
  assert.equal(timeIn(paramsOf(''), NOW), null)
  assert.equal(rangeOfTime(null, NOW), null)
})

// Written to be past at any hour this runs.
const PAST = '2025-03-04T09:00:00Z~2025-03-04T10:30:00Z'

test('Monitors, Profiles, Mobile, Kafka and Nginx all read both', () => {
  for (const time of ['24h', PAST]) {
    assert.equal(monitorsTime(`?time=${time}`), time)
    assert.equal(parseProfilesSearch(`?time=${time}`).time, time)
    assert.equal(parseMobileSearch(`?tab=errors&time=${time}`).state.time, time)
    for (const tab of ['kafka', 'nginx']) assert.equal(parseRoute('/infra', `?tab=${tab}&time=${time}`).infra.time, time)
  }
})

test('a value is one of a list or the fallback, and nothing an object answers to', () => {
  assert.equal(oneOf(['a', 'b'], 'b', 'a'), 'b')
  for (const v of ['toString', 'constructor', '__proto__', null, undefined, 'B']) {
    assert.equal(oneOf(['a', 'b'], v, 'a'), 'a')
    assert.equal(oneOf(['a', 'b'], v, ''), '')
  }
})

test('text is trimmed, and a search reads the same with its ? or without', () => {
  assert.equal(text('  x '), 'x')
  assert.equal(text(null), '')
  assert.equal(paramsOf('?q=a+b').get('q'), 'a b')
  assert.equal(paramsOf('q=a+b').get('q'), 'a b')
  assert.equal(paramsOf(undefined).get('q'), null)
})
