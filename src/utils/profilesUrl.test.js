// The Profiles pages' URLs. The list's is the hard one: production writes the
// whole filter as one LogsQL query, in forms the query bar here does not read,
// so a link is translated on the way in and written back in production's words.
// What it is translated to has to pick the rows the link meant, and the address
// written back has to parse to itself, or the page would correct it for ever.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyChipsToLog } from '@/components/QueryBuilder'
import {
  fromProductionQuery, profilesQuery, parseProfilesSearch, profilesSearch, profilesUrl, profilesOfUrl,
  parseProfileSearch, profileSearch, profilePageUrl, profileWith, captureSearch,
  parseProfileDiffSearch, profileDiffSearch, profileDiffUrl,
  PROFILE_SORTS, PROFILE_VIEWS, FLAME_VIEWS, FLAME_COLORS, GROUP_BYS, NO_ENDPOINT,
} from './profilesUrl.js'

const ID = '1791403390990000000:8f2c1a90be44d713'
const HEAD = '1791403690990000000:1b7d'
const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736'

// A few profiles, enough for each example below to keep some and leave some.
const ROWS = [
  { service: 'payment-service', 'profile.type': 'cpu', 'profile.runtime': 'jvm', 'host.name': 'ip-10-0-142-133', trace_id: TRACE, 'profile.pprof_size': 9000, version: 'v1.135.7' },
  { service: 'payment-service', 'profile.type': 'heap', 'profile.runtime': 'jvm', 'host.name': 'ip-10-0-142-133', 'profile.pprof_size': 4000, version: 'v1.135.7' },
  { service: 'analytics-service', 'profile.type': 'cpu', 'profile.runtime': 'python', 'host.name': 'ip-10-0-129-151', trace_id: TRACE, 'profile.pprof_size': 6000, version: 'v2' },
  { service: 'search-service', 'profile.type': 'goroutine', 'profile.runtime': 'go', 'host.name': 'ip-10-0-7-41', 'profile.pprof_size': 100, version: 'v3' },
]
const get = (row, field) => (field === '_msg' ? `${row.service} ${row['profile.type']} ${row['profile.runtime']}` : row[field])
const found = q => {
  const { filters, chips, error } = fromProductionQuery(q)
  assert.equal(error, null, q)
  return ROWS.map((r, i) => i).filter(i =>
    Object.entries(filters).every(([field, set]) => set.has(String(ROWS[i][field] ?? '')))
    && (!chips.length || applyChipsToLog(ROWS[i], chips, get)))
}

// ---------- The query, in ----------

test('production\'s queries find the profiles they found there', () => {
  for (const [query, rows] of [
    ['*', [0, 1, 2, 3]],
    ['', [0, 1, 2, 3]],
    ['profile.type:="cpu"', [0, 2]],
    ['profile.type:in("cpu","heap")', [0, 1, 2]],
    ['NOT profile.type:in("cpu","heap")', [3]],
    ['NOT profile.type:="cpu"', [1, 3]],
    ['profile.type:!="cpu"', [1, 3]],
    ['trace_id:*', [0, 2]],
    ['cpu', [0, 2]],
    ['analytics-service', [2]],
    ['payment', [0, 1]],
    ['alytic', [2]],
    ['"payment-service heap"', [1]],
    ['service:analytics*', [2]],
    ['(profile.type:="cpu" OR profile.type:="heap") version:="v1.135.7"', [0, 1]],
    ['profile.pprof_size:>5000', [0, 2]],
    ['host.name:~"41$"', [3]],
    ['NOT host.name:~"41$" cpu', [0, 2]],
    ['{service="payment-service"} profile.type:="heap"', [1]],
    ['service:="payment-service" AND NOT profile.type:in ( "heap" , "lock_time" )', [0]],
  ]) assert.deepEqual(found(query), rows, query)
})

test('conditions on a rail field become its ticks, the rest stay in the bar', () => {
  const { filters, chips } = fromProductionQuery('version:="v2" service:="analytics-service" AND profile.type:in("cpu","heap") cpu')
  assert.deepEqual(filters, { service: new Set(['analytics-service']), 'profile.type': new Set(['cpu', 'heap']) })
  assert.deepEqual(chips, [{ field: 'version', op: 'eq', value: 'v2' }, { connector: 'AND', field: '_msg', op: 'contains', value: 'cpu' }])
})

