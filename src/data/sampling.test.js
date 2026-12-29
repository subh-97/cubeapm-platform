// Smart sampling (docs/decisions/smart-sampling.md). Risks: a page about
// honesty whose parts do not add up, a kind of error with no trace left, a
// setting that says one thing and does another, a total no other page agrees
// with, and a "Kept" that opens somebody else's trace, or none.
//
// Nothing here holds only at one hour of the day.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWindow, shiftWindow } from './timeWindow'
import { endpointsOf } from './endpoints'
import { errorSamplesFor, errorSeriesForWindow, groupErrorSeries } from './errors'
import { services } from './services'
import { countsBetween } from './slo'
import { spanTotalsForWindow } from './tracesExplorer'
import { resolveTrace } from './traceResolvers'
import {
  BASELINE_ONE_IN, REASONS, SAMPLING_DEFAULTS, UNSAMPLED, decisionsForWindow, errorsKeptOf, latestDecisions,
  samplingBefore, samplingForWindow, usualLatency,
} from './sampling'

const preset = value => resolveWindow({ kind: 'preset', value })
const RANGES = ['5m', '1h', '3h', '24h', '7d', 'today']
const OFF = { disabled: true, errorCount: 0 }
const fixed = errorCount => ({ disabled: false, errorCount })
const SETTINGS = [SAMPLING_DEFAULTS, fixed(1), fixed(25), OFF]
const ENDPOINTS = services.flatMap(s => endpointsOf(s.id))
const total = seq => seq.reduce((a, v) => a + (v ?? 0), 0)

test('the reasons add up to what was kept, and never more is kept than was seen', () => {
  for (const range of RANGES) {
    const win = preset(range)
    for (const settings of SETTINGS) {
      const all = samplingForWindow(win, { settings })
      const keys = settings.disabled ? [UNSAMPLED] : REASONS
      const at = `${range} ${JSON.stringify(settings)}`
      for (const [r, buckets] of [[all, all.series], ...all.endpoints.map(e => [e, e.buckets])]) {
        assert.deepEqual(Object.keys(r.reasons), [...keys], at)
        assert.equal(total(Object.values(r.reasons)), r.kept, at)
        assert.equal(r.kept + r.dropped, r.seen, at)
        assert.equal(total(buckets.map(b => b?.seen)), r.seen, at)
        assert.equal(total(buckets.map(b => b?.kept)), r.kept, at)
        buckets.forEach((b, i) => {
          if (win.buckets[i].future) { assert.ok(b == null || (b.seen === null && b.kept === null), `${at}: nothing yet at ${i}`); return }
          const parts = keys.map(k => b[k])
          for (const n of [...parts, b.seen, b.dropped]) assert.ok(Number.isInteger(n) && n >= 0, `${at} bucket ${i}: ${n}`)
          assert.equal(total(parts), b.kept, `${at} bucket ${i}`)
          assert.equal(b.kept + b.dropped, b.seen, `${at} bucket ${i}`)
        })
      }
      for (const key of ['seen', 'kept', 'errors', 'errorsKept', 'kinds', 'slow']) {
        assert.equal(total(all.endpoints.map(e => e[key])), all[key], `${at}: ${key}`)
      }
    }
  }
})

test('one service is its own rows of the whole', () => {
  const win = preset('1h')
  const all = samplingForWindow(win)
  assert.equal(all.endpoints.length, ENDPOINTS.length)
  const each = services.map(s => samplingForWindow(win, { service: s.id }))
  for (const key of ['seen', 'kept', 'errorsKept']) assert.equal(total(each.map(r => r[key])), all[key], key)
  each.forEach((r, i) => assert.deepEqual(r.endpoints, all.endpoints.filter(e => e.service === services[i].id)))
  assert.equal(samplingForWindow(win, { service: 'nobody' }).seen, 0)
  assert.equal(samplingForWindow(win, { service: 'nobody' }).share, null, 'no share of nothing')
})

test('what was seen is what the SLO and Errors pages count', () => {
  for (const range of ['1h', '24h', '7d']) {
    const win = preset(range)
    const all = samplingForWindow(win)
    for (const e of all.endpoints) {
      const entry = ENDPOINTS.find(x => x.service === e.service && x.endpoint === e.endpoint)
      const { requests } = countsBetween(entry, usualLatency(entry).slowMs, win.start, Math.min(win.end, win.nowSec))
      // A quiet endpoint's bucket can hold more of the Errors page's failures
      // than requests by a fraction, which is all the two may part by.
      assert.ok(Math.abs(e.seen - requests) <= 4 + requests * 0.001, `${range} ${e.key}: ${e.seen} against ${requests}`)
    }
    const kinds = groupErrorSeries(errorSeriesForWindow(win, 'server'), win)
      .filter(k => ENDPOINTS.some(x => x.service === k.service && x.endpoint === k.endpoint))
    assert.equal(all.errors, total(kinds.map(k => k.count)), `${range}: the Errors page's Server total`)
    assert.equal(all.kinds, kinds.filter(k => k.count > 0).length, `${range}: and its rows`)
  }
})

