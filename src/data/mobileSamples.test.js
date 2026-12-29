// The rows a link from the Mobile page finds in Mobile Traces
// (docs/mobile/DESIGN.md 5.4): whatever the page counted has a record there, and
// a query over there only ever picks among the same events.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BASE_TIME, bucketIndexOf, resolveWindow } from '@/data/timeWindow'
import { mobileRecordForTraceId, mobileRowsForWindow } from '@/data/mobileTracesExplorer'
import {
  mobileAnrsForWindow, mobileCrashesForWindow, mobileErrorGroupsForWindow, mobileExternalForWindow,
  mobileGroupsForWindow, mobileScope,
} from '@/data/mobile'
import { mobileFatalEvents, mobileFatalSample } from '@/data/mobileSamples'
import { MOBILE_TRACES_SOURCE } from '@/utils/explorerSources'
import { applyChipsToLog } from '@/components/QueryBuilder'
import { errorGroupFilters, phoneFilters, requestFilters, tracesFilters } from '@/components/mobile/mobileLabels'

const windowOf = value => resolveWindow({ kind: 'preset', value })
const min = 60_000
const twentyPast = { kind: 'absolute', from: Date.now() - 200 * min, to: Date.now() - 180 * min }
const RANGES = { '5m': windowOf('5m'), '1h': windowOf('1h'), 'twenty minutes, three hours ago': resolveWindow(twentyPast), '7d': windowOf('7d') }
const chipsOf = filters => filters.map((f, i) => (i ? { ...f, connector: 'AND' } : f))
const EVERYONE = { sv: '', filters: [] }
const total = list => list.reduce((a, b) => a + b, 0)
const { exactFor, getValue, bandOf, bands } = MOBILE_TRACES_SOURCE

/**
 * What Mobile Traces shows for a link: the list, the count and the graph, each
 * of them the figure that was pressed. `count` is what Mobile said.
 */
function landsOn(win, filters, count, said, ticks = {}) {
  const chips = chipsOf(filters)
  const found = exactFor(win, chips, ticks)
  assert.ok(found, `${said}: estimated`)
  const { rows, volume } = found
  assert.equal(found.total, count, said)
  // Fifty of them, or every one the page lists with no query where those are more.
  const ticked = r => Object.entries(ticks).every(([field, set]) => set.has(String(getValue(r, field))))
  const own = mobileRowsForWindow(win).filter(r => ticked(r) && (!chips.length || applyChipsToLog(r, chips, getValue)))
  assert.ok(own.every(r => rows.some(x => x.id === r.id)), `${said}: a row of the page's own is missing`)
  assert.equal(rows.length, Math.min(count, Math.max(50, own.length)), `${said}: the list`)
  assert.equal(volume.length, win.buckets.length)
  assert.equal(total(volume.map(v => v.total)), count, `${said}: the graph`)
  assert.ok(volume.every(v => v.total === total(bands.map(b => v[b.key])) && v.total >= 0), `${said}: the bands`)
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length, `${said}: a row twice`)
  // Every row is one the graph has: at a place it counted something like it.
  const left = volume.map(v => ({ ...v }))
  let before = Infinity
  for (const r of rows) {
    const t = r.time.getTime()
    assert.ok(t <= before, `${said}: not newest first`)
    before = t
    assert.ok(t >= win.start * 1000 && t < Math.min(win.end, win.nowSec) * 1000, `${said}: a row outside the range`)
    assert.ok(applyChipsToLog(r, chips, getValue), `${said}: a row the query does not ask for`)
    assert.ok(--left[bucketIndexOf(win, t)][bandOf(r)] >= 0, `${said}: a row the graph has no room for`)
  }
  return rows
}