test('a tick is made only where it says the same as the condition', () => {
  // Under an OR it is one of two ways to match, not a filter of its own.
  assert.deepEqual(fromProductionQuery('service:="a" OR profile.type:="cpu"').filters, {})
  assert.deepEqual(fromProductionQuery('(service:="a" OR profile.type:="cpu") version:="v2"').filters, {})
  // Two conditions on one field mean both; two ticks would mean either.
  const twice = fromProductionQuery('profile.type:="cpu" profile.type:="heap"')
  assert.deepEqual(twice.filters, { 'profile.type': new Set(['cpu']) })
  assert.deepEqual(twice.chips, [{ field: 'profile.type', op: 'eq', value: 'heap' }])
  assert.deepEqual(found('profile.type:="cpu" profile.type:="heap"'), [])
  // Without one, `f:=""` asks for rows that have no such field.
  assert.deepEqual(fromProductionQuery('host.name:=""').filters, {})
})

test('a value that looks like a query is left alone', () => {
  for (const value of ['NOT a:in("b")', 'a:in(b)', '(x', 'cpu', 'a | b', '{y', 'back\\slash "quoted"']) {
    const query = profilesQuery({ filters: { service: [value] }, chips: [{ field: 'version', op: 'in', value: [value, 'z'] }] })
    const { filters, chips, error } = fromProductionQuery(query)
    assert.equal(error, null, query)
    assert.deepEqual(filters.service, new Set([value]), query)
    assert.deepEqual(chips, [{ field: 'version', op: 'in', value: [value, 'z'] }], query)
  }
})

test('a query this app cannot read filters nothing and says why', () => {
  for (const q of ['service:="a', 'NOT cpu', '(service:="a"', 'service:', 'NOT (service:="a" OR cpu)']) {
    const r = fromProductionQuery(q)
    assert.deepEqual([r.filters, r.chips], [{}, []], q)
    assert.ok(r.error, q)
  }
  assert.equal(fromProductionQuery('service:="a" | stats count()').error, 'Profiles has no pipe stages.')
  assert.equal(parseProfilesSearch('?query=NOT+cpu').error, fromProductionQuery('NOT cpu').error)
})

// ---------- The query, out ----------

test('ticks are written in the rail\'s order, as production writes them, then the bar', () => {
  const filters = { 'profile.type': new Set(['cpu', 'heap']), service: new Set(['payment-service']), 'host.name': new Set() }
  assert.equal(profilesQuery({ filters }), 'service:="payment-service" profile.type:in("cpu","heap")')
  assert.equal(profilesQuery({ filters, chips: [{ field: 'version', op: 'eq', value: 'v2' }] }),
    'service:="payment-service" profile.type:in("cpu","heap") version:=v2')
  assert.equal(profilesQuery(), '')
  assert.equal(profilesQuery({ filters: {}, chips: [] }), '')
})

test('an OR in the bar is bracketed beside a tick, so the tick still holds for both sides', () => {
  const chips = [{ field: 'version', op: 'eq', value: 'v2' }, { connector: 'OR', field: 'version', op: 'eq', value: 'v3' }]
  assert.equal(profilesQuery({ chips }), 'version:=v2 OR version:=v3')
  const both = profilesQuery({ filters: { 'profile.type': ['cpu'] }, chips })
  assert.equal(both, 'profile.type:="cpu" (version:=v2 OR version:=v3)')
  assert.deepEqual(found(both), [2])
})

test('a service condition in the bar never opens a stream selector after a tick', () => {
  const query = profilesQuery({ filters: { 'profile.type': ['cpu'] }, chips: [{ field: 'service', op: 'neq', value: 'payment-service' }] })
  assert.equal(query, 'profile.type:="cpu" service!=payment-service')
  assert.deepEqual(found(query), [2])
})

// ---------- The list ----------

test('a bare list is every profile, newest first', () => {
  const bare = { filters: {}, chips: [], sort: { key: 'time', dir: 'desc' }, time: null, error: null }
  assert.deepEqual(parseProfilesSearch(''), bare)
  assert.deepEqual(parseProfilesSearch('?query=*&env=UNSET&account=1&refresh=1791403390990'), bare)
  assert.equal(profilesSearch(), '')
  assert.equal(profilesUrl(bare), '/profiles')
})

