// The SLO page (docs/slo/DESIGN.md 3.1 to 3.3, 4), rendered from an address the
// way a cold load or a pasted production link renders it. Risks: a verdict said
// in colour alone, an incident below a quiet row, an endpoint's link that
// forgets the endpoint, a period nobody can tab to, and a figure with no
// request behind it. What a click does is checked in the running app; how a
// figure is counted, in data/slo.test.js.
//
// Nothing here holds only at one hour: no day's share, no time left.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { services } from '@/data/services'
import { endpointsOf } from '@/data/endpoints'
import { serviceUrl } from '@/utils/route'
import SloView from './SloView.jsx'

const noop = () => {}
const EXPECTED = /useLayoutEffect does nothing on the server/
function page(search = '') {
  const { error } = console
  console.error = (...args) => { if (!EXPECTED.test(String(args[0]))) error(...args) }
  try {
    return renderToStaticMarkup(
      <MemoryRouter initialEntries={[`/slo${search}`]}>
        <SloView goHome={noop} setTimeRange={noop} setToast={noop} onOpenLink={noop} />
      </MemoryRouter>,
    )
  } finally {
    console.error = error
  }
}
const decode = s => s.replaceAll('&amp;', '&').replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>')
const text = html => decode(html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, ''))
const attr = (tag, name) => { const v = tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]; return v == null ? undefined : decode(v) }
const rowsOf = html => (html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1].match(/<tr[\s\S]*?<\/tr>/g) ?? []).map(r => r.match(/<td[\s\S]*?<\/td>/g))
const heads = html => html.match(/<thead>([\s\S]*?)<\/thead>/)[1].match(/<th[\s\S]*?<\/th>/g)
const headText = th => text(th).split('|')[0]
const tabs = html => html.match(/<button[^>]*role="tab"[^>]*>[\s\S]*?<\/button>/g)
const nameOf = row => text(row[0]).split('|')[0]
const nudge = html => html.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? ''

const SCREENS = ['', '?tab=error', '?tab=downtime', '?tab=error&service=payment-service', '?service=notify-service', '?tab=error&last=40&per=months', '?last=20&per=weeks&tab=downtime', '?service=foo', '?tab=error&state=missed', '?drawer=targets', '?service=payment-service&endpoint=POST%20%2Fv1%2Fpayments']

test('every screen is whole: no figure that is not one, no icon without a name, no id twice', () => {
  for (const s of SCREENS) {
    const html = page(s)
    assert.doesNotMatch(html, /NaN|undefined|\[object|Infinity|null/, s)
    for (const b of html.match(/<button[\s\S]*?<\/button>/g)) {
      assert.ok(text(b).replaceAll('|', '').trim() || attr(b, 'aria-label') || attr(b, 'title'), `${s}: ${b.slice(0, 120)}`)
    }
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])
    assert.equal(new Set(ids).size, ids.length, `${s}: ${ids.filter((id, i) => ids.indexOf(id) !== i)}`)
    assert.doesNotMatch(text(html), /—|\b\d+ min\b/, `${s}: plain punctuation, and durations as 50m`)
  }
})

test('production\'s three tabs, its default, and what is in trouble beside each', () => {
  const html = page()
  assert.deepEqual(tabs(html).map(t => text(t)), ['Latency|1 missed', 'Error|1 at risk', 'Downtime'])
  assert.equal(attr(tabs(html).find(t => attr(t, 'aria-selected') === 'true'), 'data-tab'), 'latency')
  assert.match(html, /role="tabpanel" aria-labelledby="slo-tab-latency"/)
  assert.doesNotMatch(html, /time-btn/, 'the page has a period of its own')
  assert.match(html, /Updated/)
  assert.match(html, /Default targets/)
})

test('all services, worst first, each with a state in words', () => {
  for (const [search, first] of [['', 'order-service'], ['?tab=error', 'payment-service']]) {
    const rows = rowsOf(page(search))
    assert.equal(rows.length, services.length)
    assert.equal(nameOf(rows[0]), first, search)
    assert.deepEqual(rows.map(nameOf).sort(), services.map(s => s.id).sort())
  }
  const [pay] = rowsOf(page('?tab=error'))
  assert.match(text(pay[0]), /^payment-service\|1 of 5 endpoints$/)
  assert.match(text(pay[1]), /^At risk\|Burning \d+× too fast$/)
  assert.match(pay[1], /alr-chip loud critical/)
  assert.equal(text(pay[2]), '1%|1 own target')
  assert.match(text(pay[3]), /^\d+(\.\d)?%\|POST \/v1\/payments, target 0\.1%$/)
  assert.match(text(pay[4]), /\|\d of 5 over$/, 'today says how many of its endpoints are over')
  const demo = rowsOf(page('?tab=error')).find(r => nameOf(r) === 'demo-nodejs-service')
  assert.equal(text(demo[0]), 'demo-nodejs-service|2 endpoints')
  assert.equal(text(demo[2]), '0.5%|Global default')
  const [order] = rowsOf(page())
  assert.match(text(order[1]), /^Missed$/)
  assert.equal(text(order[3]), 'None left|POST /v1/order/bulk-sync', 'its target is the service\'s own, one column back')
})

test('the period in progress is marked, and the rest are dated newest first', () => {
  const labels = html => heads(html).slice(4).map(headText)
  const days = labels(page('?tab=error'))
  assert.equal(days.length, 8)
  assert.equal(days[0], 'Today so far')
  assert.ok(days.slice(1).every(l => /^[A-Z][a-z]{2} \d{1,2}$/.test(l)), days.join())
  assert.equal(labels(page('?tab=error&last=3&per=weeks'))[0], 'This week so far')
  assert.match(labels(page('?tab=error&last=3&per=months'))[0], /^[A-Z][a-z]+ so far$/)
  assert.equal(labels(page('?last=3&per=months')).length, 4)
  assert.match(page('?per=months&last=40'), /The record starts on [A-Z][a-z]+ \d+, \d{4}, so \d+ of the 40 months asked for have nothing to show\./)
  assert.doesNotMatch(page('?last=40'), /The record starts/)
})

