// The service page's chart cards carry Expand and Compare
// (docs/decisions/chart-compare-expand.md): every card whose ⋮ is a chart's
// has Expand beside it, in one corner where the bare ⋮ stood, and the Overview
// tab's loading skeletons hold that corner's shape with Expand disabled.
//
// Server-rendered, so only what the page draws before any click: the RED tab
// opens on its table (its four charts are LegendLineChart's, tested there),
// the Detail tab's latency card on its drilldown, and the Overview tab on its
// skeletons. What Compare draws for an earlier window is the cards' own
// derivations run for it, so the last test holds those to the earlier
// window's shape: the same buckets, and the same rows in the same order,
// which is what keeps a line its colour across the two charts.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import {
  seriesForWindow, versionBandsForWindow, latencyDrilldownForWindow, latencyDrilldownSeriesForWindow,
  latencyDrilldownTotalForWindow, services, redEndpointsForWindow, redEndpointSeriesForWindow, externalEndpointsForWindow,
  externalEndpointSeriesForWindow, dbEndpointsForWindow, dbEndpointSeriesForWindow, runtimeMetricsForWindow,
} from '@/data/services'
import { resolveWindow, shiftWindow } from '@/data/timeWindow'
import { endpointsOf, endpointFiguresForWindow } from '@/data/endpoints'
import { callsOf, hostOf } from '@/data/serviceCalls'
import { endpointDetail } from '@/data/endpointDetail'
import { buildTrace } from '@/data/traceDetail'
import { CHART_COMPARE_OPTIONS } from '@/components/charts/chartView'
import ServiceOverview from './ServiceOverview.jsx'

const RANGE = { kind: 'preset', value: '1h' }
const EXPECTED = /width\(\d+\) and height\(\d+\) of chart|useLayoutEffect does nothing on the server/

function page(tab, props = {}) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try {
    return renderToStaticMarkup(
      <ServiceOverview serviceId="payment-service" serviceSubTab={tab} timeRange={RANGE} setTimeRange={() => {}} setServiceSubTab={() => {}} onOpenLink={() => {}} setToast={() => {}} {...props} />,
    )
  } finally {
    Object.assign(console, { warn, error })
  }
}

// Every chart corner on the page: its title, whether its Expand opens the
// modal (a dialog), whether it is disabled, and the corner's markup.
const CORNER = /<span class="card-actions"><button type="button" class="card-expand-btn" title="Expand ([^"]+)" aria-label="Expand \1" ([a-z-]+="[a-z]+")( disabled="")?>.*?<\/button><button type="button" class="card-menu-btn" title="\1 options".*?<\/button><\/span>/g
const corners = html => [...html.matchAll(CORNER)].map(([markup, title, opens, disabled]) => ({
  title, dialog: opens === 'aria-haspopup="dialog"', disabled: !!disabled, markup,
}))

const RUNTIME_TITLES = [
  'CPU Used %', 'Memory Used (bytes)', 'Thread Count', 'Class Count', 'Heap Memory (bytes)',
  'Non-Heap Memory Pool Used (bytes)', 'Garbage Collection CPU Time', 'G1 Old Gen Heap (bytes)',
  'G1 Eden Space Heap (bytes)', 'G1 Survivor Space Heap (bytes)', 'Buffer Memory-direct (bytes)',
  'Buffer Memory-mapped (bytes)',
]
const SPLIT_TITLES = ['Response Time (avg)', 'RPM', 'Error %']

test('every chart card has Expand beside its ⋮, in the one corner the ⋮ stood in', () => {
  const expected = {
    detail: ['Latency Drilldown', 'RPM', 'Error %', 'Apdex', 'Error budget spent', 'Latency budget spent'],
    external: SPLIT_TITLES,
    db: SPLIT_TITLES,
    runtime: RUNTIME_TITLES,
  }
  for (const [tab, titles] of Object.entries(expected)) {
    const html = page(tab)
    const found = corners(html)
    assert.deepEqual(found.map(c => c.title), titles, tab)
    assert.ok(found.every(c => !c.disabled), `${tab}: every card has a chart to expand`)
    // No Expand outside a corner, and no chart header left with a bare ⋮.
    assert.equal((html.match(/class="card-expand-btn"/g) ?? []).length, titles.length, tab)
    for (const [, head] of html.matchAll(/<div class="clbl">(.*?)<\/div>/g)) {
      assert.match(head, /^<span class="clbl-text">.*?<\/span><span class="card-actions">/, `${tab}: ${head.slice(0, 60)}`)
    }
  }
})

