// Profiles and traces: which request a capture carries, a profile cut down to
// one, and the profiles that were being recorded while a trace ran.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE_TIME, REFERENCE_WINDOW, resolveWindow } from './timeWindow'
import { spanRows } from './tracesExplorer'
import { resolveTrace } from './traceResolvers'
import { endpointModel, requestHost, requestSample } from './requestLatency'
import {
  capturesOfService, fillTraceIds, knownTraceId, lookUpTraces, narrowsToTrace, profileById, profileRowsForWindow, profileTotal,
  profileTree, profilesForTrace, sampleCountOf, traceIdOf, traceInProfile,
} from './profiles'

const NOW = Math.floor(BASE_TIME.getTime() / 1000)
const PAYMENT = 'payment-service'
const CAPTURE = 'POST /v1/payments/:id/capture'
const rows = profileRowsForWindow(REFERENCE_WINDOW)
const seeded = [...new Set(spanRows.map(r => r.traceId))].map(id => resolveTrace(id)).filter(Boolean)
const requests = requestSample(endpointModel(PAYMENT, CAPTURE), REFERENCE_WINDOW, {}, 50).map(r => resolveTrace(r.traceId))

// The service's own server spans of a trace that ran in a profile.
const ownSpans = (trace, profile) => trace.spans.filter(s => s.service === profile.service && s.kind === 'server'
  && s.startTime.getTime() < profile.endMs && s.startTime.getTime() + s.duration > profile.startMs)

test('nothing is worked out for a list that is only listed', () => {
  const fresh = profileRowsForWindow(resolveWindow({ kind: 'preset', value: '24h' }))
  assert.ok(fresh.filter(r => r.service === PAYMENT && r.tags['profile.type'] === 'cpu').some(r => knownTraceId(r) === null))
  for (const r of fresh) if (!['cpu', 'wall_time'].includes(r.tags['profile.type'])) assert.equal(knownTraceId(r), '', 'known to be none')
})

test('a payment capture carries a slow request that ran in it, on its host; CPU and wall the same one', () => {
  const cpu = rows.filter(r => r.service === PAYMENT && r.tags['profile.type'] === 'cpu').map(r => r.tags.profile)
  assert.ok(cpu.length > 20)
  for (const p of cpu) {
    const id = traceIdOf(p)
    assert.ok(id, `${p.host} at ${p.startMs}`)
    assert.equal(requestHost(id), p.host)
    const part = traceInProfile(p, id)
    assert.ok(part, 'it ran in the capture')
    assert.equal(part.name, CAPTURE)
    const wall = rows.map(r => r.tags.profile).find(x => x.type === 'wall_time' && x.host === p.host && x.startSec === p.startSec)
    assert.equal(traceIdOf(wall), id)
  }
})

test('the other services carry a seeded trace in the last hour, which resolves and lists them back', () => {
  const others = rows.filter(r => r.service !== PAYMENT && r.tags.trace_id)
  assert.ok(others.length > 5)
  for (const r of others) {
    const trace = resolveTrace(r.tags.trace_id)
    assert.ok(trace && trace.services.includes(r.service), r.service)
    assert.ok(profilesForTrace(trace).rows.some(x => x.profile.id === r.id), `${r.service} ${r.tags.trace_id}`)
  }
})

test('a trace lists the profiles that carry it, whichever way it is come to', () => {
  for (const r of rows.filter(x => x.service === PAYMENT && x.tags.trace_id).slice(0, 30)) {
    const { rows: listed } = profilesForTrace(resolveTrace(r.tags.trace_id))
    assert.ok(listed.some(x => x.profile.id === r.id))
  }
})

test('looking up ids works out their captures and no others, and filling works out the rest', () => {
  const win = resolveWindow({ kind: 'preset', value: '3h' })
  const list = profileRowsForWindow(win).filter(r => r.service === PAYMENT && r.tags['profile.type'] === 'cpu')
  const last = list.at(-1)
  assert.equal(knownTraceId(last), null)
  const twin = capturesOfService(PAYMENT, 'cpu', last.time.getTime(), last.time.getTime() + 1).find(p => p.host === last.tags['host.name'])
  const unknown = () => list.filter(r => knownTraceId(r) === null).length
  const before = unknown()
  const id = traceIdOf(twin)
  assert.equal(unknown(), before - 1)
  lookUpTraces([id, 'nonsense', ''])
  assert.equal(unknown(), before - 1, 'it was already known')
  let steps = 0
  for (const _ of fillTraceIds(win)) steps++
  assert.equal(steps, list.length)
  assert.equal(unknown(), 0)
})

test('cut down to a trace: CPU within wall, wall within the span, to the sample', () => {
  let cut = 0
  for (const trace of [...seeded, ...requests]) {
    for (const { profile, samples, inTrace } of profilesForTrace(trace).rows) {
      if (!inTrace) { assert.equal(samples, sampleCountOf(profile)); continue }
      const spans = ownSpans(trace, profile)
      const own = spans.reduce((sum, s) => sum + s.duration, 0)
      const tree = profileTree(profile, { traceId: trace.traceId })
      assert.equal(tree.value, samples * 1e7, `${profile.service} ${profile.type} adds up`)
      assert.equal(profileTree(profile, { traceId: trace.traceId, sampleType: 'samples' }).value, samples)
      if (profile.type === 'wall_time') {
        assert.ok(samples * 10 <= own + 1e-6 && samples * 10 > own - 10 * spans.length - 1e-6, `${samples} samples of ${own} ms`)
      } else {
        const wall = profilesForTrace(trace).rows.find(r => r.profile.service === profile.service && r.profile.type === 'wall_time')
        if (wall) assert.ok(samples <= wall.samples, 'never on the CPU for longer than it ran')
        assert.ok(samples * 10 <= own)
      }
      assert.ok(tree.value <= profileTotal(profile), 'and never more than the whole profile')
      cut++
    }
  }
  assert.ok(cut > 100, `${cut} profiles cut down`)
})

