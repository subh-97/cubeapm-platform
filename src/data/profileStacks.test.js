// The seeds: that every stack is well formed, and that what it names (the
// endpoint, the type) is something the rest of the app knows.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STACKS } from './profileStacks'
import { endpointsOf } from './endpoints'
import { layersOf } from './serviceCalls'
import { profiledServices } from './profiles'

const KINDS = {
  'payment-service': ['cpu', 'wall', 'alloc'],
  'order-service': ['cpu', 'wall', 'alloc'],
  'shipment-service': ['cpu', 'wall', 'alloc'],
  'notify-service': ['cpu', 'heap'],
  // Seeded with notify-service's code, whose heap OpenTelemetry's agent does not record.
  'demo-nodejs-service': ['cpu', 'heap'],
  'search-service': ['cpu', 'heap', 'goroutine', 'block', 'mutex'],
  'analytics-service': ['cpu', 'wall'],
}
const WEIGHTS = ['cpu', 'wall', 'alloc', 'heap', 'goroutine', 'block', 'mutex']
const all = Object.entries(STACKS).map(([service, make]) => [service, make()])

test('every profiled service has seeds, and only for what its runtime can record', () => {
  assert.deepEqual(Object.keys(STACKS).sort(), profiledServices().sort())
  for (const [service, stacks] of all) {
    const used = WEIGHTS.filter(k => stacks.some(s => s[k]))
    assert.deepEqual(used.sort(), [...KINDS[service]].sort(), service)
  }
})

test('every weight is a pair of finite numbers, quiet and peak, neither negative', () => {
  for (const [service, stacks] of all) {
    for (const s of stacks) {
      const pairs = WEIGHTS.filter(k => s[k]).map(k => s[k])
      assert.ok(pairs.length > 0, `${service}: ${s.p} measures nothing`)
      for (const pair of pairs) {
        assert.equal(pair.length, 2)
        assert.ok(pair.every(v => Number.isFinite(v) && v >= 0), `${service}: ${s.p}`)
      }
    }
  }
})

test('every endpoint named is in the one catalogue, and payment-service serves all of its own', () => {
  for (const [service, stacks] of all) {
    const known = endpointsOf(service).map(e => e.endpoint)
    for (const ep of new Set(stacks.map(s => s.ep).filter(Boolean))) assert.ok(known.includes(ep), `${service}: ${ep}`)
  }
  const served = new Set(STACKS['payment-service']().map(s => s.ep).filter(Boolean))
  assert.deepEqual([...served].sort(), endpointsOf('payment-service').map(e => e.endpoint).sort())
})

test('frames are separate names, no stack is listed twice, and none is Kafka\'s', () => {
  for (const [service, stacks] of all) {
    for (const s of stacks) {
      const frames = s.p.split('|')
      assert.ok(frames.length > 0 && frames.every(f => f && f === f.trim() && f !== 'all'), `${service}: ${s.p}`)
      assert.ok(!/kafka/i.test(s.p), s.p)
    }
    assert.equal(new Set(stacks.map(s => `${s.p} ${s.ep ?? ''} ${s.type ?? ''}`)).size, stacks.length, service)
  }
})

test('a stack waits only on what the Detail tab says its service calls', () => {
  const REACHES = { redis: /^DB redis/, mysql: /^DB mysql/, postgresql: /^DB postgresql/, http: /^HTTP / }
  const FRAMES = { redis: /jedis/i, mysql: /mysql/i, postgresql: /postgresql/i }
  for (const [service, stacks] of all) {
    const calls = layersOf(service)
    for (const s of stacks) {
      const layer = s.layer && s.layer !== 'app' ? s.layer : null
      if (layer) assert.ok(calls.some(c => REACHES[layer].test(c)), `${service} waits on ${layer}: ${s.p}`)
      for (const [system, frame] of Object.entries(FRAMES)) {
        if (frame.test(s.p)) assert.ok(calls.some(c => REACHES[system].test(c)), `${service} does not call ${system}: ${s.p}`)
      }
    }
  }
  for (const service of ['order-service', 'shipment-service']) {
    assert.ok(STACKS[service]().some(s => s.layer === 'postgresql' && /org\.postgresql\./.test(s.p)), service)
  }
})