test('Traces lists what was kept: about ten spans for each trace', () => {
  for (const range of ['1h', '24h', '7d']) {
    const win = preset(range)
    const spans = spanTotalsForWindow(win)
    const each = (spans.unset + spans.error) / samplingForWindow(win).kept
    assert.ok(each > 5 && each < 18, `${range}: ${each.toFixed(1)} spans a trace`)
  }
})

test('errors: all while there are few, fewer as they repeat, never none', () => {
  assert.equal(errorsKeptOf(0), 0)
  for (let n = 1; n <= 10; n++) assert.equal(errorsKeptOf(n), n)
  let before = 10
  let share = 1
  for (const n of [20, 40, 100, 1000, 50_000]) {
    const kept = errorsKeptOf(n)
    assert.ok(kept >= before, 'more errors never keep fewer')
    assert.ok(kept / n < share, 'and always a smaller share')
    ;[before, share] = [kept, kept / n]
  }
  // One at a time, or "the nth is kept" would mean nothing.
  for (let n = 1; n < 3000; n++) assert.ok([0, 1].includes(errorsKeptOf(n) - errorsKeptOf(n - 1)), String(n))
  assert.equal(errorsKeptOf(40, 25), 25)
  assert.equal(errorsKeptOf(7, 25), 7)
})

test('every kind of error keeps a trace, in every window it happens in', () => {
  for (const settings of [SAMPLING_DEFAULTS, fixed(1)]) {
    for (const range of RANGES) {
      const s = samplingForWindow(preset(range), { settings })
      assert.equal(s.kindsKept, s.kinds, `${range}, ${settings.errorCount}`)
      assert.ok(s.errorsKept <= s.errors)
      for (const e of s.endpoints) assert.equal(e.kindsKept, e.kinds, e.key)
    }
    // The last hour, one sampling window at a time.
    const last = preset('5m')
    for (let i = 0; i < 12; i++) {
      const s = samplingForWindow(shiftWindow(last, i * 300), { settings })
      assert.equal(s.kindsKept, s.kinds, `${i * 5} minutes ago`)
    }
  }
})

test('a wider range keeps the incident\'s errors as the hour that holds all of it does', () => {
  const hour = samplingForWindow(preset('1h'))
  for (const range of ['2h', '3h', '6h', '12h', '24h', '7d', '30d']) {
    const wide = samplingForWindow(preset(range))
    for (const e of hour.endpoints) {
      const w = wide.endpoints.find(x => x.key === e.key)
      const at = `${range} ${e.key}: ${w.errorsKept} of ${w.errors} against ${e.errorsKept} of ${e.errors}`
      assert.ok(w.errorsKept >= e.errorsKept, at)
      // Rounded to a bucket, a count can part from the hour's by one or two.
      assert.ok(Math.abs((w.errors - w.errorsKept) - (e.errors - e.errorsKept)) <= 2, at)
    }
  }
})

test('a few percent on a quiet hour, more in the incident, and most of it from where the incident is', () => {
  const win = preset('1h')
  const now = samplingForWindow(win)
  const before = samplingBefore(win)
  assert.ok(before.share >= 3 && before.share <= 6, `quiet: ${before.share}`)
  assert.ok(now.share > before.share + 0.5, `${now.share} against ${before.share}`)
  const pay = samplingForWindow(win, { service: 'payment-service' })
  assert.ok(pay.share > 15, `payment-service: ${pay.share}`)
  assert.ok(samplingBefore(win, { service: 'payment-service' }).share < 8)
  assert.equal(now.endpoints[0].service, 'payment-service', 'worst first')
  assert.ok(now.errorsKept < now.errors, 'the pool\'s errors repeat')
  assert.equal(before.errorsKept, before.errors, 'and a quiet hour\'s do not')
  assert.equal(now.slowKept, now.slow)
})

test('the settings do what their words say, and change nothing that is counted', () => {
  for (const range of RANGES) {
    const win = preset(range)
    const [dynamic, one, some, off] = SETTINGS.map(settings => samplingForWindow(win, { settings }))
    for (const s of [one, some, off]) {
      for (const key of ['seen', 'errors', 'kinds', 'slow']) assert.equal(s[key], dynamic[key], `${range}: ${key}`)
    }
    assert.equal(off.kept, off.seen, 'off saves every trace')
    assert.equal(off.dropped, 0)
    assert.equal(off.share, 100)
    assert.equal(off.errorsKept, off.errors)
    assert.ok(one.errorsKept <= some.errorsKept, 'a larger number keeps no fewer')
    for (const reason of ['slow', 'rare', 'baseline']) assert.equal(one.reasons[reason], dynamic.reasons[reason], 'only errors are counted by it')
    assert.equal(samplingForWindow(win, { settings: fixed(10_000) }).errorsKept, dynamic.errors, 'and one no window reaches keeps them all')
  }
  // One of each kind in five minutes is one of each kind.
  const five = samplingForWindow(preset('5m'), { settings: fixed(1) })
  assert.ok(five.errorsKept >= five.kinds && five.errorsKept <= 2 * five.kinds, `${five.errorsKept} for ${five.kinds} kinds`)
})

