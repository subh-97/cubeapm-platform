// One process, one description: what a trace says of the host, the container
// and the runtime that answered is what the profile of the same moment says,
// and what the other pages say of them.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE_TIME, REFERENCE_WINDOW, resolveWindow } from './timeWindow'
import { RUNTIME_HOSTS, livesOf } from './runtimeHosts'
import { services } from './services'
import { hostOf } from './serviceCalls'
import { logRows } from './observability'
import { spanRows, spanRowsForWindow } from './tracesExplorer'
import { resolveTrace } from './traceResolvers'
import { endpointModel, requestSample, requestTraceRows } from './requestLatency'
import { errorGroupsForWindow, errorSamplesFor, errorTraceRows } from './errors'
import { browserTraceRows, browserTracesForWindow } from './browser'
import { eventsFor } from './explore/eventsStore'
import { profileFacts, profileRowsForWindow, profiledServices, profilesForTrace } from './profiles'
import { containerIdOf, hasRuntimeTab, hostAt, runtimeOf, runtimeVersionOf } from './serviceProcess'

const NOW = Math.floor(BASE_TIME.getTime() / 1000)
const PAYMENT = 'payment-service'
const server = spanRows.filter(r => r.spanKind === 'server')

const wasUp = (id, sec) => {
  const host = RUNTIME_HOSTS.find(h => h.id === id)
  return !host || livesOf(host, NOW).some(l => l.from <= sec && (l.running || sec < l.to))
}
const place = r => `${r.service}@${r.tags['host.name']}`

test('a trace and its profile describe one process', () => {
  const seen = new Set()
  const requests = requestSample(endpointModel(PAYMENT, 'POST /v1/payments/:id/capture'), REFERENCE_WINDOW, {}, 30)
  for (const id of new Set([...server.map(r => r.traceId), ...requests.map(r => r.traceId)])) {
    const trace = resolveTrace(id)
    for (const { profile } of profilesForTrace(trace).rows) {
      const span = trace.spans.find(s => s.service === profile.service && s.kind === 'server')
      if (!span) continue
      const { tags } = span
      const facts = profileFacts(profile)
      assert.equal(tags['host.name'], profile.host, `${profile.service} in ${id}`)
      assert.equal(tags['container.id'].slice(0, 12), facts.container, `${profile.service} on ${profile.host}`)
      assert.equal(tags['telemetry.sdk.language'], profile.runtime)
      const version = tags['process.runtime.version'].replace(/^go/, '').split('+')[0]
      assert.ok(facts.runtime.endsWith(version), `${profile.service}: ${facts.runtime} and ${version}`)
      seen.add(profile.service)
    }
  }
  assert.deepEqual([...seen].sort(), profiledServices().sort())
})

test('the hosts are the ones Infrastructure and the Detail tab name, up at the time', () => {
  const runtime = new Set(RUNTIME_HOSTS.map(h => h.id))
  for (const r of server) {
    const host = r.tags['host.name']
    if (r.service === PAYMENT) assert.ok(runtime.has(host), host)
    else if (hostOf(r.service)) assert.equal(host, hostOf(r.service), r.service)
  }
  // The host added 14 minutes ago answers nothing before that.
  const late = RUNTIME_HOSTS.find(h => h.runs[0].fromMin === 14).id
  const picks = min => new Set(Array.from({ length: 50 }, (_, i) => hostAt(PAYMENT, NOW - min * 60, i / 50)))
  assert.ok(picks(5).has(late) && !picks(20).has(late))
  assert.equal(picks(20).size, RUNTIME_HOSTS.length - 1)
})

test('a busier host answers more of the requests, by as much as it is busier', () => {
  const N = 4000
  for (const min of [5, 90]) {
    const sec = NOW - min * 60
    const up = RUNTIME_HOSTS.filter(h => wasUp(h.id, sec))
    const load = up.reduce((a, h) => a + h.load, 0)
    assert.ok(new Set(up.map(h => h.load)).size > 1, 'they are not all as busy')
    const answered = new Map()
    for (let i = 0; i < N; i++) {
      const id = hostAt(PAYMENT, sec, (i + 0.5) / N)
      answered.set(id, (answered.get(id) ?? 0) + 1)
    }
    for (const h of up) assert.ok(Math.abs(answered.get(h.id) / N - h.load / load) < 0.002, `${h.id}, ${min} minutes ago: ${answered.get(h.id) / N} for ${h.load / load}`)
  }
})

