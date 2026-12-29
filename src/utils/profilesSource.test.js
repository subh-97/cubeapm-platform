// The Profiles list as a dataset of the explorer: that it answers everything
// the page asks of a source, and that no question makes it work out the trace
// of every capture unless the answer needs it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyChipsToLog, opSetFor } from '@/components/QueryBuilder'
import { sortInUse } from '@/components/explorer/tableSort'
import { PROFILE_TYPES, knownTraceId, profileRowsForWindow, traceIdOf } from '@/data/profiles'
import { endpointModel, requestHost, requestSample } from '@/data/requestLatency'
import { BASE_TIME, REFERENCE_WINDOW, resolveWindow } from '@/data/timeWindow'
import { MOBILE_TRACES_SOURCE, TRACES_SOURCE, sortRows } from '@/utils/explorerSources'
import { PROFILE_RAIL_FIELDS, fromProductionQuery, profilesSearch } from '@/utils/profilesUrl'
import { tryParseConditions } from '@/utils/rawQuery'
import { PROFILES_SOURCE as source, asksPartOfTrace, fromTableSort, toTableSort } from './profilesSource'

const rows = profileRowsForWindow(REFERENCE_WINDOW)
const chip = (field, op, value) => ({ field, op, value })
// As TracesView applies a query: the source first, then each row.
const matched = (win, chips) => {
  assert.equal(source.extraRowsFor(win, chips), null, 'it adds no rows')
  return source.rowsForWindow(win).filter(r => applyChipsToLog(r, chips, source.getValue))
}
const unknownIn = win => profileRowsForWindow(win).filter(r => knownTraceId(r) === null).length
// A window nobody has looked at: its captures' traces are not worked out yet.
let shift = 0
const freshWindow = (hours) => {
  shift += 40
  const to = REFERENCE_WINDOW.end * 1000 - shift * 3600e3
  return resolveWindow({ kind: 'absolute', from: to - hours * 3600e3, to })
}