for (const [value, win] of Object.entries(RANGES)) {
  for (const [who, state] of Object.entries({
    everyone: EVERYONE,
    'a release and two filters': { sv: '4.2.8', filters: [{ field: 'device_model', operator: '=', values: ['Pixel 8'] }, { field: 'countryCode', operator: '!=', values: ['US'] }] },
  })) {
    const scope = mobileScope(state)
    const open = (filters, count, said) => landsOn(win, tracesFilters(filters, state), count, said)

    test(`${value}, ${who}: a failed-request row opens exactly its requests, however they are grouped`, () => {
      for (const by of ['status', 'path', 'kind']) {
        for (const g of mobileErrorGroupsForWindow(win, scope, by).groups) open(errorGroupFilters(g, by), g.count, `${by} ${g.id}`)
      }
    })

    test(`${value}, ${who}: an endpoint and a path open exactly their requests`, () => {
      for (const row of mobileExternalForWindow(win, scope).rows) {
        open(requestFilters(row), row.requests, row.endpoint)
        for (const path of row.paths) open(requestFilters(path), path.requests, path.id)
      }
    })

    test(`${value}, ${who}: a crash location and an ANR open exactly their records`, () => {
      for (const { location, count } of mobileCrashesForWindow(win, scope).rows) open([{ field: 'crash_location', op: 'eq', value: location }], count, location)
      for (const { description, count } of mobileAnrsForWindow(win, scope).rows) open([{ field: 'description', op: 'eq', value: description }], count, description)
    })

    test(`${value}, ${who}: a device, an OS and a release open their events, and the rail narrows them to its figures`, () => {
      for (const dim of ['device', 'os', 'release']) {
        for (const r of mobileGroupsForWindow(win, scope, dim).rows) {
          const filters = tracesFilters(phoneFilters(dim, r.phone), state)
          const ticked = (count, ...types) => landsOn(win, filters, count, `${r.value} ${types}`, { eventType: new Set(types) })
          landsOn(win, filters, exactFor(win, chipsOf(filters)).total, r.value)
          ticked(r.requests, 'MobileRequest', 'MobileRequestError')
          ticked(r.failed, 'MobileRequestError')
          ticked(r.crashes, 'MobileCrash')
          landsOn(win, filters, r.launches, `${r.value} sessions`, { 'cube.eventType': new Set(['MobileSession']) })
        }
      }
    })
  }

  test(`${value}: a question everything answers yes to is the graph as it stands`, () => {
    const everyone = exactFor(win, [{ field: 'os_name', op: 'in', value: ['iOS', 'Android'] }])
    const whole = MOBILE_TRACES_SOURCE.volumeForWindow(win)
    for (const { key } of bands) assert.deepEqual(everyone.volume.map(v => v[key]), whole.map(v => v[key]), key)
  })
}

test('a crash\'s session is all there, the crash among its events', () => {
  const win = windowOf('1h')
  const [e] = mobileFatalEvents(win, 'crash')
  const { row, session } = mobileFatalSample(e.id)
  // As it is come to: from its row, in the list of crashes like it.
  assert.ok(exactFor(win, [{ field: 'crash_location', op: 'eq', value: e.of }]).rows.some(r => r.id === e.id))
  const inRange = session.events.filter(ev => session.startMs + ev.at >= win.start * 1000).length
  const rows = landsOn(win, [{ field: 'session_id', op: 'eq', value: row.tags.session_id }], inRange, 'session')
  assert.ok(rows.some(r => r.id === row.id))
})

test('the rest of a visit can be asked for from any row a link listed, or the page\'s own', () => {
  const win = windowOf('1h')
  const listed = exactFor(win, [{ field: 'statusCode', op: 'eq', value: '503' }]).rows
  for (const r of [listed[0], listed.at(-1), mobileRowsForWindow(win)[40]]) {
    const { rows, total: n } = exactFor(win, [{ field: 'session_id', op: 'eq', value: r.tags.session_id }])
    assert.equal(n, rows.length)
    assert.ok(rows.some(x => x.id === r.id) && rows.length > 1, r.id)
  }
  assert.equal(exactFor(win, [{ field: 'session_id', op: 'eq', value: 'feedfacefeedface' }]).total, 0)
})

