// The Dashboards model (docs/decisions/dashboards.md). Risks: a new panel that
// lands on top of another or pushes the arrangement down (study D14), a
// variable that reaches a query wrongly, a colour that is not a severity, and
// a list that drops or misorders dashboards.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  firstFreeSlot, rowsToPx, substituteVariables, substituteModel, variablesIn, thresholdStatus, matchMapping,
  presentValue, sortDashboards, searchDashboards, newPanel, panelProblem, dashboardProblem,
} from './model.js'
import { statusColor } from '@/utils/status'

test('a panel height is 32px a row plus 8px between rows', () => {
  assert.equal(rowsToPx(6), 232)
  assert.equal(rowsToPx(4), 152)
})

test('a new panel takes the first slot it fits without moving anything', () => {
  const taken = [{ x: 0, y: 0, w: 3, h: 4 }, { x: 3, y: 0, w: 6, h: 8 }]
  assert.deepEqual(firstFreeSlot(taken, 3, 4), { x: 9, y: 0 })
  assert.deepEqual(firstFreeSlot(taken, 3, 4, 12), { x: 9, y: 0 })
  assert.deepEqual(firstFreeSlot([...taken, { x: 9, y: 0, w: 3, h: 4 }], 3, 4), { x: 0, y: 4 })
  assert.deepEqual(firstFreeSlot(taken, 12, 6), { x: 0, y: 8 }, 'a full-width panel goes under everything')
  assert.deepEqual(firstFreeSlot([], 6, 6), { x: 0, y: 0 })
})

test('one variable value replaces its placeholder; several turn a matcher into a regex', () => {
  const vars = [{ name: 'service', initialValue: { items: ['payment-service'] } }]
  const q = 'sum(rate(cube_apm_calls_total{service="{{service}}"}[5m]))'
  assert.equal(substituteVariables(q, vars, {}), 'sum(rate(cube_apm_calls_total{service="payment-service"}[5m]))')
  assert.equal(substituteVariables(q, vars, { service: ['a', 'b.c'] }), 'sum(rate(cube_apm_calls_total{service=~"a|b\\.c"}[5m]))')
  assert.equal(substituteVariables('x{service!="{{service}}"}', vars, { service: ['a', 'b'] }), 'x{service!~"a|b"}')
  assert.equal(substituteVariables(q, vars, { service: [] }), 'sum(rate(cube_apm_calls_total{service="payment-service"}[5m]))', 'nothing picked reads the initial selection')
  assert.equal(substituteVariables('{{other}}', vars, {}), '{{other}}', 'an unknown variable is left as written')
  assert.deepEqual(variablesIn('a {{service}} b {{env}} {{service}}'), ['service', 'env'])
})

test('a handed-off model carries the selection, several values as a regex operator', () => {
  const vars = [{ name: 'service', initialValue: { items: ['x'] } }]
  const model = { type: 'quick', calculate: 'rpm', labelPairs: [{ label: 'service', operator: '=', values: ['{{service}}'] }], groupBy: [] }
  assert.deepEqual(substituteModel(model, vars, {}).labelPairs[0], { label: 'service', operator: '=', values: ['x'] })
  assert.deepEqual(substituteModel(model, vars, { service: ['a', 'b'] }).labelPairs[0], { label: 'service', operator: '=~', values: ['a', 'b'] })
})

test('a value takes the severity of the highest threshold it reaches, resolved through status.js', () => {
  const t = { steps: [{ value: 1, status: 'warning' }, { value: 3, status: 'critical' }] }
  assert.equal(thresholdStatus(0.5, t), null)
  assert.equal(thresholdStatus(1, t), 'warning', 'reaching a threshold counts')
  assert.equal(thresholdStatus(4.8, t), 'critical')
  assert.equal(presentValue(4.8, { thresholds: t }).color, statusColor('critical'))
})

test('the first matching mapping wins and beats the thresholds', () => {
  const mappings = [{ kind: 'value', value: '0', text: 'Idle', status: '' }, { kind: 'range', from: '90', to: '', text: 'Hot', status: 'critical' }]
  assert.equal(matchMapping(0, mappings).text, 'Idle')
  assert.equal(matchMapping(120, mappings).text, 'Hot', 'an empty end is open')
  assert.equal(matchMapping(50, mappings), null)
  const shown = presentValue(95, { mappings, thresholds: { steps: [{ value: 10, status: 'warning' }] } })
  assert.equal(shown.text, 'Hot')
  assert.equal(shown.status, 'critical')
})

test('the list is every dashboard A–Z, and a search matches titles', () => {
  const ds = [
    { id: 1, title: 'Zeta' },
    { id: 2, title: 'alpha' },
    { id: 3, title: 'Ops 10' },
    { id: 4, title: 'Ops 2' },
  ]
  const sorted = sortDashboards(ds)
  assert.deepEqual(sorted.map(d => d.id), [2, 4, 3, 1], 'case ignored, numbers in order')
  assert.deepEqual(ds.map(d => d.id), [1, 2, 3, 4], 'the store\'s list is left as it was')
  assert.deepEqual(searchDashboards(sorted, '  OPS ').map(d => d.title), ['Ops 2', 'Ops 10'])
  assert.deepEqual(searchDashboards(sorted, 'nothing'), [])
  assert.equal(searchDashboards(sorted, ''), sorted)
  // Home's language: the field names the title, and a union reads several.
  assert.deepEqual(searchDashboards(sorted, 'dashboard:alpha').map(d => d.id), [2])
  assert.deepEqual(searchDashboards(sorted, 'dashboard:(alpha OR 10)').map(d => d.title), ['alpha', 'Ops 10'])
  assert.equal(searchDashboards(sorted, 'dashboard:'), sorted, 'a query still being written keeps every one')
})

test('a new panel opens on a query that draws; a scorecard is ungrouped, a logs table has no stats', () => {
  assert.ok(newPanel('linechart').config.queries[0].query.includes('by (service)'))
  assert.deepEqual(newPanel('scorecard').config.queries[0].model.groupBy, [])
  assert.equal(newPanel('scorecard').config.scorecard, undefined, 'a scorecard has no change line to configure')
  assert.ok(!/stats/.test(newPanel('logs').config.queries[0].query))
  assert.equal(newPanel('markdown').config.queries.length, 0)
})

test('a panel needs a title and something to show; a dashboard a title and a panel', () => {
  const p = newPanel('scorecard')
  assert.match(panelProblem(p), /title/)
  assert.equal(panelProblem({ ...p, title: 'Errors' }), null)
  assert.match(panelProblem({ ...newPanel('markdown'), title: 'Notes' }), /Markdown/)
  assert.match(dashboardProblem({ title: '', panels: [] }), /title/)
  assert.match(dashboardProblem({ title: 'x', panels: [] }), /panel/)
  assert.equal(dashboardProblem({ title: 'x', panels: [p] }), null)
})

test('a multi-value variable with nothing picked matches everything', () => {
  const vars = [{ name: 'env', multi: true }]
  assert.equal(substituteVariables('x{env="{{env}}"}', vars, { env: [] }), 'x{env=~".*"}')
})
