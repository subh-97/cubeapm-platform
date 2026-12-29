// A reading with an empty bucket on either side has no segment to be drawn by.
// The shared charts mark it with a dot; everything else about them, and every
// line whose readings have neighbours, stays as it was.
//
// A server render gives a chart no size to draw at, so the frame is told one
// here: that much is enough for Recharts to draw its lines.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { ResponsiveContainer } from 'recharts'
import { BASE_TIME, REFERENCE_WINDOW as win, resolveWindow } from '@/data/timeWindow'
import { CAPTURE_SEC, capturesOfService, captureTrend } from '@/data/profiles'
import ErrorSpark from '@/components/errors/ErrorSpark.jsx'
import CaptureTrend from '@/components/profiles/CaptureTrend.jsx'
import { MultiLineChart } from '@/components/split/SplitParts.jsx'
import InfraView from '@/pages/InfraView.jsx'
import ServiceOverview from '@/pages/ServiceOverview.jsx'
import { loneDot } from './chartDefaults.js'
import CardChart from './CardChart.jsx'
import DrilldownPlot from './DrilldownPlot.jsx'
import LegendLineChart from './LegendLineChart.jsx'
import MiniChart from './MiniChart.jsx'

ResponsiveContainer.defaultProps = { initialDimension: { width: 600, height: 200 } }

// The window's buckets with a reading at the ones named and nothing elsewhere.
const series = at => win.buckets.map((b, i) => ({ t: b.t, label: b.label, exactTime: b.exactTime, value: at.includes(i) ? 40 + i : null }))
const EVERY = win.buckets.map((_, i) => i)
const GAPPED = [0, 3, 6, 7, 10] // 0, 3 and 10 stand alone, 0 at the window's edge

const CHARTS = {
  'ErrorSpark (Errors)': at => <ErrorSpark series={series(at)} color="var(--brand)" win={win} onFocus={() => {}} />,
  MiniChart: at => <MiniChart series={series(at)} color="var(--brand)" win={win} onFocus={() => {}} />,
  LegendLineChart: at => (
    <LegendLineChart title="Latency" win={win} onFocus={() => {}} dataKey="v" fmtFn={v => String(v)} colorFor={() => 'var(--brand)'}
      eps={[{ endpoint: 'GET /a', v: 1 }]} epSeries={[{ series: series(at) }]} />
  ),
  'CardChart lines': at => (
    <CardChart title="CPU" win={win} onFocus={() => {}} fmt={v => String(v)} series={[{ key: 'a', label: 'a', color: 'var(--brand)', rows: series(at) }]} />
  ),
  'CardChart areas': at => (
    <CardChart title="CPU" area win={win} onFocus={() => {}} fmt={v => String(v)} series={[{ key: 'a', label: 'a', color: 'var(--brand)', rows: series(at) }]} />
  ),
  'MultiLineChart (External, DB)': at => (
    <MultiLineChart win={win} onFocus={() => {}} formatVal={String} seriesList={[{ key: 'a', label: 'a', color: 'var(--brand)', data: series(at) }]} />
  ),
}

// useLayoutEffect on the server is the card menu's; the rest still reaches the console.
function draw(el) {
  const { error } = console
  console.error = (...args) => { if (!/useLayoutEffect does nothing on the server/.test(String(args[0]))) error(...args) }
  try { return renderToStaticMarkup(el) } finally { console.error = error }
}
const dots = out => [...out.matchAll(/<circle[^>]*class="chart-lone-dot"[^>]*>/g)].map(m => m[0])
const fills = out => dots(out).map(m => m.match(/fill="([^"]*)"/)[1])