const is = (field, value, op = 'eq', connector = 'AND') => ({ field, op, value, connector })
// What each record has of its own takes a second to look for among them all, so
// the sweeps try a few of these and all of the rest.
const MEASURED = new Set(['duration', 'responseTime', 'bytesSent', 'bytesReceived', 'interactionDuration', 'last_interaction', 'timeSinceLoad'])
/** Every value a list's records have, each once, with a record that has it. */
function valuesOf(rows, measured = 2) {
  const seen = new Map()
  const tried = {}
  for (const row of rows) for (const [field, value] of Object.entries(row.tags)) {
    const key = `${field}=${value}`
    if (value == null || value === '' || seen.has(key)) continue
    if (MEASURED.has(field) && (tried[field] = (tried[field] ?? 0) + 1) > measured) continue
    seen.set(key, { row, chip: is(field, String(value)), key })
  }
  return [...seen.values()]
}

for (const value of ['5m', '1h', 'twenty minutes, three hours ago']) {
  test(`${value}: every record the page lists is still there when narrowed to any value of its own`, () => {
    const win = RANGES[value]
    const own = mobileRowsForWindow(win)
    const everything = exactFor(win, []).total
    for (const { row, chip, key } of valuesOf(own, 1)) {
      const { rows, total: n } = exactFor(win, [chip])
      const mine = own.filter(r => String(getValue(r, chip.field)) === chip.value)
      assert.ok(mine.includes(row) && mine.every(r => rows.some(x => x.id === r.id)), `${key}: the list lost it`)
      assert.ok(n >= rows.length && n <= everything, `${key}: ${n} events with ${rows.length} listed`)
    }
  })
}

test('every link\'s list narrows to any value of a record in it, and widens again without it', () => {
  const win = windowOf('1h')
  const state = { sv: '4.2.8', filters: [] }
  const scope = mobileScope(state)
  const [api] = mobileExternalForWindow(win, scope).rows
  const [group] = mobileErrorGroupsForWindow(win, scope, 'kind').groups
  for (const [i, link] of [
    requestFilters(api.paths.find(p => p.path === '/v1/payments')), errorGroupFilters(group, 'kind'),
    phoneFilters('device', mobileGroupsForWindow(win, scope, 'device').rows[0].phone),
    [is('crash_location', mobileCrashesForWindow(win, scope).rows[0].location)],
    [is('description', mobileAnrsForWindow(win, scope).rows[0].description)],
  ].entries()) {
    const base = chipsOf(tracesFilters(link, state))
    const from = exactFor(win, base)
    for (const { row, chip, key } of valuesOf([from.rows[3] ?? from.rows[0], from.rows.at(-1)], i ? 0 : 1)) {
      const said = `${link.map(f => f.value)}, ${key}`
      const { rows, total: n, volume } = exactFor(win, [...base, chip])
      assert.ok(rows.some(r => r.id === row.id), `${said}: the list lost it`)
      assert.ok(n >= rows.length && n <= from.total, `${said}: ${n} of ${from.total}`)
      assert.equal(total(volume.map(v => v.total)), n, `${said}: the graph`)
      // The link's own filters taken off, last first, down to the value alone.
      base.reduceRight((least, _, k) => {
        const next = exactFor(win, chipsOf([...base.slice(0, k), chip])).total
        assert.ok(next >= least, `${said}: ${least} with ${base[k].field}, ${next} without it`)
        return next
      }, n)
    }
  }
})

