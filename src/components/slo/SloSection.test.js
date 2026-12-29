// The Detail tab's "Service level objectives" (docs/slo/DESIGN.md 3.6). Risks: a
// router hook, which would break the service page's own tests; a figure that
// parts from the SLO page's; a severity hue on a line; and a rule's state said
// in other words than its own page uses.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { alertsSeed } from '@/data/alerts'
import { endpointBudgets } from '@/data/slo'
import { resolveWindow } from '@/data/timeWindow'
import { serviceUrl } from '@/utils/route'
import { leftText, spentText } from '@/utils/slo/sloFormat'
import SloSection from './SloSection.jsx'

const noop = () => {}
const EXPECTED = /width\(\d+\) and height\(\d+\) of chart|useLayoutEffect does nothing on the server/
function section(serviceId, endpoint, range = { kind: 'preset', value: '1h' }) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try {
    return renderToStaticMarkup(<SloSection serviceId={serviceId} endpoint={endpoint} win={resolveWindow(range)} syncId="t" onFocus={noop} onOpenLink={noop} setToast={noop} />)
  } finally {
    Object.assign(console, { warn, error })
  }
}
const text = html => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replaceAll('&#x27;', "'")
const PAY = ['payment-service', 'POST /v1/payments']
const half = (html, name) => html.match(new RegExp(`<section class="slo-half" aria-label="${name} objective">[\\s\\S]*?</section>`))[0]
const { slos, sloTargets } = alertsSeed()

test('the endpoint under fire: its state, what is left, how fast, and both of its rules', () => {
  const html = section(...PAY)
  const { error, latency } = endpointBudgets(...PAY, { slos, sloTargets })
  assert.match(text(html), /Service level objectives\|last 28 days\|Edit SLO/)
  const errors = text(half(html, 'Errors'))
  assert.ok(errors.includes(`At risk|Errors|${leftText(error.budget.left)}`), errors)
  assert.match(errors, /At most 0\.1% may fail\. Own target\./)
  assert.match(errors, /Burning \d+× too fast\. Runs out in (about \d|under 5m)[\dhmd ]* at the last 5 minutes' rate\./)
  assert.match(errors, /Fast burn\|Firing\|Slow burn\|Firing/)
  assert.ok(errors.includes(`Error budget spent|${spentText(error.budget.spent)}`), 'the chart ends on the figure beside its name')
  const slow = text(half(html, 'Latency'))
  assert.ok(slow.includes(`On track|Latency|${leftText(latency.budget.left)}`), slow)
  assert.match(slow, /At most 5% over 500 ms\. Own target\./)
  assert.match(slow, /Fast burn\|Normal\|Slow burn\|Normal/)
})

test('every way out is a real address', () => {
  const html = section(...PAY)
  const hrefs = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&'))
  assert.deepEqual(hrefs.slice(0, 4), ['/alerts/9011', '/alerts/9012', '/alerts/9013', '/alerts/9014'])
  assert.equal(hrefs[4], '/slo?tab=error&service=payment-service')
  assert.match(hrefs[5], /^\/errors\?service=payment-service&endpoint=POST/)
  assert.doesNotMatch(serviceUrl(...PAY), /slo/)
})

test('no alerts, a target that has never been met, and an objective left out', () => {
  assert.match(text(section('payment-service', 'GET /v1/payments/:id')), /At most 1% may fail\. Service default\.\|No burn-rate alerts\./)
  const bulk = section('order-service', 'POST /v1/order/bulk-sync')
  assert.match(text(half(bulk, 'Latency')), /Missed\|Latency\|None left\| [\d,]+% spent/)
  assert.match(bulk, /href="\/slo\?service=order-service"/, 'the table that has something to say about it')
  const skipped = half(section('notify-service', 'POST /v1/notify/bulk-sync'), 'Latency')
  assert.match(text(skipped), /Not counted\|Latency\|Latency is not counted here\|Slow requests on this endpoint are left out of the SLO page\.\|Edit SLO/)
  assert.doesNotMatch(skipped, /runtime-chart-card/)
})

test('nothing is drawn that is not a figure, at any range, and nothing for an endpoint that is not there', () => {
  for (const value of ['1h', '7d']) assert.doesNotMatch(section(...PAY, { kind: 'preset', value }), /NaN|undefined|null/)
  assert.equal(section('order-service', 'POST /v1/payments'), '')
})