test('a printed address parses to itself', () => {
  for (const query of [
    'service:="payment-service"', 'profile.type:in("cpu","heap")', 'NOT profile.type:in("cpu","heap")', 'NOT profile.type:="cpu"',
    'trace_id:*', 'cpu', 'cpu*', 'analytics-service', 'service:analytics*', 'profile.pprof_size:>5000', 'host.name:~"v41zx$"',
    '(profile.type:="cpu" OR profile.type:="heap") version:="v1.135.7"', 'profile.type:="cpu" OR profile.type:="heap"',
    'version:="v2" service:="a"', 'service!="b" service:="a"', '{service="a"} cpu', 'service:="a" service:="b"',
    'service:="a" (cpu OR heap)', '(cpu OR heap) service:="a"', 'version:="it\'s 100% + 1"',
  ]) {
    const url = profilesSearch(parseProfilesSearch(`?query=${encodeURIComponent(query)}`))
    assert.equal(profilesSearch(parseProfilesSearch(url)), url, `${query} → ${url}`)
    assert.equal(parseProfilesSearch(url).error, null, url)
  }
})

test('a condition in the bar and its tick after a reload are one address', () => {
  const chips = [{ field: 'version', op: 'neq', value: 'v2' }, { connector: 'AND', field: 'service', op: 'eq', value: 'payment-service' }]
  const url = profilesSearch({ filters: {}, chips })
  const back = parseProfilesSearch(url)
  assert.deepEqual(back.filters, { service: new Set(['payment-service']) })
  assert.equal(profilesSearch(back), url)
})

test('the keys older links used are read as the query, and not written again', () => {
  const s = parseProfilesSearch(`?services=payment-service&profile_types=cpu,heap&runtimes=jvm&trace_id=${TRACE}&time=24h`)
  assert.deepEqual(s.filters, { service: new Set(['payment-service']), 'profile.runtime': new Set(['jvm']), 'profile.type': new Set(['cpu', 'heap']) })
  assert.deepEqual(s.chips, [{ field: 'trace_id', op: 'eq', value: TRACE }])
  assert.equal(s.time, '24h')
  const url = profilesSearch(s)
  assert.equal(new URLSearchParams(url).get('query'), `service:="payment-service" profile.runtime:="jvm" profile.type:in("cpu","heap") trace_id:=${TRACE}`)
  assert.deepEqual([...new URLSearchParams(url).keys()], ['query'])
  assert.deepEqual(parseProfilesSearch('?trace_id=a,b').chips, [{ field: 'trace_id', op: 'in', value: ['a', 'b'] }])
  // Beside a query they narrow it, an OR in it included.
  const both = parseProfilesSearch(`?query=${encodeURIComponent('version:=v2 OR version:=v3')}&services=a`)
  assert.equal(profilesQuery(both), 'service:="a" (version:=v2 OR version:=v3)')
})

test('sort: a key, turned round by a dash, newest first left out', () => {
  for (const key of PROFILE_SORTS) for (const dir of ['desc', 'asc']) {
    const url = profilesSearch({ sort: { key, dir } })
    assert.equal(url, key === 'time' && dir === 'desc' ? '' : `?sort=${dir === 'asc' ? '-' : ''}${key}`)
    assert.deepEqual(parseProfilesSearch(url).sort, { key, dir })
  }
  for (const bad of ['', '-', 'toString', '--total', 'Total']) assert.deepEqual(parseProfilesSearch(`?sort=${bad}`).sort, { key: 'time', dir: 'desc' }, bad)
  assert.equal(profilesSearch({ sort: { key: 'toString', dir: 'asc' } }), '')
})

test('a link from another page is the list, filtered', () => {
  const query = url => new URL(url, 'http://x').searchParams.get('query')
  assert.equal(query(profilesOfUrl({ service: 'payment-service' })), 'service:="payment-service"')
  assert.equal(query(profilesOfUrl({ service: 'payment-service', host: 'ip-10-0-142-133', type: 'cpu' })),
    'service:="payment-service" profile.type:="cpu" host.name:="ip-10-0-142-133"')
  assert.equal(profilesOfUrl(), '/profiles')
})

// ---------- One profile ----------

const TYPES = ['cpu', 'alloc_space']
const PROFILE = {
  sample_type: '', view: 'flame', function_search: '', flame_view: 'full', flame_color: 'library',
  group_by: 'method', endpoint: [], focus: '', zoom: '', trace_id: '',
}

test('a bare profile, and a production one with values this page does not have', () => {
  assert.deepEqual(parseProfileSearch('', TYPES), PROFILE)
  assert.equal(profileSearch(PROFILE, TYPES), '')
  assert.deepEqual(parseProfileSearch('?view=jvm-health&env=UNSET&account=1&refresh=1&sample_type=cpu', TYPES), PROFILE)
  for (const bad of ['constructor', 'toString', '', 'Top']) {
    assert.deepEqual(parseProfileSearch(`?view=${bad}&sample_type=${bad}&flame_view=${bad}&flame_color=${bad}&group_by=${bad}&zoom=${bad}&trace_id=${bad}`, TYPES), PROFILE, bad)
  }
})

