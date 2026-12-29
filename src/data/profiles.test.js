// What a profile holds: that it adds up, that it says what the pages it is
// taken from say, and that its id brings it back. Figures are ranges, since the
// demo's incident is measured back from now and a capture's five minutes fall
// somewhere else in it at every load.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE_TIME, REFERENCE_WINDOW, resolveWindow } from './timeWindow'
import { redEndpointsForWindow, runtimeMetricsForWindow } from './services'
import { RUNTIME_HOSTS, livesOf } from './runtimeHosts'
import { STACKS } from './profileStacks'
import {
  CAPTURE_SEC, KEPT_DAYS, KEPT_FROM_MS, PROFILE_TYPES, allocatedTypes, captureBeside, captureNear, captureTrend,
  capturesOfService, fileSizeOf, hourEarlier, measureOf, profileById, profileEndpoints, profileFacts,
  profileRowsForWindow, profileTotal, profileTree, profileVolumeForWindow, profiledHosts, profiledServices, profiledTypes, sameCapture, sampleCountOf, sampleTypesOf,
  servedRequests, whyNoCapture,
} from './profiles'
import { biggestMove, functionsOf } from '@/utils/flame'
import { NO_ENDPOINT } from '@/utils/profilesUrl'

const NOW = Math.floor(BASE_TIME.getTime() / 1000)
const PAYMENT = 'payment-service'
const BUSY = 'ip-10-0-142-133'
const rows = profileRowsForWindow(REFERENCE_WINDOW)
const profilesOf = (service, type, host) => rows.map(r => r.tags.profile)
  .filter(p => p.service === service && p.type === type && (!host || p.host === host))
const newest = (service, type, host) => profilesOf(service, type, host)[0]
const day = resolveWindow({ kind: 'preset', value: '24h' })
const between = (v, lo, hi, what) => assert.ok(v >= lo && v <= hi, `${what}: ${v} is not within ${lo} to ${hi}`)
const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b))

// A quiet capture, one in the ramp and the newest, of every service and type.
const samples = profiledServices().flatMap(service => profiledTypes(service).flatMap(type => {
  const last = newest(service, type)
  return [last, captureNear(last, NOW - 25 * 60), captureNear(last, last.startSec - 5 * 3600)].filter(Boolean)
}))

test('every node is its self and its children, down the whole tree, in every sample type', () => {
  assert.ok(samples.length >= 40)
  for (const p of samples) {
    for (const { name } of sampleTypesOf(p)) {
      const tree = profileTree(p, { sampleType: name })
      const walk = (n) => {
        const kids = n.children.reduce((s, c) => s + c.value, 0)
        assert.ok(n.self >= 0 && near(n.value, n.self + kids), `${p.service} ${p.type} ${name}: ${n.name}`)
        n.children.forEach((c, i) => { if (i) assert.ok(n.children[i - 1].value >= c.value, 'largest first') })
        n.children.forEach(walk)
      }
      walk(tree)
      assert.ok(tree.value > 0)
      assert.ok(near(tree.value, profileTotal(p, name)))
      assert.ok(tree.children.length > 0 && tree.self === 0)
    }
    assert.equal(profileTree(p).value, p.total, 'the tree is the total')
    assert.equal(profileTree(p), profileTree(p), 'and the same object each time')
  }
})

test('time profiles are whole 10 ms samples', () => {
  for (const p of samples.filter(s => ['cpu', 'wall_time', 'lock_time'].includes(s.type))) {
    assert.equal(p.total % 1e7, 0)
    assert.equal(sampleCountOf(p), p.total / 1e7)
    assert.equal(sampleCountOf(p), profileTotal(p, 'samples'))
  }
  for (const p of samples) assert.ok(Number.isInteger(sampleCountOf(p)) && sampleCountOf(p) > 0, `${p.service} ${p.type}`)
})

test('lock wait is the wall profile\'s pool waits, stack for stack', () => {
  const parked = tree => functionsOf(tree).find(f => f.name.endsWith('Unsafe.park')).total
  for (const lock of samples.filter(p => p.type === 'lock_time')) {
    const wall = sameCapture(lock).find(p => p.type === 'wall_time')
    assert.equal(parked(profileTree(wall)), lock.total, lock.service)
    assert.equal(parked(profileTree(lock)), lock.total, 'and it is nothing else')
  }
})

