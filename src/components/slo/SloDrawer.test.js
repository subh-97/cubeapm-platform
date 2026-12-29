// The two drawers targets are set in (docs/slo/DESIGN.md 3.4, 3.5), as they
// open. Risks: a blank box that does not say what it stands for, two blocks of
// receivers that share an id, a promise worked out wrong, and an alert that can
// never fire sold as one that can. What may be saved is targetDrafts.test.js's;
// typing, asking before edits are lost, and Undo are checked in the page.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { alertsSeed } from '@/data/alerts'
import { services } from '@/data/services'
import { useAlerts } from '@/hooks/useAlerts'
import SloDrawer from './SloDrawer.jsx'
import SloTargetsDrawer from './SloTargetsDrawer.jsx'

const noop = () => {}
const EXPECTED = /useLayoutEffect does nothing on the server/
function render(node) {
  const { error } = console
  console.error = (...args) => { if (!EXPECTED.test(String(args[0]))) error(...args) }
  try { return renderToStaticMarkup(node) } finally { console.error = error }
}
const text = html => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replaceAll('&#x27;', "'")
const seed = alertsSeed()

function One({ service, endpoint, slos }) {
  const alerts = useAlerts()
  return <SloDrawer service={service} endpoint={endpoint} alerts={slos ? { ...alerts, slos } : alerts} onClose={noop} onSaved={noop} />
}
const drawer = (service, endpoint, patch) => render(
  <One service={service} endpoint={endpoint} slos={patch && seed.slos.map(s => (s.service === service && s.endpoint === endpoint ? { ...s, ...patch } : s))} />,
)
const PAY = ['payment-service', 'POST /v1/payments']
const chosen = html => [...html.matchAll(/aria-checked="true"[^>]*class="seg active"[^>]*>([^<]+)</g)].map(m => m[1])

test('an endpoint with targets of its own: its figures, what they promise and what they would have meant', () => {
  const html = drawer(...PAY)
  const said = text(html)
  assert.match(said, /SLO for POST \/v1\/payments/)
  assert.deepEqual(chosen(html), ['Own target', 'Own target'])
  assert.match(html, /id="ae-field-error-budget"[^>]*value="0.1"/)
  assert.match(html, /id="ae-field-latency-threshold"[^>]*value="500"/)
  assert.match(said, /99\.9% of requests must succeed\./)
  assert.match(said, /95% of the requests that succeed must answer within 500 ms\./)
  assert.equal(said.match(/With this target: [\d.]+% of the budget is spent, and \d of the last 7 days were over\./g)?.length, 2)
  assert.match(said, /Remove own targets/)
  assert.match(html, /<a class="[^"]*" href="https:\/\/sre\.google\/workbook\/alerting-on-slos\/" target="_blank" rel="noreferrer">How burn-rate alerts work/)
})

test('both blocks of receivers stand in one drawer, each its own', () => {
  const html = drawer(...PAY)
  const said = text(html)
  assert.match(said, /Critical: over 14\.4× the allowed rate for the last hour and the last 5 minutes\. That is about 2% of the budget in an hour\./)
  assert.match(said, /Warning: over 6× for the last 6 hours and the last 30 minutes\. That is about 5% of the budget in 6 hours\./)
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.includes('ae-field-fast-notify') && ids.includes('ae-field-slow-notify'))
  assert.doesNotMatch(said, /Notification Grouping|New receiver group/, 'neither belongs to a burn-rate rule')
})

