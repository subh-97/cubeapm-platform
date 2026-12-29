// The Smart sampling page (docs/decisions/smart-sampling.md), rendered from an
// address the way a cold load or a pasted link renders it. Risks: figures on
// one screen that contradict each other, a dropped trace drawn as a link, a
// severity hue used for a reason, and a filter that changes only half the page.
// What a click does is checked in the running app; how a figure is counted, in
// data/sampling.test.js.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { services } from '@/data/services'
import { REFERENCE_WINDOW } from '@/data/timeWindow'
import { resolveTrace } from '@/data/traceResolvers'
import SamplingView from './SamplingView.jsx'

const noop = () => {}
const EXPECTED = /useLayoutEffect does nothing on the server/
function page(search = '', timeRange = { kind: 'preset', value: '1h' }) {
  const { error } = console
  const said = []
  console.error = (...args) => { if (!EXPECTED.test(String(args[0]))) said.push(args.join(' ')) }
  try {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={[`/traces/sampling${search}`]}>
        <SamplingView goHome={noop} timeRange={timeRange} setTimeRange={noop} setToast={noop} onOpenLink={noop} onOpenTrace={noop} />
      </MemoryRouter>,
    )
    assert.deepEqual(said, [], `no warning from ${search}`)
    return html
  } finally {
    console.error = error
  }
}
const decode = s => s.replaceAll('&amp;', '&').replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>')
const text = html => decode(html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, ''))
const attr = (tag, name) => { const v = tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]; return v == null ? undefined : decode(v) }
const rowsOf = html => html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1].match(/<tr[\s\S]*?<\/tr>/g).map(r => r.match(/<td[\s\S]*?<\/td>/g))
const cards = html => html.match(/<div class="kpi-card [\s\S]*?<\/div><\/div>/g)
const decisions = html => html.match(/<ul class="smp-list">([\s\S]*?)<\/ul>/)?.[1].match(/<li>[\s\S]*?<\/li>/g) ?? []
const number = s => Number(s.replaceAll(',', ''))

test('every screen is whole: no figure that is not one, no icon without a name, no id twice', () => {
  for (const s of ['', '?drawer=settings', '?service=foo', ...services.map(x => `?service=${x.id}`)]) {
    for (const value of ['5m', '1h', '7d', 'today']) {
      const html = page(s, { kind: 'preset', value })
      assert.equal(html.match(/NaN|undefined|\[object|Infinity/)?.[0], undefined, `${s} ${value}`)
      for (const b of html.match(/<button[\s\S]*?<\/button>/g)) {
        assert.ok(text(b).replaceAll('|', '').trim() || attr(b, 'aria-label') || attr(b, 'title'), `${s}: ${b.slice(0, 120)}`)
      }
      const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])
      assert.equal(new Set(ids).size, ids.length, s)
      assert.doesNotMatch(text(html), /—|!|AI-powered/, s)
    }
  }
})

test('the page says what it does, where it is and what does not depend on it', () => {
  const html = page()
  assert.match(text(html), /\|CubeAPM\|\/\|Traces\|\/\|Smart sampling\|/)
  // Every reason in the legend, and no more than is true: a count of traces does depend on it.
  assert.match(text(html), /keeps it when it is worth reading: it failed, it was slow for its endpoint, or its endpoint is a quiet one\. It keeps 1 in 50 of the rest\. Rates, errors and latency are counted before sampling and do not depend on it\./)
  assert.doesNotMatch(text(html), /no figure|would have kept/)
  assert.match(html, /Sampling settings/)
  assert.match(html, /All services/)
})

test('four bare cards, with the counts and the previous period in their hover text', () => {
  const four = cards(page())
  assert.match(four.map(c => text(c)).join('; '), /^Requests seen\|[\d.]+k; Traces kept\|\d+\.\d\|%; Error kinds kept\|(\d+) of \1; Slow requests kept\|100\|%$/)
  for (const c of four) {
    assert.match(attr(c, 'title'), /in the previous hour\.$/)
    assert.doesNotMatch(c, /kpi-change/)
  }
  // Which requests: payment-service answers more than its five endpoints here.
  assert.match(attr(four[0], 'title'), /^[\d,]+ requests to the 21 endpoints listed below, /)
  assert.match(attr(cards(page('?service=payment-service'))[0], 'title'), /^[\d,]+ requests to the 5 endpoints listed below, /)
  // Kinds of error and failed requests are two things, with two names.
  assert.match(attr(four[2], 'title'), /one that repeats keeps fewer: [\d,]+ of [\d,]+ failed requests\./)
  const head = page().match(/<thead>[\s\S]*?<\/thead>/)[0]
  assert.match(text(head), /Failed requests kept/)
  assert.doesNotMatch(text(head), /Errors kept/)
})