test('payment-service\'s CPU is the Runtime tab\'s, host by host', () => {
  let gaps = 0
  let count = 0
  for (const host of RUNTIME_HOSTS) {
    const line = runtimeMetricsForWindow(REFERENCE_WINDOW, host.id).cpuPct
    for (const p of profilesOf(PAYMENT, 'cpu', host.id)) {
      // A process that has only just started warms up on the Runtime tab.
      if (livesOf(host, NOW).some(l => p.startSec - l.from < 2 * CAPTURE_SEC)) continue
      const minutes = line.filter(r => r.value != null && r.t >= p.startSec && r.t < p.startSec + CAPTURE_SEC).map(r => r.value)
      if (minutes.length < 4) continue
      const theirs = minutes.reduce((s, v) => s + v, 0) / minutes.length
      const ours = (p.total / (CAPTURE_SEC * 1e9)) * 100
      between(Math.abs(ours - theirs), 0, 5, `${host.id} CPU against the Runtime tab`)
      gaps += Math.abs(ours - theirs)
      count++
    }
  }
  assert.ok(count > 20, `${count} captures compared`)
  between(gaps / count, 0, 1.5, 'mean gap')
})

test('wall time splits between endpoints as Time consumed does', () => {
  const consumed = new Map(redEndpointsForWindow(REFERENCE_WINDOW).map(r => [r.endpoint, r.timeConsumedPct]))
  const total = [...consumed.values()].reduce((s, v) => s + v, 0)
  for (const p of samples.filter(s => s.service === PAYMENT && s.type === 'wall_time')) {
    const list = profileEndpoints(p)
    assert.equal(list.length, consumed.size)
    for (const e of list) between((e.total / p.total) * 100, (consumed.get(e.value) / total) * 100 - 2.5, (consumed.get(e.value) / total) * 100 + 2.5, e.value)
  }
})

test('endpoints: what they hold adds up to the profile, and limiting to one gives its share', () => {
  for (const p of samples) {
    const list = profileEndpoints(p)
    if (!list) continue
    assert.ok(near(list.reduce((s, e) => s + e.total, 0), p.total), `${p.service} ${p.type}`)
    for (const e of list) assert.ok(near(profileTree(p, { endpoints: [e.value] }).value, e.total))
  }
  assert.equal(profileEndpoints(newest(PAYMENT, 'alloc_space')), null, 'an allocation carries no endpoint')
  assert.equal(profileEndpoints(newest(PAYMENT, 'lock_time')), null)
  assert.equal(profileEndpoints(newest('notify-service', 'heap')), null)
  assert.equal(profileEndpoints(newest('demo-nodejs-service', 'cpu')), null, 'nor does OpenTelemetry\'s agent')
  const outside = profileEndpoints(newest(PAYMENT, 'cpu')).find(e => e.value === NO_ENDPOINT)
  between(outside.total / newest(PAYMENT, 'cpu').total, 0.7, 0.85, 'CPU outside a request')
})

test('allocations are listed by the type of the object, and add up', () => {
  const p = newest(PAYMENT, 'alloc_space')
  const list = allocatedTypes(p)
  assert.ok(list.length > 5)
  assert.equal(list.reduce((s, t) => s + t.total, 0), p.total)
  assert.deepEqual(allocatedTypes(newest(PAYMENT, 'cpu')), [])
})

test('captures: back to back, uploaded before now, and never across a restart', () => {
  for (const service of profiledServices()) {
    for (const host of profiledHosts(service)) {
      const list = capturesOfService(service, profiledTypes(service)[0], day.start * 1000, day.end * 1000).filter(p => p.host === host)
      assert.ok(list.length > 0, `${service} ${host}`)
      assert.ok(list[0].endMs / 1000 <= NOW - 20 || service === PAYMENT)
      list.forEach((p, i) => {
        assert.ok(p.endMs / 1000 <= NOW - 20 || !livesOf(RUNTIME_HOSTS.find(h => h.id === host), NOW).some(l => l.running && l.from <= p.startSec))
        if (i) assert.ok(list[i - 1].startSec >= p.startSec + CAPTURE_SEC, 'no overlap')
        assert.equal(p.endMs - p.startMs, CAPTURE_SEC * 1000)
      })
    }
  }
  for (const host of RUNTIME_HOSTS) {
    for (const p of capturesOfService(PAYMENT, 'cpu', day.start * 1000, day.end * 1000).filter(x => x.host === host.id)) {
      assert.ok(livesOf(host, NOW).some(l => l.from <= p.startSec && l.to >= p.startSec + CAPTURE_SEC), 'one process made it')
    }
  }
})