// Every card's Expand opens the chart modal, and says so.
test('every card\'s Expand opens the modal', () => {
  for (const tab of ['overview', 'detail', 'external', 'db', 'runtime']) {
    const found = corners(page(tab))
    assert.ok(found.length > 0, tab)
    assert.ok(found.every(c => c.dialog), tab)
  }
})

test('the latency card\'s corner closes its head, after the view toggle, and the plot follows the head', () => {
  const html = page('detail')
  const drill = corners(html).find(c => c.title === 'Latency Drilldown')
  assert.ok(html.includes(`<span class="seg-info">`))
  assert.ok(html.includes(`</div></div>${drill.markup}</div><div class="drill2">`))
})

test('the Overview skeletons hold the real cards\' corners, with Expand disabled until there is a chart', () => {
  const skeleton = corners(page('overview'))
  assert.deepEqual(skeleton.map(c => c.title), ['Latency Drilldown', 'RPM', 'Error %', 'Apdex'])
  assert.ok(skeleton.every(c => c.disabled))
  // Byte for byte the corner the card replaces it with, but for `disabled`, so
  // nothing in the header moves at the reveal.
  const real = Object.fromEntries(corners(page('detail')).map(c => [c.title, c.markup]))
  for (const c of skeleton) assert.equal(c.markup.replace(' disabled=""', ''), real[c.title], c.title)
})

test('an earlier window gives every card\'s chart the same buckets, its rows in the same order', () => {
  const sameRows = (a, b, what) => assert.deepEqual(b.map(r => r.label ?? r.endpoint), a.map(r => r.label ?? r.endpoint), what)
  for (const value of ['1h', '1d']) {
    const win = resolveWindow({ kind: 'preset', value })
    const n = win.buckets.length
    for (const { label, sec } of CHART_COMPARE_OPTIONS) {
      const w = shiftWindow(win, sec)
      const at = `${value}, ${label}`

      // Latency Drilldown, both views.
      sameRows(latencyDrilldownForWindow(win), latencyDrilldownForWindow(w), `${at}: drilldown layers`)
      const layers = latencyDrilldownSeriesForWindow(w)
      sameRows(latencyDrilldownSeriesForWindow(win), layers, `${at}: drilldown series`)
      assert.deepEqual(layers.map(l => l.color), latencyDrilldownSeriesForWindow(win).map(l => l.color))
      for (const l of layers) assert.equal(l.series.length, n, `${at}: ${l.label}`)
      assert.equal(latencyDrilldownTotalForWindow(w).series.length, n)
      assert.equal(seriesForWindow(w).latencyP90.length, n)

      // RPM, Error % and Apdex: a band per deploy, coloured by its place.
      const bands = versionBandsForWindow(w)
      for (const key of ['rpm', 'errorRatePct', 'apdex']) {
        sameRows(versionBandsForWindow(win)[key], bands[key], `${at}: ${key} bands`)
        for (const b of bands[key]) assert.equal(b.series.length, n)
      }

      // The RED, External and DB charts: a line per row, coloured by its index.
      for (const [rows, sample] of [
        [redEndpointsForWindow, redEndpointSeriesForWindow],
        [externalEndpointsForWindow, externalEndpointSeriesForWindow],
        [dbEndpointsForWindow, dbEndpointSeriesForWindow],
      ]) {
        sameRows(rows(win), rows(w), `${at}: ${rows.name}`)
        for (const key of ['avg', 'rpm', 'errPct']) {
          const lines = sample(w, key)
          sameRows(rows(w), lines, `${at}: ${sample.name} ${key}`)
          for (const l of lines) assert.equal(l.series.length, n)
        }
      }

      // Runtime, for the whole fleet and for one host.
      for (const host of [null, 'ip-10-0-130-150']) {
        const rt = runtimeMetricsForWindow(w, host)
        assert.equal(rt.cpuPct.length, n, `${at}: runtime ${host}`)
        assert.equal(rt.heap.used.length, n)
      }
    }
  }
})

/* ── The Detail tab's endpoint, and the ways out ── */

const pickedEndpoint = html => html.match(/class="filter-select is-endpoint"[^>]*title="Endpoint: ([^"]+)"/)?.[1]
const figures = html => [...html.matchAll(/<div class="kpi-card ([a-z]+)"><div class="kpi-card-head"><span class="lbl">([^<]+)<\/span>[\s\S]*?<div class="score-fig val"[^>]*>([\s\S]*?)<\/div><\/div>/g)]
  .map(([, status, label, figure]) => ({ status, label, figure: figure.replace(/<[^>]+>/g, '').trim() }))