test('the notice names the one objective that is news, on every tab, in its own colour', () => {
  for (const s of ['', '?tab=error', '?tab=downtime', '?tab=error&service=payment-service']) {
    const n = nudge(page(s))
    assert.match(n, /class="home-nudge critical" aria-label="Error budgets burning now"/, s)
    assert.match(text(n), /POST \/v1\/payments\| on \|payment-service\| is burning its \|error\| budget \|\d+×\| too fast/)
    assert.match(text(n), /\d+(\.\d)?% left, \d+(\.\d)?% an hour ago/)
    assert.equal(attr(n.match(/<a [^>]*>/)[0], 'href'), serviceUrl('payment-service', 'detail', 'POST /v1/payments'))
    assert.doesNotMatch(n, /bulk-sync/, 'a target nobody has ever met is not news')
  }
  assert.equal(nudge(page('?service=order-service')), '', 'nor is another service\'s fire')
})

test('one service: its endpoints, each a link that carries the endpoint, each period a button', () => {
  const html = page('?tab=error&service=payment-service')
  const rows = rowsOf(html)
  assert.equal(headText(heads(html)[0]), 'Endpoint')
  assert.deepEqual(rows.map(nameOf).sort(), endpointsOf('payment-service').map(e => e.endpoint).sort())
  assert.equal(nameOf(rows[0]), 'POST /v1/payments')
  for (const r of rows) {
    const href = attr(r[0].match(/<a[^>]*>/)[0], 'href')
    assert.equal(href, serviceUrl('payment-service', 'detail', nameOf(r)))
    assert.match(href, /&endpoint=/)
    for (const td of r.slice(4)) {
      const button = td.match(/<button[^>]*>/)[0]
      assert.equal(attr(button, 'tabindex'), undefined, 'reached with Tab')
      assert.match(attr(button, 'title'), / requests failed \([<\d.]+%\)\. Target [\d.]+%\. Opens this endpoint on that day\.$/)
    }
    assert.match(attr(r[2].match(/<button[^>]*>/)[0], 'title'), /^Edit SLO for /)
  }
  assert.equal(text(rows[0][2]), '0.1%|Own target')
  assert.match(text(rows[0][3]), /% an hour ago$/)
  assert.match(html, /<a href="\/slo\?tab=error">SLO<\/a>/, 'the crumb leads back')
})

test('colour never says it alone', () => {
  for (const s of ['?tab=error&service=payment-service', '?service=order-service']) {
    const hued = [...page(s).matchAll(/<span class="slo-share (critical|warning)">([\s\S]*?)<\/span><\/span>/g)].filter(m => /%/.test(m[2]))
    assert.ok(hued.length > 0, s)
    for (const [, status, inner] of hued) assert.ok(inner.includes(status === 'critical' ? 'over target' : 'close to target'), inner)
  }
})

test('an objective left out is said to be, and is not judged', () => {
  const row = rowsOf(page('?service=notify-service')).find(r => nameOf(r) === 'POST /v1/notify/bulk-sync')
  assert.equal(text(row[1]), 'Not counted')
  assert.equal(text(row[2]), 'Not counted|Own target')
  assert.equal(text(row[3]), '-')
  assert.doesNotMatch(row.slice(4).join(''), /critical|warning/)
  assert.match(page('?service=notify-service'), /role="radio"[^>]*>Not counted</, 'and can be filtered to')
  assert.doesNotMatch(page('?service=order-service'), /role="radio"[^>]*>Not counted</)
})

test('the state filter narrows the rows, and an empty answer says which question it was', () => {
  assert.deepEqual(rowsOf(page('?tab=error&state=at-risk')).map(nameOf), ['payment-service'])
  const none = page('?tab=error&state=missed')
  assert.match(text(none), /No service has missed its target on errors\.\|Show all/)
  assert.match(text(page('?tab=error&service=order-service&state=at-risk')), /No endpoint of order-service is at risk on errors\./)
})

test('downtime is CubeAPM\'s own: one row, no filters, and it says so', () => {
  const html = page('?tab=downtime&service=payment-service&state=missed&per=months&last=6')
  const rows = rowsOf(html)
  assert.equal(rows.length, 1)
  assert.equal(nameOf(rows[0]), 'CubeAPM')
  assert.match(text(rows[0][3]), /%\|\d+m of 40m$/)
  assert.match(text(html), /Minutes CubeAPM itself was down\. Your services and monitors are not counted here\./)
  assert.doesNotMatch(html, /aria-label="State"|slo-service|<td[^>]*><button[^>]*slo-cell-btn/)
  assert.match(html, /title="Down for \d+m in [A-Z][a-z]+ \d{4}\."/)
})

test('an unknown service is an answer, not a table of nothing', () => {
  const html = page('?service=foo')
  assert.match(text(html), /No service called \|foo\|It may have been renamed, or it has never reported\.\|Show all services/)
  assert.doesNotMatch(html, /<table/)
})

test('the address opens the drawers', () => {
  assert.match(text(page('?tab=error&drawer=targets')), /Applies to\|/)
  assert.match(text(page('?service=payment-service&endpoint=POST%20%2Fv1%2Fpayments')), /SLO for POST \/v1\/payments/)
  assert.doesNotMatch(page('?service=order-service&endpoint=POST%20%2Fv1%2Fpayments'), /role="dialog"/, 'not one the service does not have')
})