test('the list: how many, newest first, one row for each type of an upload', () => {
  assert.equal(rows.length, 334)
  const count = type => rows.filter(r => r.tags['profile.type'] === type).length
  assert.deepEqual(Object.keys(PROFILE_TYPES).map(count), [100, 67, 56, 56, 22, 11, 11, 11])
  assert.deepEqual(profiledServices().map(s => rows.filter(r => r.service === s).length), [136, 44, 44, 22, 55, 22, 11])
  rows.forEach((r, i) => { if (i) assert.ok(rows[i - 1].time >= r.time) })
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length)
  assert.equal(profileRowsForWindow(REFERENCE_WINDOW), rows, 'the same list for the same window')
  assert.match(rows[0].dateStr, /^\d{4}-\d{2}-\d{2}$/)
  assert.match(rows[0].timeStr, /^\d{2}:\d{2}:\d{2}$/)
})

test('the graph counts the list\'s rows, bucket by bucket', () => {
  const volume = profileVolumeForWindow(REFERENCE_WINDOW)
  assert.equal(volume.length, REFERENCE_WINDOW.buckets.length)
  assert.equal(volume.reduce((s, b) => s + b.total, 0), rows.length)
  for (const b of volume) assert.equal(Object.keys(PROFILE_TYPES).reduce((s, t) => s + b[t], 0), b.total)
})

test('the incident, one hour against the hour before, as the design measured it', () => {
  const ratio = (service, type, host) => { const p = newest(service, type, host); return p.total / hourEarlier(p).total }
  const cpu = newest(PAYMENT, 'cpu', BUSY)
  between(cpu.total / 6e10, 2, 2.5, 'CPU minutes')
  between(ratio(PAYMENT, 'cpu', BUSY), 1.65, 1.95, 'CPU')
  between(ratio(PAYMENT, 'wall_time', BUSY), 7.5, 11.5, 'wall')
  between(ratio(PAYMENT, 'alloc_space', BUSY), 1.03, 1.45, 'allocations')
  between(ratio(PAYMENT, 'lock_time', BUSY), 80, 140, 'lock wait')
  between(ratio('order-service', 'wall_time'), 2.2, 3.4, 'order-service waits on it')
  between(ratio('shipment-service', 'wall_time'), 1.8, 2.8, 'and so does shipment-service')
  for (const [service, type] of [['notify-service', 'cpu'], ['notify-service', 'heap'], ['search-service', 'cpu'], ['search-service', 'heap'], ['demo-nodejs-service', 'cpu']]) {
    between(ratio(service, type), 0.8, 1.25, `${service} ${type} is quiet`)
  }
  between(newest('search-service', 'heap').total / 1e6, 160, 200, 'heap MB')
  between(newest('search-service', 'goroutine').total, 118, 138, 'goroutines')
  between(servedRequests(cpu), 560, 720, 'requests now')
  between(servedRequests(hourEarlier(cpu)), 680, 900, 'and before')
  const byRequest = (cpu.total / servedRequests(cpu)) / (hourEarlier(cpu).total / servedRequests(hourEarlier(cpu)))
  between(byRequest, 1.7, 2.8, 'CPU a request')
})

test('what the CPU went on', () => {
  const p = newest(PAYMENT, 'cpu', BUSY)
  const list = functionsOf(profileTree(p))
  assert.equal(list[0].name, 'java.lang.StringBuilder.append')
  assert.ok(list[0].self - list[1].self > 1e9, 'well ahead of the second')
  const g1 = profileTree(p).children.length && functionsOf(profileTree(p)).filter(f => /G1/.test(f.name))
  assert.ok(g1.length >= 2)
  between(g1.reduce((s, f) => s + f.self, 0) / p.total, 0.05, 0.08, 'garbage collection')
})

