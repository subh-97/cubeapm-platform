// The drilldown frame's legend: a row a reader can isolate from the keyboard.
//
// The row was a clickable div. Its name is now a button inside it, drawn as the
// text it was (index.css gives a button's own look back), so the row looks the
// same and Tab reaches it. The row still takes the click, the button's included,
// so there is one toggle and not two that undo each other.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { REFERENCE_WINDOW as win, resolveWindow } from '@/data/timeWindow'
import DrilldownPlot from './DrilldownPlot.jsx'

const EXPECTED = /width\(\d+\) and height\(\d+\) of chart|useLayoutEffect does nothing on the server/
const LAYERS = [
  { key: 'app', label: 'App', color: '#111111', value: 40 },
  { key: 'db', label: 'SELECT 1', color: '#222222', value: 60, mono: true, title: 'The whole statement' },
]

function plot(props) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  const picks = []
  let tree
  const all = {
    layers: LAYERS,
    layerSeries: LAYERS.map(l => ({ key: l.key, series: win.buckets.map(b => ({ t: b.t, value: l.value })) })),
    search: '', setSearch: () => {}, selected: null, setSelected: f => picks.push(f(props?.selected ?? null)),
    searchNoun: 'upstreams', renderValue: v => v, tooltipFormat: String, win, onFocus: () => {}, ...props,
  }
  const Probe = () => { tree = DrilldownPlot(all); return null }
  try {
    const html = renderToStaticMarkup(<DrilldownPlot {...all} />)
    renderToStaticMarkup(<Probe />)
    return { html, tree, picks }
  } finally {
    Object.assign(console, { warn, error })
  }
}

const byClass = (el, cls, out = []) => {
  if (Array.isArray(el)) el.forEach(e => byClass(e, cls, out))
  else if (el?.props) {
    if (typeof el.props.className === 'string' && el.props.className.split(' ').includes(cls)) out.push(el)
    byClass(el.props.children, cls, out)
  }
  return out
}

test('every row\'s name is a button that says whether it is isolated', () => {
  const names = html => [...html.matchAll(/<button type="button" class="(drill2-label[^"]*)"( title="[^"]*")? aria-pressed="(true|false)">([^<]*)<\/button>/g)]
    .map(([, cls, title, pressed, label]) => ({ cls, title: title?.slice(8, -1), pressed, label }))
  assert.deepEqual(names(plot().html), [
    { cls: 'drill2-label', title: undefined, pressed: 'false', label: 'App' },
    { cls: 'drill2-label mono', title: 'The whole statement', pressed: 'false', label: 'SELECT 1' },
  ])
  const picked = plot({ selected: 'db' }).html
  assert.deepEqual(names(picked).map(n => n.pressed), ['false', 'true'])
  assert.match(picked, /class="drill2-item dimmed"[\s\S]*?>App</)
})

test('nothing is drawn after now, and a layer with no reading before it adds nothing', () => {
  const noon = new Date(2026, 11, 28, 12, 5).getTime()
  const today = resolveWindow({ kind: 'preset', value: 'today' }, noon)
  const at = today.pastBuckets.length - 3
  const layerSeries = LAYERS.map((l, k) => ({
    key: l.key,
    series: today.buckets.map((b, i) => ({ t: b.t, value: b.future || (k === 1 && i === at) ? null : l.value })),
  }))
  const { tree } = plot({ win: today, layerSeries })
  const chart = byClass(tree, 'drill2-chart')[0].props.children.props.children
  const { data } = chart({ props: {} }, { chartProps: {}, overlay: null }).props
  assert.equal(data.length, today.buckets.length, 'the axis still runs to midnight')
  assert.deepEqual([data[at].app, data[at].db], [40, 0])
  for (const [i, row] of data.entries()) {
    if (today.buckets[i].future) assert.deepEqual([row.app, row.db], [null, null], row.label)
    else assert.equal(row.app, 40)
  }
})

test('one press is one toggle: the row holds the handler, and the name\'s click is the row\'s', () => {
  const { tree, picks } = plot({ selected: 'db' })
  const rows = byClass(tree, 'drill2-item')
  assert.equal(rows.length, 2)
  for (const row of rows) assert.equal(byClass(row, 'drill2-label')[0].props.onClick, undefined)
  rows[0].props.onClick()
  rows[1].props.onClick()
  assert.deepEqual(picks, ['app', null])
})

test('the open button is beside the name, not inside another button', () => {
  const { html } = plot({ onOpenLayer: () => {}, openLayerTitle: k => `Open ${k}` })
  assert.doesNotMatch(html, /<button(?:(?!<\/button>)[\s\S])*<button/)
  assert.equal((html.match(/class="drill2-go-btn"/g) ?? []).length, 2)
})