test('it has every key the explorer asks every source for', () => {
  // What only Mobile Traces has: a reason for no alerts, and a count of its own.
  const keys = Object.keys(MOBILE_TRACES_SOURCE).filter(k => !['alertUnavailable', 'exactFor'].includes(k))
  for (const key of keys) assert.ok(key in source, key)
  assert.deepEqual(source.features, { pipes: false, live: false, alert: false, autoRefresh: true })
  for (const key of ['exploreDatasource', 'traceDatasource', 'mergeExtraRows']) assert.equal(source[key], null)
  assert.deepEqual(source.bands.map(b => b.key), Object.keys(PROFILE_TYPES))
  assert.ok(source.bands.every(b => /^#/.test(b.color) && !b.status), 'a type is a kind, not a severity')
  assert.ok(rows.every(r => source.bands.some(b => b.key === source.bandOf(r))))
})

test('the rail: production\'s five groups, largest first, over the window\'s rows', () => {
  const facets = source.buildFacets(rows)
  assert.deepEqual(source.facetFieldsFor(facets), PROFILE_RAIL_FIELDS)
  assert.deepEqual(facets.service[0], { value: 'payment-service', count: 136 })
  for (const field of PROFILE_RAIL_FIELDS) {
    assert.equal(facets[field].reduce((s, o) => s + o.count, 0), rows.length)
    facets[field].forEach((o, i) => { if (i) assert.ok(facets[field][i - 1].count >= o.count) })
  }
})

test('the table opens on ten columns, and the picker offers what else a row has', () => {
  const columns = source.columnsFor(source.defaultActiveFields)
  assert.deepEqual(columns.map(c => c.key), [
    'service', 'profile.type', 'host.name', 'profile.value', 'change', 'sample_count', 'trace_id', 'profile.runtime', 'profile.pprof_size', 'profile.source',
  ])
  assert.deepEqual(source.columnsFor(new Set(['version', 'service'])).map(c => c.key), ['service', 'version'])
  assert.equal(columns.filter(c => c.grow).length, 1)
})

test('sorting: by change over any rows, by total only within one type', () => {
  const columns = source.columnsFor(source.defaultActiveFields)
  const by = key => sortRows(rows, columns, { key, dir: 'desc' })
  const change = by('change').map(r => r.tags.change)
  assert.ok(change[0] > 50, 'lock wait leads')
  const none = change.indexOf(null)
  assert.ok(none > 0 && change.slice(none).every(v => v === null), 'rows with nothing an hour earlier come last')
  const total = columns.find(c => c.key === 'profile.value')
  assert.equal(total.sortBlocked(rows), 'Pick one profile type to sort by total')
  assert.equal(by('profile.value'), rows, 'left as it was')
  assert.equal(total.sortBlocked(rows.filter(r => r.tags['profile.type'] === 'cpu')), null)
  for (const key of ['total', 'change', 'samples', 'size', 'time']) {
    const sort = { key, dir: 'desc' }
    assert.deepEqual(fromTableSort(toTableSort(sort)), sort)
    if (key !== 'time') assert.ok(columns.find(c => c.key === toTableSort(sort).key).sortBy)
  }
  assert.equal(fromTableSort(null), null)
})

test('a plain word searches what a row says of itself, and not its trace', () => {
  const win = freshWindow(6)
  const before = unknownIn(win)
  assert.ok(before > 0)
  assert.equal(matched(REFERENCE_WINDOW, [chip('_msg', 'word', 'payment-service')]).length, 136)
  assert.equal(matched(REFERENCE_WINDOW, [chip('_msg', 'phrase', 'opentelemetry')]).length, 11)
  matched(win, [chip('_msg', 'word', 'cpu')])
  source.buildFacets(source.rowsForWindow(win))
  assert.equal(unknownIn(win), before, 'no trace was worked out')
})

test('an id finds its capture\'s rows, at once, however wide the range', () => {
  const week = resolveWindow({ kind: 'preset', value: '7d' })
  const list = source.rowsForWindow(week)
  const target = list.filter(r => r.service === 'payment-service' && r.tags['profile.type'] === 'wall_time').at(-500)
  const id = traceIdOf(target.tags.profile)
  const from = performance.now()
  const found = matched(week, [chip('trace_id', 'eq', id)])
  const took = performance.now() - from
  assert.ok(took < 400, `${Math.round(took)} ms`)
  assert.deepEqual(found.map(r => r.tags['profile.type']).sort(), ['cpu', 'wall_time'])
  assert.ok(found.every(r => r.time.getTime() === target.time.getTime() && r.tags['host.name'] === target.tags['host.name']))
  assert.ok(unknownIn(week) > 5000, 'and the others were left alone')
})

test('ids asked for in any form get the rows that reading every id gives', () => {
  const win = freshWindow(5)
  const list = source.rowsForWindow(win)
  const some = list.filter(r => r.service === 'payment-service' && r.tags['profile.type'] === 'cpu')
  const ids = [some[0], some[7], some[19]].map(r => traceIdOf(r.tags.profile))
  const truth = keep => list.filter(r => keep(traceIdOf(r.tags.profile))).map(r => r.id)
  const asked = {
    in: [chip('trace_id', 'in', ids)],
    not_in: [chip('trace_id', 'not_in', ids)],
    neq: [chip('trace_id', 'neq', ids[0])],
    nested: [chip('service', 'exists', ''), { kind: 'group', connector: 'AND', children: [chip('trace_id', 'eq', ids[1]), { ...chip('trace_id', 'eq', ids[2]), connector: 'OR' }] }],
  }
  const answers = Object.fromEntries(Object.entries(asked).map(([k, chips]) => [k, matched(win, chips).map(r => r.id)]))
  assert.deepEqual(answers.in, truth(id => ids.includes(id)))
  assert.deepEqual(answers.not_in, truth(id => id && !ids.includes(id)))
  assert.deepEqual(answers.neq, truth(id => id && id !== ids[0]))
  assert.deepEqual(answers.nested, truth(id => ids.slice(1).includes(id)))
})

test('a named id works out the one capture it can be from', () => {
  const win = freshWindow(3)
  const model = endpointModel('payment-service', 'POST /v1/payments/:id/capture')
  const request = requestSample(model, { start: win.start + 3600, end: win.start + 7200 }, {}, 50)
    .find(r => requestHost(r.traceId) === 'ip-10-0-142-133')
  const before = unknownIn(win)
  source.extraRowsFor(win, [chip('trace_id', 'eq', request.traceId)])
  assert.equal(unknownIn(win), before - 2, 'its CPU and its wall time')
  source.extraRowsFor(win, [chip('trace_id', 'in', ['nonsense', '0'.repeat(32)])])
  assert.equal(unknownIn(win), before - 2)
})

test('having a trace at all needs none worked out', () => {
  const win = freshWindow(4)
  const before = unknownIn(win)
  const carry = matched(win, [chip('trace_id', 'exists', '')])
  assert.ok(carry.length > 0 && carry.every(r => ['cpu', 'wall_time'].includes(r.tags['profile.type'])))
  assert.equal(matched(win, [chip('trace_id', 'empty', '')]).length + carry.length, source.rowsForWindow(win).length)
  assert.equal(unknownIn(win), before)
})

// Working out every id of a week holds the page for most of a second.
test('part of an id is refused: nothing is worked out, and nothing found', () => {
  const week = freshWindow(168)
  const before = unknownIn(week)
  assert.ok(before > 5000)
  const all = source.rowsForWindow(week).length
  const parts = [
    chip('trace_id', 'regex', 'abc'), chip('trace_id', 'regex', '.*'), chip('trace_id', 'nregex', 'abc'), chip('trace_id', 'prefix', 'a'),
    chip('trace_id', 'contains', 'e'), chip('trace_id', 'word', 'abc'), chip('trace_id', 'phrase', 'abc'), chip('trace_id', 'gt', '5'),
  ]
  for (const part of parts) {
    assert.ok(asksPartOfTrace([part]), part.op)
    // The reference hour knows some ids already, and does not offer those.
    for (const win of [week, REFERENCE_WINDOW]) assert.equal(matched(win, [part]).length, 0, `${part.op} ${part.value}`)
  }
  assert.equal(unknownIn(week), before)
  // The rest of the query still answers.
  const orders = source.rowsForWindow(week).filter(r => r.service === 'order-service').length
  assert.equal(matched(week, [chip('service', 'eq', 'order-service'), { ...parts[0], connector: 'OR' }]).length, orders)
  assert.ok(asksPartOfTrace([chip('service', 'exists', ''), { kind: 'group', connector: 'AND', children: [parts[0], { ...parts[1], connector: 'OR' }] }]))
  // And the next query is answered as ever.
  assert.ok(matched(week, [chip('trace_id', 'exists', '')]).length > 0)
  assert.equal(matched(week, []).length, all)
})

test('a whole id is one however it is asked for', () => {
  const win = freshWindow(5)
  const list = source.rowsForWindow(win)
  const id = traceIdOf(list.find(r => r.service === 'payment-service' && r.tags['profile.type'] === 'cpu').tags.profile)
  const mine = list.filter(r => r.tags['profile.type'] !== 'heap' && knownTraceId(r) === id).map(r => r.id)
  assert.equal(mine.length, 2)
  for (const op of ['eq', 'word', 'phrase', 'prefix', 'contains', 'regex']) {
    assert.ok(!asksPartOfTrace([chip('trace_id', op, id)]), op)
    assert.deepEqual(matched(win, [chip('trace_id', op, id)]).map(r => r.id), mine, op)
  }
  assert.deepEqual(matched(win, [chip('trace_id', 'word', id.toUpperCase())]).map(r => r.id), mine)
  // Part of one, asked for exactly, is an id that no profile has.
  assert.ok(!asksPartOfTrace([chip('trace_id', 'eq', 'abc'), chip('trace_id', 'exists', ''), chip('trace_id', 'empty', ''), chip('host.name', 'regex', 'abc')]))
  assert.equal(matched(win, [chip('trace_id', 'eq', id.slice(0, 8))]).length, 0)
})

test('production\'s own queries give production\'s kind of answer', () => {
  const count = (query) => {
    const { filters, chips, error } = fromProductionQuery(query)
    assert.equal(error, null, query)
    return matched(REFERENCE_WINDOW, chips).filter(r => Object.entries(filters).every(([f, set]) => set.has(r.tags[f]))).length
  }
  assert.equal(count('profile.type:in("cpu","heap")'), 122)
  assert.equal(count('NOT profile.type:in("cpu","heap")'), 212)
  assert.equal(count('cpu'), 100)
  assert.ok(count('trace_id:*') > 60)
  assert.equal(count('service:="nobody"'), 0)
})

test('nothing to show: no profiles at all, or none that match', () => {
  const said = (range, total = 0) => source.emptyFor({ filtered: false, total, win: resolveWindow(range) })
  assert.deepEqual(said({ kind: 'preset', value: '1h' }, 9), { title: 'No profiles match these filters', clear: true })
  const none = said({ kind: 'preset', value: '1h' })
  assert.equal(none.title, 'No profiles in this range')
  assert.equal(none.link.label, 'How to set up profiling')
})

test('a range that cannot hold a profile says why, and offers one that can', () => {
  const said = range => source.emptyFor({ filtered: false, total: 0, win: resolveWindow(range) })
  const now = BASE_TIME.getTime()
  const five = { kind: 'preset', value: '5m' }
  assert.equal(profileRowsForWindow(resolveWindow(five)).length, 0, 'the newest started longer ago than that')
  for (const range of [five, { kind: 'absolute', from: now - 4 * 60_000, to: now }, { kind: 'absolute', from: now - 3_600_000, to: now - 3_540_000 }]) {
    const { text, range: offered, link } = said(range)
    assert.match(text, /takes 5 minutes to record and is listed by when it started/)
    assert.equal(link, undefined)
    assert.deepEqual(offered, { kind: 'preset', value: '15m' })
    assert.ok(profileRowsForWindow(resolveWindow(offered)).length > 0, 'which does hold some')
  }
  const old = said({ kind: 'absolute', from: now - 40 * 86_400_000, to: now - 35 * 86_400_000 })
  assert.equal(old.text, 'Profiles are kept for 30 days, and this range ends before that.')
  assert.deepEqual(old.range, { kind: 'preset', value: '15m' })
})

test('the sort in use: none while a total would mix types, and the one asked for once it does not', () => {
  const columns = source.columnsFor(source.defaultActiveFields)
  const total = toTableSort({ key: 'total', dir: 'desc' })
  const cpu = rows.filter(r => r.tags['profile.type'] === 'cpu')
  assert.equal(sortInUse(total, columns, rows), null)
  assert.equal(sortInUse(total, columns, cpu), total)
  assert.equal(sortInUse(total, columns.filter(c => c.key !== 'profile.value'), cpu), null, 'the column is off')
  const size = toTableSort({ key: 'size', dir: 'asc' })
  assert.equal(sortInUse(size, columns, rows), size)
  const oldest = { key: 'time', dir: 'asc' }
  assert.equal(sortInUse(oldest, columns, rows), oldest)
  // So the address says what the rows are in.
  assert.equal(profilesSearch({ filters: {}, chips: [], sort: fromTableSort(sortInUse(total, columns, rows)) }), '')
  assert.equal(profilesSearch({ filters: {}, chips: [], sort: fromTableSort(sortInUse(total, columns, cpu)) }), '?sort=total')
})

test('the search bar reads what production\'s does, here and on no other page', () => {
  assert.equal(source.enterCommitsFreeText, true)
  assert.equal(source.freeTextLead, 'contains')
  assert.equal(source.quotedValues, true)
  for (const other of [TRACES_SOURCE, MOBILE_TRACES_SOURCE]) {
    for (const key of ['enterCommitsFreeText', 'freeTextLead', 'quotedValues', 'translateQuery']) assert.equal(other[key], undefined, `${other.title} ${key}`)
  }
  // Pasted: the queries that could not be, and what they pick.
  const picks = (query) => {
    const parsed = tryParseConditions(source.translateQuery(query))
    assert.ok(parsed.ok, `${query}: ${parsed.error}`)
    return rows.filter(r => applyChipsToLog(r, parsed.chips, source.getValue))
  }
  const types = query => [...new Set(picks(query).map(r => r.tags['profile.type']))].sort()
  assert.deepEqual(types('profile.type:in("cpu","heap")'), ['cpu', 'heap'])
  assert.deepEqual(types('profile.type:="heap"'), ['heap'])
  assert.ok(!types('NOT profile.type:="cpu"').includes('cpu') && types('NOT profile.type:="cpu"').length > 4)
  assert.ok(picks('payment-serv').length > 0 && picks('payment-serv').every(r => r.service === 'payment-service'))
})

test('a trace id is asked for whole, or for there being one', () => {
  const byName = Object.fromEntries(source.fieldCatalog.map(f => [f.field, f]))
  assert.deepEqual(opSetFor('trace_id', byName).map(o => o.op), ['eq', 'exists'])
  // Every other field keeps the set it had, and so does this one elsewhere.
  assert.ok(opSetFor('host.name', byName).length > 5)
  const traces = Object.fromEntries(TRACES_SOURCE.fieldCatalog.map(f => [f.field, f]))
  assert.ok(opSetFor('trace_id', traces).length > 2)
})

test('a row leads to its profile, by a name that says which', () => {
  const [row] = rows.filter(r => r.service === 'payment-service')
  assert.equal(source.rowHref(row), `/profiles/${row.id}`)
  assert.match(source.rowLabel(row), /^payment-service, .+ on ip-10-0-\d+-\d+, \d\d:\d\d:\d\d$/)
})