test('an endpoint with nothing of its own says what it inherits and from whom', () => {
  const html = drawer('payment-service', 'GET /v1/payments/:id')
  const said = text(html)
  assert.deepEqual(chosen(html), ['Inherited', 'Inherited'])
  assert.match(said, /At most 1% of requests may fail\. From payment-service's default\./)
  assert.match(said, /At most 5% of requests may take over 300 ms\. From payment-service's default\./)
  assert.doesNotMatch(said, /Remove own targets|Receivers for/)
  assert.doesNotMatch(html, /id="ae-field-error-budget"/)
  assert.match(text(drawer('demo-nodejs-service', 'GET /v1/cart')), /At most 0\.5% of requests may fail\. From the default for all services\./)
})

test('an objective that is not counted says what that means, and with neither counted there is nothing to alert on', () => {
  assert.match(text(drawer('notify-service', 'POST /v1/notify/bulk-sync')), /Slow requests here are left out of every verdict, and no latency alerts are made\./)
  const neither = drawer(...PAY, { errorExcluded: true, slowExcluded: true })
  assert.match(text(neither), /Failures here are left out of every verdict, and no error alerts are made\./)
  assert.match(text(neither), /Count errors or latency first: there is nothing to alert on\./)
  assert.doesNotMatch(text(neither), /With this target/)
})

test('a budget too loose for an alert ever to fire says so', () => {
  const said = text(drawer(...PAY, { errorBudget: 10, slowBudget: 20 }))
  assert.match(said, /With a 10% error budget the fast alert cannot fire: if every request failed, the rate would be 10×\./)
  assert.doesNotMatch(said, /With a 10% error budget the slow alert/, '10× is over the slow one\'s 6×')
  assert.match(said, /With a 20% slow budget the slow alert cannot fire: if every request were slow, the rate would be 5×\./)
  assert.doesNotMatch(text(drawer(...PAY)), /cannot fire/)
})

const targets = (config = seed) => render(<SloTargetsDrawer config={config} focusOn={null} onSave={noop} onSaved={noop} onEndpoint={noop} onClose={noop} />)

test('the defaults: everyone\'s first, then every service, a blank showing what it stands for', () => {
  const html = targets()
  const rows = [...html.matchAll(/<th scope="row"[^>]*>([^<]+)</g)].map(m => m[1])
  assert.deepEqual(rows, ['All services', ...services.map(s => s.id)])
  const box = id => html.match(new RegExp(`<input id="ae-field-${id}"[^>]*>`))[0]
  assert.match(box('payment-service-errorBudget'), /value="1"/)
  for (const [key, shown] of [['errorBudget', '0.5'], ['slowThreshold', '250'], ['slowBudget', '5']]) {
    assert.match(box(`demo-nodejs-service-${key}`), new RegExp(`placeholder="${shown}" value=""`), key)
    assert.doesNotMatch(box(`global-${key}`), /placeholder/)
  }
  assert.match(box('global-downtimeBudget'), /value="0.1"/)
  assert.equal((html.match(/<input[^>]*>/g) ?? []).filter(i => !/aria-label="[^"]+"/.test(i)).length, 0, 'every box and tick has a name')
})

test('a side that is not counted turns its boxes off', () => {
  const html = targets({ ...seed, sloTargets: seed.sloTargets.map(t => (t.id === 'order-service' ? { ...t, slowExcluded: true } : t)) })
  assert.match(html, /<input id="ae-field-order-service-slowThreshold"[^>]*disabled=""/)
  assert.match(html, /<input id="ae-field-order-service-slowBudget"[^>]*disabled=""/)
  assert.doesNotMatch(html.match(/<input id="ae-field-order-service-errorBudget"[^>]*>/)[0], /disabled/)
})

test('with All services not counted, a service with nothing of its own is not ticked, and says why', () => {
  const html = targets({ ...seed, sloTargets: seed.sloTargets.map(t => (t.id === 'global' ? { ...t, errorExcluded: true, slowExcluded: true } : t)) })
  const tick = (id, what) => html.match(new RegExp(`<input[^>]*aria-label="Count ${id}&#x27;s ${what}"[^>]*>`))[0]
  assert.match(tick('payment-service', 'errors'), /checked=""/, 'it has a budget of its own')
  for (const what of ['errors', 'latency']) assert.doesNotMatch(tick('demo-nodejs-service', what), /checked=""/, what)
  // What is described is on the page, and names whose word it is on.
  const by = tick('demo-nodejs-service', 'latency').match(/aria-describedby="([^"]+)"/)[1]
  const said = html.match(new RegExp(`id="${by}"[^>]*>([^<]+)<`))[1]
  assert.equal(said, 'Latency: not counted, from All services. Enter both numbers to count it for this service.')
  // Its boxes stay open, since a number in them is how it is counted again, and promise nothing to inherit.
  const box = html.match(/<input id="ae-field-demo-nodejs-service-errorBudget"[^>]*>/)[0]
  assert.doesNotMatch(box, /disabled|placeholder/)
  assert.doesNotMatch(targets(), /not counted, from All services/)
})

test('the endpoints with a target of their own are listed with what they set, and nothing they inherit', () => {
  const said = text(targets())
  for (const line of ['payment-service · 0.1% errors, 5% over 500 ms', 'order-service · 0.4% errors', 'shipment-service · 10% over 8,000 ms', 'notify-service · 1% errors, latency not counted']) {
    assert.ok(said.replaceAll('|', '').includes(line), line)
  }
  assert.equal(said.match(/\|Edit SLO\|/g).length, 4)
})