test('the strip, the legend and the table say one thing', () => {
  for (const search of ['', '?service=order-service']) {
    const html = page(search)
    const [kept, dropped] = [...html.match(/<div class="smp-strip-figs">([\s\S]*?)<\/div>/)[1].matchAll(/<b>([\d,]+)<\/b>/g)].map(m => number(m[1]))
    const reasons = [...html.match(/<ul class="smp-legend">([\s\S]*?)<\/ul>/)[1].matchAll(/<b>([\d,]+)<\/b>/g)].map(m => number(m[1]))
    assert.equal(reasons.length, 4)
    assert.equal(reasons.reduce((a, b) => a + b), kept)
    const at = search ? 1 : 2
    const cells = rowsOf(html).map(r => r.map(c => text(c)))
    // The table draws its first twenty rows, and the rest as it is scrolled.
    const sum = i => cells.reduce((a, r) => a + number(r[i]), 0)
    if (search) {
      assert.equal(sum(at), kept + dropped)
      assert.equal(sum(at + 1), kept)
    } else assert.ok(sum(at) <= kept + dropped && sum(at + 1) <= kept)
    assert.ok(kept < dropped / 5, 'most of it is dropped')
  }
})

test('worst first, and one service has no Service column of its own name', () => {
  const [first] = rowsOf(page())
  assert.equal(text(first[0]), 'payment-service')
  assert.equal(attr(first[0].match(/<a [^>]*>/)[0], 'href'), '/traces/sampling?service=payment-service')
  assert.match(attr(first[1].match(/<a [^>]*>/)[0], 'href'), /^\/service\/payment-service\?tab=detail&endpoint=/)
  const own = page('?service=payment-service')
  assert.doesNotMatch(own.match(/<thead>[\s\S]*?<\/thead>/)[0], />Service</)
  assert.equal(rowsOf(own).length, 5)
})

test('a kept decision is a link to its trace, and a dropped one is no link', () => {
  const list = decisions(page())
  assert.ok(list.length >= 6)
  assert.ok(list.some(li => /Dropped/.test(text(li))) && list.some(li => /\|Error\|/.test(text(li))) && list.some(li => /\|Slow\|/.test(text(li))))
  for (const li of list) {
    const href = attr(li.match(/<a [^>]*>/)?.[0] ?? '', 'href')
    if (/\|Dropped\|/.test(text(li))) { assert.equal(href, undefined); continue }
    assert.match(text(li), /\|Kept\|/)
    const id = href.replace('/trace/', '')
    assert.equal(resolveTrace(id).traceId, id)
  }
})

test('each decision has its time, and the list says when its five minutes were', () => {
  const times = html => decisions(html).map(li => text(li).match(/^(\d\d:\d\d:\d\d)\|(Kept|Dropped)\|/)?.[1])
  const now = page()
  assert.match(text(now), /Newest for each reason, last 5 minutes\|/)
  assert.ok(times(now).every(Boolean))
  const to = REFERENCE_WINDOW.end * 1000 - 30 * 60_000
  const past = page('', { kind: 'absolute', from: to - 20 * 60_000, to })
  assert.match(text(past), /Newest for each reason, last 5 minutes of the range\|/)
  const stamps = [...past.matchAll(/dateTime="([^"]+)"/gi)].map(m => Date.parse(m[1]))
  assert.ok(stamps.length === times(past).length && stamps.every(ms => ms <= to && ms >= to - 300_000))
})

test('the settings: both in production\'s words, and what they keep', () => {
  const html = page('?drawer=settings')
  const drawer = html.slice(html.indexOf('role="dialog"'))
  assert.match(drawer, /collector\.sampling\.disable: false/)
  assert.match(drawer, /collector\.sampling\.error-count: 0/)
  assert.match(text(drawer), /Off saves every trace\./)
  assert.match(text(drawer), /\|Dynamic\|Fixed number\|/)
  assert.match(text(drawer), /A change applies to new traces only\./)
  assert.match(text(drawer), /Last 1 hour, all services\|Now\|Traces kept\|[\d,]+ \(\d+\.\d%\)\|Failed requests kept\|[\d,]+ of [\d,]+/)
  assert.doesNotMatch(page(), /role="dialog"/)
})

test('a service nobody knows is answered, not guessed', () => {
  const html = page('?service=foo')
  assert.match(text(html), /No service called \|foo/)
  assert.match(html, /Show all services/)
  assert.doesNotMatch(html, /kpi-card/)
})