test('a kept decision opens its own trace, and a dropped one opens nothing', () => {
  for (const range of ['5m', '1h', '24h', '7d']) {
    for (const settings of [SAMPLING_DEFAULTS, fixed(1), OFF]) {
      const win = preset(range)
      const decisions = decisionsForWindow(win, { settings })
      const at = `${range} ${JSON.stringify(settings)}`
      assert.ok(decisions.length > 20, at)
      assert.equal(new Set(decisions.map(d => d.id)).size, decisions.length, at)
      const end = Math.min(win.end, win.nowSec) * 1000
      for (const d of decisions) {
        const what = `${at}: ${d.id}`
        assert.ok(d.timeMs <= end && d.timeMs >= end - 300_000, what)
        assert.equal(d.kept, !['ordinary', 'repeat'].includes(d.reason), what)
        if (!d.kept) { assert.equal(d.traceId, null, what); continue }
        const trace = resolveTrace(d.traceId)
        assert.equal(trace.traceId, d.traceId, `${what}: not a borrowed one`)
        const span = trace.spans.find(s => s.service === d.service && s.name === d.endpoint && s.kind === 'server')
        assert.ok(span, `${what}: the request is in its trace`)
        assert.ok(Math.abs(span.duration - d.durationMs) < 0.01, `${what}: ${span.duration} against ${d.durationMs}`)
        assert.equal(span.httpStatus, d.status, what)
        assert.equal(span.status === 'error', d.exception != null, what)
      }
      if (settings.disabled) assert.ok(decisions.every(d => d.kept), 'off drops nothing')
      assert.deepEqual(decisions, [...decisions].sort((a, b) => b.timeMs - a.timeMs || a.id.localeCompare(b.id)), at)
    }
  }
})

test('no error the Errors drawer opens is named as dropped', () => {
  for (const range of ['5m', '15m', '1h', 'today']) {
    const win = preset(range)
    const dropped = decisionsForWindow(win).filter(d => d.reason === 'repeat')
    if (range !== 'today') assert.ok(dropped.length > 0, range)
    for (const kind of groupErrorSeries(errorSeriesForWindow(win, 'server'), win)) {
      const offered = errorSamplesFor(kind, win).map(s => `${s.timeMs} ${s.durationMs}`)
      for (const d of dropped.filter(x => x.service === kind.service && x.endpoint === kind.endpoint && x.exception === kind.exceptionShort)) {
        assert.ok(!offered.includes(`${d.timeMs} ${d.durationMs}`), `${range}: ${d.id}`)
      }
    }
  }
})

test('each decision has the reason it says it has', () => {
  for (const settings of [SAMPLING_DEFAULTS, fixed(3)]) {
    const decisions = decisionsForWindow(preset('1h'), { settings })
    for (const reason of [...REASONS, 'ordinary', 'repeat']) assert.ok(decisions.some(d => d.reason === reason), reason)
    for (const d of decisions) {
      const { slowMs } = usualLatency(ENDPOINTS.find(e => e.service === d.service && e.endpoint === d.endpoint))
      if (d.reason === 'slow') assert.ok(d.durationMs >= slowMs, d.id)
      if (['rare', 'baseline', 'ordinary'].includes(d.reason)) assert.ok(d.durationMs < slowMs, d.id)
      if (d.reason === 'error') assert.equal(errorsKeptOf(d.nth, settings.errorCount), errorsKeptOf(d.nth - 1, settings.errorCount) + 1, d.id)
      if (d.reason === 'repeat') assert.equal(errorsKeptOf(d.nth, settings.errorCount), errorsKeptOf(d.nth - 1, settings.errorCount), d.id)
      if (d.reason === 'baseline') assert.equal(d.nth % BASELINE_ONE_IN, 0, d.id)
      if (d.nth != null) assert.ok(d.keptSoFar <= d.nth && d.keptSoFar >= 0, d.id)
    }
  }
})

test('the short list has something of each reason, newest first, and one service has only its own', () => {
  for (const settings of SETTINGS) {
    const all = decisionsForWindow(preset('1h'), { settings })
    const few = latestDecisions(all)
    assert.ok(few.length <= 8 && few.length >= 6, String(few.length))
    assert.deepEqual(few, all.filter(d => few.includes(d)), 'in the order it was given')
    assert.deepEqual(new Set(few.map(d => d.reason)), new Set(all.map(d => d.reason)))
  }
  for (const { id } of services) {
    const own = decisionsForWindow(preset('1h'), { service: id })
    assert.ok(own.length > 0 && own.every(d => d.service === id), id)
  }
})