test('the Detail tab is about one of the service\'s own endpoints, its first when none of them is asked for', () => {
  const win = resolveWindow(RANGE)
  for (const id of ['payment-service', 'order-service', 'notify-service', 'demo-nodejs-service']) {
    const own = endpointsOf(id).map(e => e.endpoint)
    assert.equal(pickedEndpoint(page('detail', { serviceId: id })), own[0], id)
    // Another service's route is not one of this one's.
    const other = id === 'order-service' ? 'POST /v1/payments' : 'GET /v1/order'
    assert.equal(pickedEndpoint(page('detail', { serviceId: id, serviceEndpoint: other })), own[0], `${id}: ${other}`)

    const last = own.at(-1)
    const html = page('detail', { serviceId: id, serviceEndpoint: last })
    assert.equal(pickedEndpoint(html), last, id)
    const f = endpointFiguresForWindow(id, last, win)
    const said = Object.fromEntries(figures(html).map(c => [c.label, c.figure]))
    assert.ok(said['Requests / min'].startsWith(f.rpm.toFixed(2)), `${id}: ${said['Requests / min']}`)
    assert.ok(said['p90 Latency'].startsWith(String(f.p90)), `${id}: ${said['p90 Latency']}`)
    assert.ok(said['Error %'].startsWith(String(f.errPct)), `${id}: ${said['Error %']}`)
  }
})

// What a reader finds under the cards, as text.
const textOf = html => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ')
const hits = html => [...html.match(/<table class="ep-hits">([\s\S]*?)<\/table>/)[1].matchAll(/<td class="mono">([^<]*)<\/td><td class="num">([^<]*)<\/td>/g)].map(m => [m[1], Number(m[2])])

test('every panel under the cards is the endpoint\'s, for every service', () => {
  const win = resolveWindow(RANGE)
  for (const { id } of services) {
    for (const { endpoint } of endpointsOf(id)) {
      const html = page('detail', { serviceId: id, serviceEndpoint: endpoint })
      const f = endpointFiguresForWindow(id, endpoint, win)
      const total = textOf(html.match(/<div class="drill2-total"[\s\S]*?<\/div>/)[0])
      assert.match(total, new RegExp(`Total ${f.avg} ms`), `${id} ${endpoint}: ${total}`)
      assert.deepEqual(hits(html), callsOf(id, endpoint).map(c => [c.name, c.hits]), endpoint)
      const text = textOf(html)
      // Failed requests are dated by their instant and lead to a trace that
      // opens on it, never "2m ago".
      assert.doesNotMatch(text, /\d+[mh] ago/, `${id} ${endpoint}`)
      if (id === 'payment-service') {
        const rows = endpointDetail(id, endpoint).errors(win)
        assert.ok(rows.length > 0, endpoint)
        for (const r of rows) {
          assert.ok(text.includes(r.timestamp), `${endpoint}: ${r.timestamp}`)
          const trace = buildTrace(r.traceId)
          assert.ok(trace.spans.some(s => s.service === id && s.name === endpoint), `${endpoint}: its trace is this endpoint's`)
          assert.ok(Math.abs(trace.startTime - r.timeMs) < 1000, `${endpoint}: and opens on the moment the row is dated`)
        }
        continue
      }
      assert.ok(text.includes(hostOf(id)), `${id}: its own host`)
      // payment-service's panels: its layers, its calls, its hosts, its samples.
      for (const theirs of [/redis/i, /payments-primary/, /ip-10-0-142-/, /\/v1\/payments\/:id/]) {
        assert.doesNotMatch(text, theirs, `${id} ${endpoint}`)
      }
    }
  }
})

test('Requests with Errors says so where a service has none, and lists its own where it has', () => {
  for (const id of ['analytics-service', 'demo-nodejs-service']) assert.match(textOf(page('detail', { serviceId: id })), /No failed requests in the last 1 hour/, id)
  for (const id of ['payment-service', 'order-service', 'shipment-service', 'notify-service']) assert.doesNotMatch(textOf(page('detail', { serviceId: id })), /No failed requests/, id)
})

test('payment-service\'s endpoints are still the RED table\'s, in its order and with its figures', () => {
  const win = resolveWindow(RANGE)
  const red = redEndpointsForWindow(win)
  assert.deepEqual(endpointsOf('payment-service').map(e => e.endpoint), red.map(r => r.endpoint))
  for (const r of red) {
    const said = Object.fromEntries(figures(page('detail', { serviceEndpoint: r.endpoint })).map(c => [c.label, c.figure]))
    assert.ok(said['p90 Latency'].startsWith(String(r.p90)), r.endpoint)
  }
})