test('every page puts a service\'s spans on the same hosts, up at the time', () => {
  // A request keeps the host it was sent to, so every span of a trace is asked
  // about at the moment its request began, however long it went on.
  const ofRequest = rows => rows.map(r => ({ ...r, time: rows[0].time }))
  const pages = {
    errors: ['server', 'client'].flatMap(side => errorGroupsForWindow(REFERENCE_WINDOW, { side }))
      .flatMap(g => errorSamplesFor(g, REFERENCE_WINDOW)).flatMap(s => ofRequest(errorTraceRows(s.traceId))),
    browser: browserTracesForWindow(REFERENCE_WINDOW, 'cubedemo-web', { kind: 'client', limit: 100 })
      .flatMap(t => ofRequest(browserTraceRows(t.traceId))),
    'slow requests': requestSample(endpointModel('order-service', 'POST /v1/order'), REFERENCE_WINDOW, {}, 200)
      .flatMap(r => ofRequest(requestTraceRows(r.traceId))),
    explore: eventsFor('traces', { ...REFERENCE_WINDOW, step: 60 })
      .map(r => ({ service: r.service, time: new Date(r._time), tags: { 'host.name': r['host.name'] } })),
  }
  const known = new Set(server.map(place))
  for (const h of RUNTIME_HOSTS) known.add(`${PAYMENT}@${h.id}`)
  for (const [page, rows] of Object.entries(pages)) {
    const back = rows.filter(r => r.service.endsWith('-service'))
    assert.ok(back.some(r => r.service === PAYMENT) && back.some(r => r.service !== PAYMENT), page)
    for (const r of back) {
      assert.ok(known.has(place(r)), `${page}: ${place(r)}`)
      if (r.service !== PAYMENT) continue
      assert.ok(wasUp(r.tags['host.name'], r.time.getTime() / 1000), `${page}: ${place(r)} at ${r.time.toISOString()}`)
    }
  }
})

test('the runtime is the service\'s language, and Java is the one Logs says', () => {
  for (const s of services) {
    const said = { java: 'java 11', go: 'go1.', node: 'nodejs v', python: 'python 3' }[s.language]
    if (said) assert.ok(runtimeVersionOf(s.id).startsWith(said), `${s.id}: ${runtimeVersionOf(s.id)}`)
  }
  for (const r of server) {
    const jvm = /OpenJDK|java/i.test(`${r.tags['_resource.process.runtime.name']} ${r.tags['_resource.process.command_line']}`)
    assert.equal(jvm, runtimeOf(r.service) === 'java', r.service)
  }
  const logged = new Set(JSON.stringify(logRows).match(/(?<="_resource\.process\.runtime\.version":")[^"]+/g))
  assert.deepEqual([...logged], ['11.0.16+8'])
  assert.equal(runtimeVersionOf(PAYMENT), 'java 11.0.16')
})

test('a container is new after a restart and the same after a reload', () => {
  // Spelled out: made from the clock, it would differ on every run of this test.
  assert.equal(containerIdOf(PAYMENT, 'ip-10-0-142-2', NOW).slice(0, 12), '185bce3986c6')
  assert.match(containerIdOf(PAYMENT, 'ip-10-0-142-2', NOW), /^[0-9a-f]{64}$/)
  assert.notEqual(containerIdOf(PAYMENT, 'ip-10-0-142-2', NOW - 12 * 60), containerIdOf(PAYMENT, 'ip-10-0-142-2', NOW))
  const all = profileRowsForWindow(REFERENCE_WINDOW).map(r => r.tags.profile)
  const ids = new Map(all.map(p => [`${p.service} ${p.host} ${profileFacts(p).container}`, profileFacts(p).container]))
  assert.equal(new Set(ids.values()).size, ids.size, 'and no two processes share one')
})

test('the Runtime tab describes payment-service alone', () => {
  assert.deepEqual(profiledServices().filter(hasRuntimeTab), [PAYMENT])
})

test('no span of a range that runs past now is after now', () => {
  for (const range of [{ kind: 'preset', value: 'today' }, { kind: 'preset', value: '1h' }, { kind: 'absolute', from: (NOW - 3600) * 1000, to: (NOW + 7200) * 1000 }]) {
    const win = resolveWindow(range)
    const late = spanRowsForWindow(win).filter(r => r.time.getTime() > BASE_TIME.getTime())
    assert.equal(late.length, 0, JSON.stringify(range))
  }
})