test('a filter and its opposite are no more than everything, and a second one never adds', () => {
  const win = windowOf('1h')
  const everything = exactFor(win, []).total
  const row = mobileRowsForWindow(win).find(r => r.tags.requestPath)
  for (const field of ['span_id', 'device_id', 'requestPath', 'device_model', 'eventType']) {
    const value = row.tags[field]
    const [ins, outs] = [exactFor(win, [is(field, value)]), exactFor(win, [is(field, value, 'neq')])]
    assert.ok(!outs.rows.some(r => String(getValue(r, field)) === value), field)
    assert.ok(outs.total < everything && ins.total + outs.total <= everything, `${field}: ${ins.total} and ${outs.total} of ${everything}`)
  }
  for (const more of [is('duration', '1000', 'gt'), is('requestPath', 'pay', 'contains'), is('span_name', '/v1/', 'regex'), is('trace_id', '', 'exists')]) {
    const [less, all] = [exactFor(win, [is('statusCode', '503'), more]), exactFor(win, [more])]
    assert.ok(less.total <= Math.min(all.total, exactFor(win, [is('statusCode', '503')]).total), more.field)
    assert.ok(less.rows.every(r => all.rows.length < 50 || applyChipsToLog(r, [more], getValue)))
  }
})

test('the whole set is the graph, and the page lists its own rows out of it', () => {
  const win = windowOf('1h')
  const { rows, total: n, volume, extra } = exactFor(win, [])
  assert.deepEqual(volume, MOBILE_TRACES_SOURCE.volumeForWindow(win))
  assert.equal(n, total(volume.map(v => v.total)))
  assert.deepEqual([rows.map(r => r.id), extra], [mobileRowsForWindow(win).map(r => r.id), []])
})

test('any query is counted, not only the ones a link asks', () => {
  const win = windowOf('1h')
  const pay = is('requestPath', '/v1/payments')
  const count = (...chips) => exactFor(win, chips).total
  const paid = count(pay)
  assert.equal(count({ kind: 'group', children: [pay] }), paid)
  assert.equal(count(is('requestPath', 'v1/payments', 'contains')) >= paid, true)
  assert.equal(count(pay, is('requestPath', '/v1/orders', 'eq', 'OR')), paid + count(is('requestPath', '/v1/orders')))
  const slow = count(pay, is('duration', String(1000 * 1e6), 'gt'))
  assert.ok(slow > 0 && slow < paid, `${slow} of ${paid} took over a second`)
  // Nothing matching is an answer too.
  assert.equal(count(is('requestPath', '/no/such/path')), 0)
  assert.deepEqual(exactFor(win, [is('crash_location', 'Nope.swift line 1')]).rows, [])
  const ahead = resolveWindow({ kind: 'absolute', from: Date.now() + 86_400_000, to: Date.now() + 90_000_000 })
  assert.equal(exactFor(ahead, [pay]), null)
})

test('an id is found by whoever asks, with nothing listed before it: an address in a new tab', () => {
  // The rows come from the Mobile page, so nothing here has listed them.
  const win = windowOf('3h')
  const { trail } = mobileFatalSample(mobileFatalEvents(win, 'crash')[1].id)
  const inRange = trail.map(t => t.row).filter(r => r.time.getTime() >= win.start * 1000)
  assert.ok(inRange.length > 2)
  for (const row of inRange) {
    for (const field of ['span_id', 'session_id', 'device_id', 'trace_id'].filter(f => row.tags[f])) {
      assert.ok(exactFor(win, [is(field, row.tags[field])]).rows.some(r => r.id === row.id), `${row.tags.eventType} by ${field}`)
    }
    // A moment can be another event's too.
    if (row.tags.timestamp) assert.ok(exactFor(win, [is('timestamp', row.tags.timestamp)]).total > 0, `${row.tags.eventType} by its moment`)
  }
  // A tab opened later in its minute has the last seconds past the end of the
  // range, as this range does.
  const now = BASE_TIME.getTime()
  const late = resolveWindow({ kind: 'absolute', from: now - 60 * min, to: now - 45_000 })
  const newest = exactFor(windowOf('5m'), [is('requestPath', '/v1/payments')]).rows.filter(r => r.time.getTime() >= late.end * 1000)
  assert.ok(newest.length > 0)
  for (const row of newest) {
    for (const field of ['span_id', 'session_id', 'trace_id']) {
      const found = exactFor(late, [is(field, row.tags[field])])
      assert.ok(found.rows.some(r => r.id === row.id), `${field}, after the end`)
      assert.equal(total(found.volume.map(v => v.total)), found.total)
    }
  }
})