for (const [name, chart] of Object.entries(CHARTS)) {
  test(`${name} marks each reading that stands alone, in its line's colour`, () => {
    const marks = dots(draw(chart(GAPPED)))
    assert.equal(marks.length, 3)
    for (const mark of marks) assert.match(mark, /fill="var\(--brand\)"/)
    assert.equal(new Set(marks.map(m => m.match(/cx="([^"]*)"/)[1])).size, 3, 'each at its own time')
  })

  test(`${name} draws a line with no gaps, or gaps between stretches, without a dot`, () => {
    const whole = draw(chart(EVERY))
    assert.match(whole, /class="recharts-curve/, 'the line is drawn')
    assert.equal(dots(whole).length, 0)
    assert.equal(dots(draw(chart([1, 2, 3, 8, 9]))).length, 0)
    assert.equal(dots(draw(chart([]))).length, 0)
  })
}

test('a dot fades with its line', () => {
  const points = [{ y: null }, { y: 10 }, { y: null }]
  const { props } = loneDot({ key: 'dot-1', index: 1, points, cx: 5, cy: 10, stroke: 'var(--brand)', strokeOpacity: 0.2 })
  assert.equal(props.fillOpacity, 0.2)
  assert.equal(loneDot({ key: 'dot-0', index: 0, points }), null, 'an empty bucket has nothing to mark')
})

// ---- stacks: a layer fills in as 0 where it has no reading ----

// Seven minutes into a day, whose one bucket so far has no neighbour.
const midnight = resolveWindow({ kind: 'preset', value: 'today' }, new Date(2026, 11, 28, 0, 7).getTime())
const layer = (key, color, value) => ({ key, label: key, color, value })
const LAYERS = [layer('app', '#111111', 40), layer('db', '#222222', 60), layer('idle', '#333333', null)]
const flat = (w, value) => w.buckets.map(b => ({ t: b.t, label: b.label, exactTime: b.exactTime, value: b.future ? null : value }))
const drilldown = (w, props) => (
  <DrilldownPlot layers={LAYERS} layerSeries={LAYERS.map(l => ({ key: l.key, series: flat(w, l.value) }))}
    total={{ label: 'Total', value: 90, series: flat(w, 90) }} renderValue={String} tooltipFormat={String}
    search="" setSearch={() => {}} selected={null} setSelected={() => {}} win={w} onFocus={() => {}} {...props} />
)

test('the drilldown marks a lone bucket: each layer that adds something, and the total', () => {
  assert.equal(midnight.pastBuckets.length, 1)
  const out = draw(drilldown(midnight))
  assert.deepEqual(fills(out), ['#111111', '#222222', 'var(--text-primary)'])
  assert.equal(new Set(dots(out).map(m => m.match(/cy="([^"]*)"/)[1])).size, 3, 'each at its own height')
  assert.deepEqual(fills(draw(drilldown(midnight, { selected: 'db' }))), ['#222222'], 'an isolated layer alone')
  assert.equal(dots(draw(drilldown(win))).length, 0, 'and nothing on a window with neighbours')
})

test('a stacked card does not put an empty layer\'s dot over the one below it', () => {
  const card = (...values) => fills(draw(
    <CardChart title="Containers" area win={midnight} onFocus={() => {}} fmt={String}
      series={values.map((v, i) => ({ key: `k${i}`, label: `k${i}`, color: LAYERS[i].color, rows: flat(midnight, v) }))} />,
  ))
  assert.deepEqual(card(12, 0), ['#111111'])
  assert.deepEqual(card(12, 3), ['#111111', '#222222'])
  assert.ok(card(0, 0).length > 0, 'a stack that stands at zero is still a reading')
})

// ---- the pages that draw their own ----

// The page samples from the clock, so its range is made around it: one bucket
// that has begun, and the rest of an hour that has not.
const NOW = BASE_TIME.getTime()
const justBegun = [0, 60_000].map(back => ({ kind: 'absolute', from: NOW - (NOW % 60_000) - back, to: NOW - (NOW % 60_000) - back + 3_600_000 }))
  .find(range => resolveWindow(range).pastBuckets.length === 1)
const detail = timeRange => draw(
  <ServiceOverview serviceId="order-service" serviceSubTab="detail" timeRange={timeRange} setTimeRange={() => {}} setServiceSubTab={() => {}} onOpenLink={() => {}} setToast={() => {}} />,
)
// One chart's markup: from its Expand button to the next one's.
const chartIn = (out, title) => out.slice(out.indexOf(`title="Expand ${title}"`)).split(/title="Expand /)[1]

test('the service page marks a lone reading on its latency, RPM, Error % and Apdex charts', () => {
  assert.ok(justBegun, 'a range with one bucket behind now')
  const out = detail(justBegun)
  assert.ok(dots(chartIn(out, 'Latency Drilldown')).length > 1)
  // One version serves at a time, so one dot, whichever others the stack holds.
  for (const title of ['RPM', 'Error %', 'Apdex']) assert.equal(dots(chartIn(out, title)).length, 1, title)
  assert.equal(new Set(['RPM', 'Error %', 'Apdex'].map(t => fills(chartIn(out, t))[0])).size, 1, 'in one colour, its version\'s')
})

test('so does its p90 view', () => {
  const { useState } = React
  // The view is the card's own state, and a server render has no presses.
  React.useState = initial => useState(initial === 'drilldown' ? 'p90' : initial)
  try {
    assert.equal(dots(chartIn(detail(justBegun), 'p90 Latency')).length, 1)
  } finally { React.useState = useState }
})

test('and a host\'s CPU and memory', () => {
  const out = draw(
    <InfraView goHome={() => {}} selectedHost="ip-10-0-142-133" setSelectedHost={() => {}} timeRange={justBegun} setTimeRange={() => {}} setToast={() => {}} onOpenLink={() => {}} onPlace={() => {}} />,
  )
  for (const title of ['CPU Used %', 'Memory Used %']) assert.equal(dots(chartIn(out, title)).length, 1, title)
})

test('a day of captures marks the one a restart left alone', () => {
  // The window ends on the first capture after a break.
  const day = 86_400_000
  const [found] = capturesOfService('payment-service', 'cpu', NOW - 1_800_000, NOW).flatMap((profile) => {
    const points = captureTrend(profile, '', NOW - 4 * day, NOW)
    const i = points.findIndex((p, k) => k > 60 && p.ms - points[k - 1].ms > 1.5 * CAPTURE_SEC * 1000)
    return i < 0 ? [] : [{ profile, last: points[i].ms }]
  })
  assert.ok(found, 'a host whose process was replaced')
  const trend = toMs => draw(
    <CaptureTrend profile={found.profile} sampleType="" unit="ns" fromMs={found.last - day} toMs={toMs} now={NOW}
      marks={[{ ms: found.last, label: 'Compared' }]} heading="CPU time" tip="" onPick={() => {}} />,
  )
  assert.equal(dots(trend(found.last + 1000)).length, 1)
  assert.equal(dots(trend(found.last - CAPTURE_SEC * 1000)).length, 0)
})