test('the function that explains a change is the one the incident is about, or none', () => {
  const said = (p) => {
    const before = hourEarlier(p)
    return biggestMove(profileTree(p), profileTree(before), p.runtime)?.name.split('.').slice(-2).join('.') ?? null
  }
  assert.equal(said(newest(PAYMENT, 'cpu', BUSY)), 'PatternLayout.doLayout')
  assert.equal(said(newest(PAYMENT, 'wall_time', BUSY)), 'JedisPool.getResource')
  assert.equal(said(newest(PAYMENT, 'alloc_space', BUSY)), 'PatternLayout.doLayout')
  assert.equal(said(newest(PAYMENT, 'lock_time', BUSY)), 'SessionCache.get')
  assert.equal(said(newest('order-service', 'wall_time')), 'PaymentClient.charge')
  assert.equal(said(newest('shipment-service', 'wall_time')), 'PaymentClient.charge')
  for (const service of ['notify-service', 'search-service', 'analytics-service', 'demo-nodejs-service']) {
    for (const type of profiledTypes(service)) assert.equal(said(newest(service, type)), null, `${service} ${type}`)
  }
})

test('an id brings its profile back, for every host and type', () => {
  for (const service of profiledServices()) {
    for (const type of profiledTypes(service)) {
      for (const host of profiledHosts(service)) {
        const p = newest(service, type, host)
        assert.match(p.id, /^\d+000000000:[0-9a-f]{64}$/)
        assert.equal(profileById(p.id), p)
        const early = capturesOfService(service, type, day.start * 1000, day.end * 1000).filter(x => x.host === host).at(-1)
        assert.equal(profileById(early.id), early)
      }
    }
  }
})

test('an id with one digit changed is nobody\'s, and neither is anything else', () => {
  const { id } = newest(PAYMENT, 'cpu', BUSY)
  for (let i = 0; i < id.length; i++) {
    if (id[i] === ':') continue
    const other = id[i] === '1' ? '2' : '1'
    assert.equal(profileById(id.slice(0, i) + other + id.slice(i + 1)), null, `digit ${i}`)
  }
  for (const bad of ['', null, undefined, 'nonsense', 'diff', `${id}0`, id.split(':')[1]]) assert.equal(profileById(bad), null)
})

test('moving between captures: the ones beside, the same moment elsewhere, the rest of the upload', () => {
  const p = newest('search-service', 'goroutine')
  const before = captureBeside(p, -1)
  assert.equal(before.startSec, p.startSec - CAPTURE_SEC)
  assert.equal(captureBeside(before, 1), p)
  assert.equal(captureBeside(p, 1), null, 'the newest has none after it')
  assert.deepEqual(sameCapture(p).map(x => x.type), ['cpu', 'heap', 'block', 'mutex'])
  assert.ok(sameCapture(p).every(x => x.startSec === p.startSec && x.host === p.host))
  const cpu = newest(PAYMENT, 'cpu', BUSY)
  const beside = captureNear(cpu, cpu.startSec, { host: 'ip-10-0-143-40' })
  assert.ok(Math.abs(beside.startSec - cpu.startSec) <= 150)
  assert.equal(captureNear(cpu, cpu.startSec, { host: 'nowhere' }), null)
  const trend = captureTrend(p, '', (p.startSec - 3600) * 1000, p.endMs)
  assert.equal(trend.length, 13)
  assert.equal(trend.at(-1).id, p.id)
  assert.equal(trend.at(-1).value, p.total)
})

test('why there is no capture: not uploaded yet, not started yet, or lost in a restart', () => {
  const reasons = new Map()
  for (const host of profiledHosts(PAYMENT)) {
    const p = newest(PAYMENT, 'cpu', host)
    const future = whyNoCapture(p, NOW)
    assert.equal(future.reason, 'future')
    assert.ok(future.atMs > NOW * 1000 - 1000 && future.atMs <= (NOW + CAPTURE_SEC + 60) * 1000)
    for (let sec = p.startSec; sec > NOW - 4 * 3600; sec -= 60) {
      if (captureNear(p, sec)) continue
      const why = whyNoCapture(p, sec)
      reasons.set(why.reason, host)
      if (why.reason !== 'future') assert.ok(why.atMs > sec * 1000, 'it was back later')
    }
  }
  assert.deepEqual([...reasons.keys()].filter(r => r !== 'future').sort(), ['restarted', 'started'])
  assert.equal(whyNoCapture(newest(PAYMENT, 'cpu', BUSY), NOW, { host: 'nowhere' }), null)
})

test('the facts: one agent and one container for the whole upload', () => {
  const p = newest(PAYMENT, 'cpu', BUSY)
  const facts = profileFacts(p)
  assert.equal(facts.runtime, 'java 11.0.16')
  assert.match(facts.container, /^[0-9a-f]{12}$/)
  assert.equal(profileFacts(sameCapture(p)[0]).container, facts.container)
  assert.equal(facts.sha256, p.id.split(':')[1])
  assert.equal(profileFacts(newest('demo-nodejs-service', 'cpu')).agent, 'OpenTelemetry v0.9.0')
})