test('every key of a profile round-trips', () => {
  const s = {
    sample_type: 'alloc_space', view: 'sandwich', function_search: '^io\\.netty|a+b (c)', flame_view: 'only-my-code', flame_color: 'heatmap',
    group_by: 'package', endpoint: ['POST /v1/payments', NO_ENDPOINT], focus: 'com.cubedemo.Pay$1.run', zoom: '0a1b2c3d', trace_id: TRACE,
  }
  const url = profileSearch(s, TYPES)
  assert.deepEqual(parseProfileSearch(url, TYPES), s)
  assert.equal(profileSearch(parseProfileSearch(url, TYPES), TYPES), url)
  assert.deepEqual([...new URLSearchParams(url).keys()], Object.keys(PROFILE), 'in one order')
  for (const [key, list] of [['view', PROFILE_VIEWS], ['flame_view', FLAME_VIEWS], ['flame_color', FLAME_COLORS], ['group_by', GROUP_BYS]]) {
    for (const value of list) {
      const one = profileSearch({ ...PROFILE, [key]: value })
      assert.equal(one, value === list[0] ? '' : `?${key}=${value}`)
      assert.equal(parseProfileSearch(one)[key], value)
    }
  }
})

test('a zoom and a trace are ids, or nothing', () => {
  assert.equal(parseProfileSearch('?zoom=0A1B2C3D').zoom, '0a1b2c3d')
  for (const bad of ['0a1b2c3', '0a1b2c3d4', 'zzzzzzzz']) assert.equal(parseProfileSearch(`?zoom=${bad}`).zoom, '', bad)
  assert.equal(parseProfileSearch(`?trace_id=${TRACE}0`).trace_id, '')
  assert.equal(profilePageUrl(ID, { trace_id: TRACE }), `/profiles/${ID}?trace_id=${TRACE}`)
  assert.equal(profilePageUrl(ID), `/profiles/${ID}`)
})

test('what draws another tree lets go of the zoomed frame', () => {
  const zoomed = { ...PROFILE, zoom: '0a1b2c3d', focus: 'f' }
  assert.equal(profileWith(zoomed, { group_by: 'class' }).zoom, '')
  assert.equal(profileWith(zoomed, { sample_type: 'alloc_space' }).zoom, '')
  assert.equal(profileWith(zoomed, { endpoint: ['a'] }).zoom, '')
  assert.deepEqual(profileWith(zoomed, { flame_color: 'heatmap' }), { ...zoomed, flame_color: 'heatmap' })
  assert.equal(profileWith(zoomed, { zoom: '11111111' }).zoom, '11111111')
})

test('to another capture goes how it was looked at, not what was looked at', () => {
  const s = {
    sample_type: 'alloc_space', view: 'top', flame_view: 'libraries', flame_color: 'function', group_by: 'class',
    function_search: 'netty', endpoint: ['a'], focus: 'f', zoom: '0a1b2c3d', trace_id: TRACE,
  }
  assert.equal(captureSearch(s), '?sample_type=alloc_space&view=top&flame_view=libraries&flame_color=function&group_by=class')
  assert.equal(captureSearch(PROFILE), '')
  assert.equal(captureSearch(), '')
})

// ---------- Two compared ----------

test('a comparison names its two profiles, colons and all', () => {
  assert.equal(profileDiffUrl(ID, HEAD), `/profiles/diff?baseline=${ID}&head=${HEAD}`)
  const s = { baseline: ID, head: HEAD, sample_type: 'alloc_space', function_search: 'netty', zoom: '0a1b2c3d', group_by: 'class', per: 'request' }
  const url = profileDiffUrl(ID, HEAD, s)
  assert.deepEqual(parseProfileDiffSearch(url.split('?')[1], TYPES), s)
  assert.equal(profileDiffSearch(parseProfileDiffSearch(url.split('?')[1], TYPES), TYPES), `?${url.split('?')[1]}`)
  assert.equal(profileDiffUrl(HEAD, ID, s).includes(`baseline=${HEAD}&head=${ID}`), true, 'Swap: the ids given win over the state\'s')
})

test('a comparison with nothing picked, and values it does not have', () => {
  const bare = { baseline: '', head: '', sample_type: '', function_search: '', zoom: '', group_by: 'method', per: '' }
  assert.deepEqual(parseProfileDiffSearch(''), bare)
  assert.deepEqual(parseProfileDiffSearch('?per=minute&group_by=toString&zoom=1&sample_type=constructor&view=top&env=UNSET', TYPES), bare)
  assert.equal(profileDiffSearch(bare), '')
})