test('a slow request waited, and that is where its samples are', () => {
  const [row] = rows.filter(r => r.service === PAYMENT && r.tags['profile.type'] === 'wall_time' && r.tags['host.name'] === 'ip-10-0-142-133')
  const p = row.tags.profile
  const tree = profileTree(p, { traceId: traceIdOf(p) })
  const find = (n, name) => (n.name === name ? n.value : n.children.reduce((s, c) => s + find(c, name), 0))
  // Redis is waited on beside a call out, which takes the time they share.
  assert.ok(find(tree, 'com.cubedemo.payment.cache.SessionCache.get') > 0.15 * tree.value)
  assert.ok(find(tree, 'jdk.internal.misc.Unsafe.park') > 0.12 * tree.value, 'waiting for a pool')
})

test('only samples taken by thread can be cut down', () => {
  const kinds = Object.fromEntries(rows.map(r => [r.tags['profile.type'], narrowsToTrace(r.tags.profile)]))
  assert.deepEqual(kinds, { cpu: true, wall_time: true, alloc_space: false, lock_time: false, heap: false, goroutine: false, block: false, mutex: false })
  const alloc = rows.find(r => r.service === PAYMENT && r.tags['profile.type'] === 'alloc_space').tags.profile
  assert.equal(profileTree(alloc, { traceId: requests[0].traceId }).value, 0)
})

test('a trace from another time is not in a profile', () => {
  const old = rows.filter(r => r.service === PAYMENT && r.tags['profile.type'] === 'cpu').at(-1).tags.profile
  const [first] = rows.filter(r => r.service === PAYMENT && r.tags['profile.type'] === 'cpu')
  assert.equal(traceInProfile(old, traceIdOf(first.tags.profile)), null)
  assert.equal(traceInProfile(old, 'nonsense'), null)
})

test('the trace page: every service is listed, waiting for its upload, not profiled, or its profile was lost', () => {
  // And the ones a host served in the minutes before it was killed.
  const killed = requestSample(endpointModel(PAYMENT, CAPTURE), REFERENCE_WINDOW, { fromMs: (NOW - 900) * 1000 }, 200)
    .filter(r => requestHost(r.traceId) === 'ip-10-0-142-2').map(r => resolveTrace(r.traceId))
  assert.ok(killed.some(t => profilesForTrace(t).lost.length), 'the capture it was killed in')
  for (const trace of [...seeded, ...requests, ...killed]) {
    const { rows: listed, pending, unprofiled, lost } = profilesForTrace(trace)
    const told = new Set([...listed.map(r => r.profile.service), ...[...pending, ...lost].map(p => p.service), ...unprofiled])
    const sec = trace.startTime.getTime() / 1000
    for (const service of trace.services) assert.ok(told.has(service), `${service} at ${sec}`)
    // A trace that ran as its process was killed, or before one was profiled.
    for (const l of lost) {
      assert.equal(l.service, PAYMENT)
      assert.ok(['started', 'restarted'].includes(l.reason) && l.atMs > sec * 1000, `${l.reason} on ${l.host}`)
    }
    for (const p of pending) {
      assert.ok(p.uploadMs > NOW * 1000 - 1000 && p.uploadMs <= (NOW + 660) * 1000)
      assert.ok(sec > NOW - 660, 'and it is a recent one')
    }
    for (const s of unprofiled) assert.equal(s, 'cubedemo-web')
    for (const r of listed) {
      const at = (trace.spans.find(s => s.service === r.profile.service && s.kind === 'server') ?? trace.spans.find(s => s.service === r.profile.service)).startTime.getTime()
      assert.ok(r.profile.startMs <= at && r.profile.endMs > at)
    }
    // What can be cut down to the trace comes first within a service.
    listed.forEach((r, i) => { if (i && listed[i - 1].profile.service === r.profile.service) assert.ok(listed[i - 1].inTrace || !r.inTrace) })
  }
})

test('one span: its own service\'s profiles, and that span\'s samples', () => {
  let narrowed = 0
  for (const trace of [...seeded.slice(0, 80), ...requests.slice(0, 10)]) {
    for (const span of trace.spans.filter(s => s.kind === 'server')) {
      const one = profilesForTrace(trace, span.id)
      assert.ok(one.rows.length + one.pending.length + one.unprofiled.length <= trace.services.length * 5)
      for (const r of one.rows.filter(x => x.inTrace && x.profile.service === span.service && x.profile.type === 'wall_time')) {
        const own = trace.spans.filter(s => s.service === span.service && s.kind === 'server')
        if (own.length === 1) assert.equal(r.samples, Math.floor(span.duration / 10))
        narrowed++
      }
    }
  }
  assert.ok(narrowed > 20)
})

test('a request reopened from its id is still inside its profile', () => {
  const row = rows.find(r => r.service === PAYMENT && r.tags['profile.type'] === 'wall_time')
  assert.ok(traceInProfile(profileById(row.id), row.tags.trace_id))
})
