// The Rules tab's filter catalog (docs/alerts/DESIGN.md D3): one vocabulary
// read the same way by the rail, the counts and the URL, and the search bar's
// fields beside it. The risk a rail runs — counting one way and filtering
// another — is held off here by checking the counts against the filter.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWindow } from '@/data/timeWindow'
import { seededAlerts } from './fixtures.js'
import {
  ALERT_FILTERS, FILTER_BY_KEY, matchSelection, buildFilterValues, tagKeysOf,
  QUICK_CHIPS, filterLabel, keyLabel, ruleNameText, RULE_SEARCH_FIELDS, parseRuleSearch, matchesRuleSearch,
  RULE_STATE_WORDS, ruleStateWord, searchRow,
} from './alertFilters.js'

const win = resolveWindow({ kind: 'preset', value: '1h' })
const { rules } = seededAlerts(win)
const byId = id => rules.find(r => String(r.id) === String(id))
const sel = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, new Set(v)]))
const matching = selection => rules.filter(r => matchSelection(r, selection))

test('the catalog is the rail\'s 14 filters, in its order, by control; the name is the search bar\'s', () => {
  assert.deepEqual(ALERT_FILTERS.map(f => f.key), [
    'state', 'enabled', 'group', 'health', 'source', 'tag', 'receiver_group',
    'has_receiver', 'muted', 'type', 'receiver_type', 'mute_group', 'grouping', 'query',
  ])
  assert.ok(!FILTER_BY_KEY.has('alert'), 'no name filter on the rail: the bar searches names')
  assert.equal(FILTER_BY_KEY.get('query').control, 'text')
  assert.deepEqual(['enabled', 'has_receiver', 'muted', 'grouping'].map(k => FILTER_BY_KEY.get(k).control), ['toggle', 'toggle', 'toggle', 'toggle'])
  assert.equal(FILTER_BY_KEY.get('tag').control, 'tag')
})

test('every enum and toggle value filters to exactly the rules its count names', () => {
  // The invariant that the old two-mechanism design kept breaking: the number
  // the rail shows beside a value is the number the filter leaves.
  const values = buildFilterValues(rules, {}, tagKeysOf(rules))
  for (const [key, options] of Object.entries(values)) {
    for (const { value, count } of options) {
      assert.equal(matching(sel({ [key]: [value] })).length, count, `${key}=${value}`)
    }
  }
})

test('values are ORed within a key and keys are ANDed across', () => {
  const firing = matching(sel({ state: ['firing'] }))
  const pending = matching(sel({ state: ['pending'] }))
  const both = matching(sel({ state: ['firing', 'pending'] }))
  assert.equal(both.length, firing.length + pending.length, 'OR within state')
  assert.ok(both.length > firing.length)
  // AND across: Payments group AND firing is a subset of each.
  const grp = byId(501).group
  const byGroup = matching(sel({ group: [grp] }))
  const andAcross = matching(sel({ group: [grp], state: ['firing'] }))
  assert.ok(andAcross.length <= Math.min(byGroup.length, firing.length))
  assert.ok(andAcross.every(r => r.group === grp && matchSelection(r, sel({ state: ['firing'] }))))
})

test('the rail\'s text filter is a case-insensitive substring of the query', () => {
  const q = matching(sel({ query: ['CUBE_'] }))
  assert.ok(q.length > 0, 'a query substring matches the rules whose PromQL holds it')
  assert.ok(matching(sel({ query: ['no-such-metric-xyz'] })).length === 0)
})

test('the search reads Home\'s language over name, group, service, label and state', () => {
  assert.deepEqual(RULE_SEARCH_FIELDS.map(f => f.name), ['name', 'group', 'service', 'label', 'state'])
  const search = q => rules.filter(r => matchesRuleSearch(parseRuleSearch(q), r))
  const pay = search('PAYMENT')
  assert.ok(pay.length > 0 && pay.length < rules.length, 'a word narrows the list')
  assert.ok(search('name:payment').every(r => ruleNameText(r).toLowerCase().includes('payment')))
  assert.ok(search('service:order-service').every(r => r.scope?.service === 'order-service'))
  assert.ok(search('group:Payments').every(r => r.group === 'Payments'))
  assert.ok(search('label.kind:synthetic').length > 0 && search('label.kind:synthetic').every(r => r.tags?.kind === 'synthetic'))
  assert.equal(search('name:no-such-rule-xyz').length, 0)
  assert.equal(parseRuleSearch('name:'), null, 'a query still being written filters nothing')
  assert.equal(search('').length, rules.length)
})

