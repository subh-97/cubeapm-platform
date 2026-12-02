// The Rules tab's selection and search (docs/alerts/DESIGN.md D3): the URL
// turned into `{ key: Set }` plus the search bar's text and back, old links
// folded onto both, and the rules filtered through them.
//
// The risks: a link that no longer filters after a rewrite, a rail tick that
// clears the search, and a rail that counts one way and filters another
// (checked in alertFilters.test.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWindow } from '@/data/timeWindow'
import { services } from '@/data/services'
import { seededAlerts } from './fixtures.js'
import { parseAlertsSearch, alertsSearch } from '@/utils/alertsUrl'
import {
  selectionFromUrl, selectionToPatch, hasSelection, toggleFilterValue, setTextFilter,
  clearSelection, filterRules, explainNoMatches, quickChipActive, toggleQuickChip,
  QUICK_CHIPS, suggestedRules, searchFromUrl, parseRuleSearch,
} from './rulesQuery.js'

const win = resolveWindow({ kind: 'preset', value: '1h' })
const { rules } = seededAlerts(win)
const plain = sel => Object.fromEntries(Object.entries(sel).map(([k, v]) => [k, [...v].sort()]))

test('new keys, tag keys and text keys read straight off the URL', () => {
  const sel = selectionFromUrl({ facets: { group: ['Payments'], state: ['firing'], 'tag.kind': ['synthetic'], query: ['cube_'] } })
  assert.deepEqual(plain(sel), { group: ['Payments'], state: ['firing'], 'tag.kind': ['synthetic'], query: ['cube_'] })
})

test('old links still filter: the old keys fold onto the new ones, severity read past', () => {
  const sel = selectionFromUrl({
    facets: { status: ['paused'], state: ['critical', 'ok'], notifies: ['Platform team'], suppressed: ['muted'], svc: ['checkout'], severity: ['critical'], alert: ['pay'] },
  })
  assert.deepEqual(plain(sel), {
    enabled: ['off'],
    state: ['firing', 'normal'],
    receiver_group: ['Platform team'],
    muted: ['yes'],
  })
})

test('the search is the URL\'s q, or what an old alert= or svc= asked for, in the bar\'s words', () => {
  assert.equal(searchFromUrl({ q: ' name:payment label.kind:synthetic ' }), 'name:payment label.kind:synthetic', 'a q from before the chip bar reads as it did')
  assert.equal(searchFromUrl({ facets: { alert: ['pay'] } }), 'pay', "the chip bar's name filter")
  assert.equal(searchFromUrl({ facets: { svc: ['checkout'] } }), 'service:checkout', "the service page's link now filters")
  assert.equal(searchFromUrl({ facets: { svc: ['a', 'b'] } }), 'service:(a OR b)')
  assert.equal(searchFromUrl({ facets: { alert: ['pay'] }, q: 'redis' }), 'redis', 'q wins')
  assert.ok(parseRuleSearch(searchFromUrl({ facets: { svc: ['payment-service'] } })), 'and it parses')
})

test('an old state=error / state=paused link lands on Health / Enabled', () => {
  assert.deepEqual(plain(selectionFromUrl({ facets: { state: ['error'] } })), { health: ['error'] })
  assert.deepEqual(plain(selectionFromUrl({ facets: { state: ['paused'] } })), { enabled: ['off'] })
})

test('a selection round-trips through the URL', () => {
  const sel = { group: new Set(['Payments']), state: new Set(['firing', 'pending']), enabled: new Set(['off']), 'tag.kind': new Set(['synthetic']) }
  const patch = selectionToPatch(sel, ' pay ')
  assert.equal(patch.q, 'pay', 'the search rides along, so a rail tick never clears it')
  const url = parseAlertsSearch(alertsSearch(patch))
  assert.deepEqual(plain(selectionFromUrl(url)), plain(sel))
  assert.equal(searchFromUrl(url), 'pay')
  assert.ok(!('alert' in selectionToPatch({}, 'pay').facets), 'an old alert= drops out once the search holds it')
})

test('toggling, text and clear edit the selection', () => {
  let sel = {}
  sel = toggleFilterValue(sel, 'state', 'firing')
  sel = toggleFilterValue(sel, 'state', 'pending')
  assert.deepEqual([...sel.state].sort(), ['firing', 'pending'])
  sel = toggleFilterValue(sel, 'state', 'firing')
  assert.deepEqual([...sel.state], ['pending'])
  sel = setTextFilter(sel, 'query', 'cube_')
  assert.deepEqual([...sel.query], ['cube_'])
  sel = setTextFilter(sel, 'query', '')
  assert.ok(!('query' in sel), 'an empty text drops the key')
  assert.ok(hasSelection(sel) && !hasSelection(clearSelection()))
})

test('filtering keeps the severity sort — the survivors stay in rule order', () => {
  const selection = { state: new Set(['firing']) }
  const kept = filterRules(rules, selection)
  const ranks = kept.map(r => r.rank)
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b))
  assert.ok(kept.length > 0 && kept.every(r => r.state === 'firing'))
  assert.equal(filterRules(rules, {}).length, rules.length, 'no selection keeps every rule')
})

test('a quick chip is active when its values are selected, and toggles them', () => {
  const firing = QUICK_CHIPS.find(c => c.id === 'firing')
  let sel = {}
  assert.ok(!quickChipActive(sel, firing))
  sel = toggleQuickChip(sel, firing)
  assert.ok(quickChipActive(sel, firing) && [...sel.state].includes('firing'))
  sel = toggleQuickChip(sel, firing)
  assert.ok(!quickChipActive(sel, firing) && !hasSelection(sel))
})

test('a toggle-key quick chip replaces, never leaving a boolean key holding both values', () => {
  // Rail sets Enabled = On; the "Switched off" chip must not OR Off onto it
  // (enabled: {on, off} would match every rule).
  const off = QUICK_CHIPS.find(c => c.id === 'off')
  const next = toggleQuickChip({ enabled: new Set(['on']) }, off)
  assert.deepEqual([...next.enabled], ['off'])
  // And it still toggles back off cleanly.
  assert.ok(!hasSelection(toggleQuickChip(next, off)))
})

test('the list is what the rail keeps that the search also matches, still in rule order', () => {
  const firing = { state: new Set(['firing']) }
  const node = parseRuleSearch('service:payment-service')
  const both = filterRules(rules, firing, node)
  assert.ok(both.length > 0)
  assert.ok(both.every(r => r.state === 'firing' && r.scope?.service === 'payment-service'))
  assert.ok(both.length < filterRules(rules, firing).length && both.length <= filterRules(rules, {}, node).length)
  const ranks = both.map(r => r.rank)
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b))
})

test('the empty state names every selected value with its count, then the search', () => {
  const selection = { source: new Set(['nosuch']), query: new Set(['xyz']) }
  const { filters } = explainNoMatches(rules, selection, 'name:nothing')
  const source = filters.find(f => f.key === 'source')
  assert.ok(source && source.count === 0 && source.title === 'Source')
  const text = filters.find(f => f.key === 'query')
  assert.ok(text && text.count == null && text.label === 'xyz', 'a text filter has no count')
  const search = filters.at(-1)
  assert.deepEqual([search.key, search.title, search.label, search.count], ['q', 'Search', 'name:nothing', null])
})

test('suggestedRules still offers an error-rate rule per uncovered service', () => {
  const out = suggestedRules(services, [])
  assert.ok(out.length > 0 && out[0].spec.calculate === 'error_percentage')
})
