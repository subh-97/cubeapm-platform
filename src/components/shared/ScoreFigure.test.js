// Every scorecard's figure (the user's call, 2026-12-02): one component, so
// the Service page's KPI cards, the dashboard scorecard and the rest draw
// their number the same way. Its size and shrink-to-fit are CSS and a
// measurement in the running page; what is checked here is what each card
// hands it — the number, the unit, its own class and hover text. Its colour
// is always primary text (.score-fig), whatever the card's status.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import ScoreFigure from './ScoreFigure.jsx'

const html = props => renderToStaticMarkup(createElement(ScoreFigure, props))

test('a figure is its number and, apart, its unit, starting at full size', () => {
  const out = html({ value: '612', unit: 'ms' })
  assert.equal(out, '<div class="score-fig" style="--fit:1"><span class="score-fig-text">612<span class="score-unit">ms</span></span></div>')
  assert.doesNotMatch(html({ value: '4.5' }), /score-unit/, 'no unit, no unit span')
})

test('a card keeps its own class and hover text, sets no colour of its own, and can ask for a span', () => {
  const out = html({ value: '3', className: 'k8s-stat-val unhealthy', title: 'Unhealthy pods', as: 'span' })
  assert.match(out, /^<span class="score-fig k8s-stat-val unhealthy" style="--fit:1" title="Unhealthy pods">/)
})
