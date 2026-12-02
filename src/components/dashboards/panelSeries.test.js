// What a panel draws from its queries: series names (study D6), table rows,
// a scorecard's reading, and Markdown that renders as elements, never as
// markup.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { createElement } from 'react'
import { namedSeries, tableModel, sortTableRows, scorecardValues, splitUnit, tableCsv, NAME_KEY, queryName } from './panelSeries.js'
import { renderMarkdown } from './markdown.jsx'
import ScorecardPanel from './panels/ScorecardPanel.jsx'
import { tiersFromThresholds, handoffQuery } from './usePanelHandoff.js'

const s = (metric, ys) => ({ metric, values: ys.map((y, i) => ({ x: i * 60000, y })) })
const q = (title, calculate = 'rpm') => ({ title, model: { type: 'quick', calculate, value: '90', labelPairs: [], groupBy: [] }, datasource: 'prometheus' })

test('a series is named by its title, then by the one label that differs — never "__name__=…"', () => {
  const results = [
    { index: 0, query: q('p90'), series: [s({ __name__: 'x', service: 'a' }, [1]), s({ __name__: 'x', service: 'b' }, [2])] },
    { index: 1, query: q(''), series: [s({ __name__: 'y' }, [3])] },
  ]
  const names = namedSeries(results).map(x => x.metric[NAME_KEY])
  assert.deepEqual(names, ['p90 · a', 'p90 · b', 'RPM'])
  assert.deepEqual(namedSeries(results.slice(0, 1), { multi: false }).map(x => x.metric[NAME_KEY]), ['p90 · a', 'p90 · b'])
  assert.equal(queryName(q('', 'latency_percentile'), 0), 'p90')
})

test('a table is a row per group and a column per query, sorted with gaps last', () => {
  const model = tableModel([
    { index: 0, query: q('RPM'), series: [s({ service: 'a' }, [10]), s({ service: 'b' }, [5])] },
    { index: 1, query: q('Err', 'error_percentage'), series: [s({ service: 'b' }, [4])] },
  ])
  assert.equal(model.labelName, 'service')
  assert.deepEqual(model.rows.map(r => r.label), ['a', 'b'])
  assert.ok(Number.isNaN(model.rows[0].values[1]))
  assert.deepEqual(sortTableRows(model.rows, 1, true).map(r => r.label), ['b', 'a'], 'a missing value sorts last')
  assert.equal(tableCsv(model).split('\n')[0], 'label,RPM,Err')
})

test('a scorecard reads its largest series, and splits a figure from its unit', () => {
  const [p] = scorecardValues([{ index: 0, query: q(''), series: [s({ a: '1' }, [2, 4]), s({ a: '2' }, [1, 1])] }])
  assert.equal(p.value, 3)
  assert.ok(!('prev' in p), 'no previous-window reading: the scorecard has no change line')
  assert.deepEqual(splitUnit('29.06K'), ['29.06', 'K'])
  assert.deepEqual(splitUnit('50 ms'), ['50', 'ms'])
})

test('a scorecard draws its figures and no change line', () => {
  const panel = { type: 'scorecard', config: { legend: { formula: 'avg' } } }
  const data = { resolved: { span: 3600 }, results: [{ index: 0, query: q('Errors', 'error_percentage'), series: [s({}, [2, 4])] }] }
  const html = renderToStaticMarkup(createElement(ScorecardPanel, { panel, data }))
  assert.match(html, /dbp-score-value/)
  assert.ok(!/vs the|dbp-score-change|↑|↓/.test(html), 'nothing compares it with the window before')
})

test('like the Service page\'s KPI card, a scorecard shows one uncoloured figure; its severity is in its hover text', () => {
  const panel = { type: 'scorecard', config: { legend: { formula: 'avg' } } }
  const hot = { ...q('Errors', 'error_percentage'), thresholds: { steps: [{ value: 1, status: 'warning' }, { value: 3, status: 'critical' }] } }
  const data = { resolved: { span: 3600 }, results: [
    { index: 0, query: hot, series: [s({}, [4, 6])] },
    { index: 1, query: q('RPM'), series: [s({}, [450, 460])] },
  ] }
  const html = renderToStaticMarkup(createElement(ScorecardPanel, { panel, data }))
  const value = html.match(/<div class="score-fig dbp-score-value"[^>]*>/)[0]
  assert.doesNotMatch(value, /color/, 'no threshold colour on the figure')
  assert.match(value, /title="Critical, by this panel&#x27;s thresholds or mappings"/)
  // One value only: a second query (saved before scorecards were one value) draws nothing.
  assert.equal((html.match(/class="score-fig dbp-score-value"/g) ?? []).length, 1, 'the shared scorecard figure, once')
  assert.doesNotMatch(html, /dbp-score-second|RPM|45\d/, 'no second figure')
})

test('Markdown renders styled blocks and never runs markup or a script link', () => {
  const html = renderToStaticMarkup(createElement('div', null, renderMarkdown('## Hi\n- **a** `b`\n- [x](javascript:alert(1))\n\n<img src=x onerror=1>')))
  assert.match(html, /<h3>Hi<\/h3>/)
  assert.match(html, /<ul><li><strong>a<\/strong> <code>b<\/code><\/li>/)
  assert.ok(!html.includes('href="javascript'), 'an unsafe link is plain text')
  assert.ok(html.includes('&lt;img'), 'HTML is shown, not run')
})

test('a Create Alert carries the panel\'s thresholds as tiers, latency in ms', () => {
  assert.deepEqual(tiersFromThresholds({ ...q('', 'latency_percentile'), thresholds: { steps: [{ value: 0.15, status: 'warning' }, { value: 0.3, status: 'critical' }] } }),
    { warning: { op: '>=', threshold: 150 }, critical: { op: '>=', threshold: 300 } })
  assert.equal(tiersFromThresholds(q('')), null)
  const out = handoffQuery({ datasource: 'vlogs', query: '{"service"="payment"}', model: null }, { counted: true })
  assert.equal(out.query, '{"service"="payment"} | stats count()', 'a list of logs is counted so a rule can compare it')
})