// Each layer's row as [name, the title of the button beside its figure], and
// null where it has none.
const layerButtons = html => html.split('<div class="drill2-row">').slice(1).map(row => [
  row.match(/class="drill2-label"[^>]*>([^<]*)</)[1], row.match(/<button type="button" class="drill2-go-btn" title="([^"]+)"/)?.[1] ?? null,
])

test('a drilldown layer opens the service or the source that answers it, and nothing where the app has no page for it', () => {
  const of = (id, endpoint) => layerButtons(page('detail', { serviceId: id, serviceEndpoint: endpoint }))
  assert.deepEqual(of('order-service', 'POST /v1/order'), [
    ['HTTP External (payment.cubedemo.com/v1/payments)', 'Open POST /v1/payments on payment-service'],
    ['DB mysql (cubedemo.abcdefgh.us-west-2.rds.amazonaws.com)', 'Open MySQL in Infrastructure'],
    ['DB postgresql (aurora-pg-insights)', 'Open aurora-pg-insights in Query Insights'],
    ['HTTP External (notify.cubedemo.com/v1/notify)', 'Open POST /v1/notify on notify-service'],
    ['App / internal', null],
  ])
  for (const s of services.filter(x => x.id !== 'payment-service')) {
    for (const { endpoint } of endpointsOf(s.id)) {
      for (const [name, title] of of(s.id, endpoint)) assert.doesNotMatch(title ?? '', /tab|External/, `${s.id} ${endpoint}: ${name}`)
    }
  }
  // payment-service's own calls are what its DB and External tabs list, but for
  // Stripe, which is on neither.
  const payments = Object.fromEntries(of('payment-service', 'POST /v1/payments'))
  assert.equal(payments['DB redis'], 'Open the DB tab')
  assert.equal(payments['HTTP External (api.twilio.com/2010-04-01/Messages.json)'], 'Open the External tab')
  assert.equal(payments['HTTP External (api.stripe.com/v1/charges)'], null)
  assert.equal(payments['App / internal'], null)
})

test('an endpoint that failed a few requests in sixty thousand never says 0%', () => {
  const at = new Date()
  const day = n => new Date(at.getFullYear(), at.getMonth(), at.getDate() - n).getTime()
  const timeRange = { kind: 'absolute', from: day(3), to: day(2) }
  const endpoint = 'GET /v1/payments/:id/status'
  const html = page('detail', { serviceEndpoint: endpoint, timeRange })
  assert.doesNotMatch(textOf(html), /No failed requests/, 'the panel lists some')
  assert.equal(figures(html).find(c => c.label === 'Error %').figure.replace(/\s/g, ''), '&lt;0.01%')
  const [table] = html.match(/>Infrastructure Correlation<[\s\S]*/)
  const cells = [...table.matchAll(/<tr><td class="mono"[\s\S]*?<\/tr>/g)].map(([row]) => [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1].replace(/<[^>]+>/g, '')))
  assert.equal(cells.length, 3)
  for (const row of cells) assert.equal(row[4], '&lt;0.01%', row.join(' '))
  // And the chart behind a host's cell is not a line at nothing.
  const win = resolveWindow(timeRange)
  const { hosts, hostSeries } = endpointDetail('payment-service', endpoint)
  for (const h of hosts(win)) assert.ok(hostSeries(win, h.host, 'errorRatePct').every(p => p.value > 0), h.host)
  // A service that failed nothing still says so.
  assert.equal(figures(page('detail', { serviceId: 'analytics-service', timeRange })).find(c => c.label === 'Error %').figure.replace(/\s/g, ''), '0%')
})

test('a host of a few requests a minute shows a decimal, so its hosts add up to the card', () => {
  const html = page('detail', { serviceEndpoint: 'PATCH /v1/payments/:id' })
  const text = textOf(html)
  assert.ok(text.includes('18.90'), 'the card')
  const rpm = [...html.matchAll(/ip-10-0-14\d-\d+[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim())
  assert.ok(rpm.includes('6.3'), rpm.join(', '))
})

test('the Runtime tab\'s strip leads to the service\'s profiles', () => {
  for (const id of ['payment-service', 'order-service']) {
    const [, end] = page('runtime', { serviceId: id }).match(/<div class="rt-scope">[\s\S]*?<span class="rt-scope-end">([\s\S]*?)<\/span><\/div>/)
    const [, href, words] = end.match(/^<a href="([^"]+)" title="[^"]+">([^<]+)<\/a>$/)
    assert.equal(words, `Profiles of ${id}`)
    assert.ok(href.startsWith('/profiles?') && href.includes(id), href)
    // No host picked, and the rail's hosts are payment-service's alone.
    assert.doesNotMatch(href, /host/)
  }
})