test('a sample type has a name of its own, and the first goes by its type\'s', () => {
  const heap = newest('search-service', 'heap')
  assert.deepEqual(['', ...sampleTypesOf(heap).map(t => t.name)].map(name => measureOf(heap, name)),
    ['Heap in use', 'Heap in use', 'Objects in use', 'Allocated', 'Objects allocated'])
  assert.equal(measureOf(newest(PAYMENT, 'cpu', BUSY), 'samples'), 'CPU samples')
  for (const p of samples) {
    const names = sampleTypesOf(p).map(t => measureOf(p, t.name))
    assert.equal(names[0], PROFILE_TYPES[p.type].label)
    assert.equal(new Set(names).size, names.length, `${p.type}: two figures by one name`)
  }
})

/* ---------- how long, how large ---------- */

const range = (fromSec, toSec) => resolveWindow({ kind: 'absolute', from: fromSec * 1000, to: toSec * 1000 })
const DAY = 86400

test('nothing is older than the days a profile is kept, however far back is asked', () => {
  const month = profileRowsForWindow(range(NOW - KEPT_DAYS * DAY, NOW))
  const year = range(NOW - 365 * DAY, NOW)
  const all = profileRowsForWindow(year)
  assert.equal(all.length, month.length)
  assert.ok(all.every(r => r.tags.profile.startMs >= KEPT_FROM_MS), 'none starts before that')
  assert.ok(all.at(-1).tags.profile.startMs < KEPT_FROM_MS + CAPTURE_SEC * 1000, 'and they reach back to it')
  assert.equal(profileVolumeForWindow(year).reduce((s, b) => s + b.total, 0), all.length, 'the graph too')
  assert.equal(profileRowsForWindow(range(NOW - 40 * DAY, NOW - 31 * DAY)).length, 0)

  const oldest = all.at(-1).tags.profile
  assert.deepEqual(whyNoCapture(oldest, oldest.startSec - 3600), { reason: 'dropped', days: KEPT_DAYS })
  assert.equal(hourEarlier(oldest), null)
  assert.equal(all.at(-1).tags.change, null)
})

test('the change is this total over the one an hour before, and builds no profile to say so', () => {
  let none = 0
  for (const r of rows) {
    const { change, profile } = r.tags
    const before = hourEarlier(profile)
    if (before) assert.ok(Math.abs(before.startSec - (profile.startSec - 3600)) <= 150, 'an hour, to half a capture')
    if (!before) none++
    assert.equal(change, before ? profile.total / before.total : null, r.id)
  }
  assert.ok(none > 0, 'the host added in this hour has none')

  // Building them is what a month of rows has no time for.
  const [fresh] = profileRowsForWindow(range(NOW - 9 * DAY, NOW - 8 * DAY))
  Object.defineProperty(fresh.tags, 'profile', { get: () => assert.fail('a profile was built') })
  assert.ok(fresh.tags.change > 0)
})

test('a file is as large as what is in it, whichever profile was asked first', () => {
  for (const service of profiledServices()) {
    for (const type of profiledTypes(service)) {
      const list = capturesOfService(service, type, (NOW - 6 * 3600) * 1000, NOW * 1000)
      // Every frame at every place it is called from, over a morning of captures.
      const seen = new Set()
      const walk = (n, path) => n.children.forEach((c) => { seen.add(`${path}|${c.name}`); walk(c, `${path}|${c.name}`) })
      list.forEach(p => walk(profileTree(p), ''))
      for (const p of [list[0], list.at(-1)]) {
        between(fileSizeOf(p) / (2200 + 74 * seen.size), 0.96, 1.04, `${service} ${type}, ${seen.size} frames`)
      }
    }
  }
})

test('every service with seeds runs a profiler, and types are listed in one order', () => {
  assert.deepEqual(profiledServices().sort(), Object.keys(STACKS).sort())
  const order = Object.keys(PROFILE_TYPES)
  for (const s of profiledServices()) assert.deepEqual(profiledTypes(s), order.filter(t => profiledTypes(s).includes(t)))
  assert.equal(new Set(Object.values(PROFILE_TYPES).map(t => t.hue)).size, order.length, 'no two types share a colour')
})