test('a tag filter matches one of a label\'s values; health and enabled read paused/erroring rules', () => {
  const tagKeys = tagKeysOf(rules)
  assert.ok(tagKeys.includes('kind'), 'synthetic rules carry a kind tag')
  const synthetic = matching(sel({ 'tag.kind': ['synthetic'] }))
  assert.ok(synthetic.length > 0 && synthetic.every(r => r.tags?.kind === 'synthetic' || r.state === 'paused'))
  // Health and Enabled address rules that State (firing/pending/normal) cannot.
  assert.ok(matching(sel({ health: ['error'] })).every(r => r.health === 'error'))
  assert.ok(matching(sel({ enabled: ['off'] })).every(r => r.status === 'PAUSED'))
})

test('a label with spaces in it is one value, and a key with several lists each', () => {
  const alertsOn = labelSets => ({ ...byId(426), instances: labelSets.map((labels, i) => ({ key: String(i), labels })) })
  const shop = alertsOn([{ id: '20', group: 'Synthetics', name: 'Cubedemo Shop' }])
  const both = alertsOn([{ id: '20', name: 'Cubedemo Shop' }, { id: '12', name: 'Payment API health' }])
  const list = [shop, both]
  // The monitor's own group is not a second Group on the rail.
  assert.deepEqual(tagKeysOf(list), ['id', 'kind', 'name'])
  const values = buildFilterValues(list, {}, tagKeysOf(list))
  assert.deepEqual(values['tag.name'], [{ value: 'Cubedemo Shop', count: 2 }, { value: 'Payment API health', count: 1 }])
  for (const { value, count } of values['tag.name']) {
    assert.equal(list.filter(r => matchSelection(r, sel({ 'tag.name': [value] }))).length, count, value)
  }
  assert.equal(searchRow(both).labelText, 'id=20 id=12 name=Cubedemo Shop name=Payment API health kind=synthetic')
  const found = q => list.filter(r => matchesRuleSearch(parseRuleSearch(q), r)).length
  assert.deepEqual([found('label.name:shop'), found('label.name:Payment'), found('label.id:12')], [2, 1, 1])
  // Several hosts on one key are several values still.
  const hosts = values => values['tag.host.name'].map(v => v.value)
  const cpu = byId(515)
  assert.deepEqual(hosts(buildFilterValues([cpu], {}, ['host.name'])).sort(), [...new Set(cpu.instances.map(i => i.labels['host.name']))].sort())
})

test('a seeded-but-absent value stays listed at 0 so it can be unticked', () => {
  const values = buildFilterValues(rules, sel({ source: ['nosuchsource'] }), [])
  const seeded = values.source.find(o => o.value === 'nosuchsource')
  assert.ok(seeded && seeded.count === 0)
  assert.equal(matching(sel({ source: ['nosuchsource'] })).length, 0)
})

test('the quick chips are the spec\'s four presets', () => {
  assert.deepEqual(QUICK_CHIPS.map(c => c.id), ['firing', 'off', 'no_receiver', 'muted'])
  assert.deepEqual(QUICK_CHIPS.find(c => c.id === 'firing').sel, { state: ['firing'] })
  assert.deepEqual(QUICK_CHIPS.find(c => c.id === 'no_receiver').sel, { has_receiver: ['no'] })
})

test('labels: a value reads for people, a key by its spec name', () => {
  assert.equal(filterLabel('state', 'firing'), 'Firing')
  assert.equal(filterLabel('enabled', 'off'), 'Paused')
  assert.equal(filterLabel('grouping', 'off'), 'Off', 'only Enabled reads Paused')
  assert.equal(filterLabel('source', 'metrics'), 'Metrics')
  assert.equal(keyLabel('query'), 'Query contains')
  assert.equal(keyLabel('receiver_group'), 'Receiver group')
})

test('every rule has one state word, and state: keeps exactly the rules with it', () => {
  const search = q => rules.filter(r => matchesRuleSearch(parseRuleSearch(q), r))
  assert.ok(rules.every(r => RULE_STATE_WORDS.includes(ruleStateWord(r))), 'no rule left out of the counts')
  for (const word of RULE_STATE_WORDS) {
    assert.deepEqual(search(`state:${word}`).map(r => r.id), rules.filter(r => ruleStateWord(r) === word).map(r => r.id), word)
  }
  assert.ok(search('state:off').length > 0 && search('state:off').every(r => r.status === 'PAUSED'))
  // Only when named: a plain word is not read against the state.
  const errorWord = search('error')
  assert.ok(errorWord.every(r => /error/i.test(ruleNameText(r)) || /error/i.test(r.group ?? '') || /error/i.test(r.scope?.service ?? '') || Object.values(r.tags ?? {}).some(v => /error/i.test(String(v))) || (r.instances ?? []).some(i => Object.values(i.labels ?? {}).some(v => /error/i.test(String(v))))), 'plain "error" reads names and labels, not the state')
})