test('the crash and the freeze the page always lists are ones Mobile counts', () => {
  for (const value of ['1h', '24h']) {
    const win = windowOf(value)
    for (const [kind, type] of [['crash', 'MobileCrash'], ['anr', 'ANR']]) {
      const ids = new Set(mobileFatalEvents(win, kind).map(e => e.id))
      const own = mobileRowsForWindow(win).filter(r => r.tags.eventType === type)
      assert.ok(own.length > 0 && own.every(r => ids.has(r.id)), `${value} ${kind}`)
    }
  }
})

test('a visit was listed whole, so each value read off it still finds something once the visit is let go of', () => {
  const win = windowOf('5m')
  const [row] = exactFor(win, [is('statusCode', '503')]).extra
  const visit = exactFor(win, [is('session_id', row.tags.session_id)]).rows
  assert.ok(visit.length > 5)
  let own = 0
  for (const { tags } of visit) for (const field of ['timestamp', 'duration', 'span_name']) {
    if (!tags[field]) continue
    const found = exactFor(win, [is(field, tags[field])])
    assert.ok(found.total > 0 && found.rows.length > 0, `${tags.span_name}, ${field}`)
    if (found.total === 1) own++
  }
  assert.ok(own > 0)
})

test('the failed request before a crash opens as a trace', () => {
  const win = windowOf('24h')
  let opened = 0
  for (const e of mobileFatalEvents(win, 'crash').slice(0, 60)) {
    for (const { ev, row } of mobileFatalSample(e.id).trail) {
      if (ev.kind !== 'request') continue
      const found = mobileRecordForTraceId(row.traceId)
      assert.equal(found?.id, row.id)
      assert.equal(found.tags.requestPath, ev.target.path)
      opened++
    }
  }
  assert.ok(opened > 0)
})

test('a sample is one real event, the one its row counted, or nothing', () => {
  const win = windowOf('24h')
  for (const kind of ['crash', 'anr']) {
    for (const e of mobileFatalEvents(win, kind).slice(0, 40)) {
      const s = mobileFatalSample(e.id)
      assert.equal(s.kind, kind)
      assert.equal(s.row.id, e.id)
      assert.equal(Math.floor(s.tMs / 1000), Math.floor(e.tMs / 1000))
      assert.equal(kind === 'crash' ? s.row.tags.crash_location : s.row.tags.description, e.of)
      assert.equal(s.trail.at(-1).row.id, e.id)
    }
  }
  for (const id of [null, '', 'mob_x', 'mob_1_1_0', 'mob_zzzzzzzzzzzzzzz_1_1', 'mob_1_zzzzzz_0', '../x']) assert.equal(mobileFatalSample(id), null, String(id))
})

test('the added rows are Mobile Traces\' own kind: the same fields, ids that cannot clash', () => {
  const win = windowOf('1h')
  const own = mobileRowsForWindow(win)
  const added = MOBILE_TRACES_SOURCE.extraRowsFor(win, [is('statusCode', '503')])
  assert.deepEqual(Object.keys(added[0]).sort(), Object.keys(own[0]).sort())
  assert.equal(new Set([...own, ...added].map(r => r.id)).size, own.length + added.length)
})

test('the page and its samples do not import what imports them', () => {
  assert.doesNotMatch(readFileSync('src/data/mobile.js', 'utf8'), /from '[^']*explorerSources'/)
  const text = readFileSync('src/data/mobileSamples.js', 'utf8')
  const imported = [...text.matchAll(/from '([^']+)'/g)].map(m => m[1])
  assert.ok(imported.length > 0)
  assert.deepEqual(imported.filter(p => /explorerSources|mobileTraceFields|data\/mobile$/.test(p)), [])
})
