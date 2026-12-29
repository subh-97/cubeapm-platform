// The app shell's way past the sidebar: "Skip to content" is the first thing
// Tab reaches on every page, and it points at the main column, which can take
// focus. Where focus goes when the page changes needs a DOM, and is checked in
// the running app.
//
// Then what an address draws. App holds no copy of the route, so the first
// render of a pasted link has to be the page it names, with its sidebar item
// lit. Pages with their own bundle are lazy, and a server render stops at what
// is drawn while one loads.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { services } from '@/data/services'
import { endpointsOf } from '@/data/endpoints'
import { serviceUrl, profileUrl } from '@/utils/route'
import App from './App.jsx'

// The shell is drawn only for a signed-in reader, and App reads that from
// localStorage, which node has only behind a flag.
const stored = new Map([['cubeapm-auth', 'true']])
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => { stored.set(key, String(value)) },
    removeItem: key => { stored.delete(key) },
  },
})

// Two warnings are a server render's, not the app's (BrowserView.test.js says
// the same): a chart's frame has no size to draw at, and the pages settle in
// layout effects a server render skips. Anything else still reaches the console.
const EXPECTED = /width\(\d+\) and height\(\d+\) of chart|useLayoutEffect does nothing on the server/
function render(url) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try {
    return renderToStaticMarkup(<MemoryRouter initialEntries={[url]}><App /></MemoryRouter>)
  } finally {
    Object.assign(console, { warn, error })
  }
}

// Every tag a Tab press can stop on: a link with an href, a form control, or
// anything with a tabindex of 0 or more (the sidebar's items are divs).
const TABBABLE = /<(?:a\s[^>]*\bhref="|button\b|input\b(?![^>]*type="hidden")|select\b|textarea\b|[a-z]+\s[^>]*\btabindex="\d+")[^>]*>/
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null

const PAGES = ['/home', serviceUrl(services[0].id), '/logs']

for (const url of PAGES) {
  test(`the first Tab stop is "Skip to content", ahead of the sidebar (${url})`, () => {
    const out = render(url)
    const first = out.match(TABBABLE)
    assert.ok(first, 'something on the page takes Tab')
    assert.equal(attr(first[0], 'class'), 'skip-link')
    assert.match(out.slice(first.index), /^<a [^>]*>Skip to content<\/a>/)
    assert.ok(first.index < out.indexOf('<nav'), 'the link comes before the sidebar')
  })

  test(`the skip link points at the main column, which can take focus but is no Tab stop (${url})`, () => {
    const out = render(url)
    const link = out.match(/<a [^>]*class="skip-link"[^>]*>/)[0]
    assert.equal(attr(link, 'href'), '#main-content')

    const targets = out.match(/<[a-z]+ [^>]*\bid="main-content"[^>]*>/g) ?? []
    assert.equal(targets.length, 1, 'one element carries the id')
    assert.match(targets[0], /^<main /, 'it is the main landmark')
    assert.equal(attr(targets[0], 'tabindex'), '-1')
    assert.equal(out.match(/<main\b/g).length, 1, 'the app has one main landmark')

    // The main column holds the one floating card, and not the sidebar.
    const start = out.indexOf(targets[0])
    const end = out.indexOf('</main>')
    const card = out.indexOf('class="surface-card')
    assert.ok(start < card && card < end, 'the surface card is inside it')
    assert.ok(out.indexOf('</nav>') < start, 'the sidebar is not')
  })
}

// ---------- The page an address draws ----------

// The sidebar item that is lit, by its label.
const lit = out => out.match(/class="nav-item active"[^>]*>.*?<span class="nav-text">([^<]*)</)?.[1] ?? null

const ARRIVING = [
  ['/synthetic', 'Monitors', 'Loading Monitors'],
  ['/synthetic/16', 'Monitors', 'Loading Monitors'],
  ['/synthetic/new?clone=16', 'Monitors', 'Loading Monitors'],
  ['/synthetic/16/edit', 'Monitors', 'Loading Monitors'],
  ['/profiles', 'Profiles', 'Loading profiles…'],
  [profileUrl('1791403390990000000:8f2c1a90be44d713'), 'Profiles', 'Loading profiles…'],
  ['/profiles/diff', 'Profiles', 'Loading profiles…'],
  ['/mobile?service=Cubedemo+Shop&tab=errors', 'Mobile', 'Loading Mobile'],
  ['/slo?tab=error', 'SLO', 'Loading SLOs'],
  ['/traces/sampling?service=payment-service', 'Traces', 'Loading Smart sampling'],
  ['/alerts', 'Alerts', 'Loading Alerts'],
  ['/dashboards', 'Dashboard', 'Loading dashboards…'],
]

// All of them at once, before any test yields: a first render starts the page's
// code loading, and one drawn after it has arrived is the page, not the wait.
const arriving = new Map(ARRIVING.map(([url]) => [url, render(url)]))

for (const [url, item, wait] of ARRIVING) {
  test(`${url} lights ${item} and says what it is waiting for`, () => {
    const out = arriving.get(url)
    assert.equal(lit(out), item)
    assert.ok(out.includes(wait), wait)
  })
}

test('Mobile Traces is not Mobile', () => {
  assert.equal(lit(render('/mobile-traces')), 'MTraces')
})

test('Traces leads to Smart sampling, and the explorers over other data do not', () => {
  const link = out => out.match(/<a href="\/traces\/sampling"[^>]*>.*?<\/a>/s)?.[0].replace(/<[^>]+>/g, '')
  assert.equal(link(render('/traces')), 'Sampling')
  assert.equal(link(render('/mobile-traces')), undefined)
})

test('a trace keeps the page it was opened from lit', () => {
  const from = (view, label, url) => ({ pathname: '/trace/4bf92f3577b34da6a3ce929d0e0e4736', state: { from: { view, label, url } } })
  assert.equal(lit(render('/trace/4bf92f3577b34da6a3ce929d0e0e4736')), 'Traces')
  assert.equal(lit(render(from('mobile', 'Mobile', '/mobile?tab=errors'))), 'Mobile')
  assert.equal(lit(render(from('profiles', 'Profiles', '/profiles'))), 'Profiles')
  assert.equal(lit(render(from('browser', 'Browser', '/browser'))), 'Browser')
  assert.equal(lit(render(from('sampling', 'Smart sampling', '/traces/sampling'))), 'Traces')
})

test('Investigation is the one item still to come', () => {
  const out = render('/home')
  const off = [...out.matchAll(/class="nav-item disabled"[^>]*>.*?<span class="nav-text">([^<]*)</g)].map(m => m[1])
  assert.deepEqual(off, ['Investigation'])
})

// ---------- The Detail tab's endpoint ----------

const endpointShown = out => out.match(/class="endpoint-strip.*?<\/button>/s)?.[0].replace(/<[^>]+>/g, ' ') ?? ''

test('the Detail tab opens on the endpoint its address names', () => {
  const [, second] = endpointsOf('payment-service')
  assert.ok(endpointShown(render(serviceUrl('payment-service', 'detail', second.endpoint))).includes(second.endpoint))
})

test('a Detail tab whose address names none, or another service\'s, opens on the service\'s first', () => {
  const [first] = endpointsOf('order-service')
  for (const url of [serviceUrl('order-service', 'detail'), serviceUrl('order-service', 'detail', 'POST /v1/payments')]) {
    assert.ok(endpointShown(render(url)).includes(first.endpoint), url)
  }
})

// ---------- Infrastructure's sources ----------

const rows = out => [...out.matchAll(/<(\w+)([^>]*class="svc-sidebar-item[^>]*)>.*?<span class="svc-sidebar-name">([^<]*)</gs)]
  .map(([, tag, attrs, name]) => ({ tag, attrs, name }))

test('every source is a button, so Tab reaches Kafka and Nginx, and the open one says so', () => {
  const all = rows(render('/infrastructure?tab=kafka'))
  assert.ok(all.length > 15)
  for (const r of all) assert.equal(r.tag, 'button', r.name)
  assert.deepEqual(all.filter(r => r.attrs.includes('aria-current="true"')).map(r => r.name), ['Kafka'])
  assert.deepEqual(all.filter(r => r.attrs.includes('aria-expanded="false"')).map(r => r.name), ['AWS', 'GCP', 'Kubernetes'])
})

test('a source with nothing connected keeps its Tab stop and says why', () => {
  const off = rows(render('/infrastructure')).filter(r => r.attrs.includes('aria-disabled="true"'))
  assert.ok(off.some(r => r.name === 'Memcached'))
  assert.ok(!off.some(r => ['Host', 'Kafka', 'Nginx', 'PostgreSQL', 'Queues', 'RabbitMQ', 'Redis', 'MySQL'].includes(r.name)))
  for (const r of off) {
    assert.ok(r.attrs.includes(`title="${r.name} - no data connected yet"`), r.name)
    assert.doesNotMatch(r.attrs, /tabindex|\sdisabled=/, r.name)
  }
})

const source = out => out.match(/class="svc-sidebar-item active"[^>]*>.*?<span class="svc-sidebar-name">([^<]*)</s)?.[1] ?? null

test('a Kafka or Nginx address lights its source, production\'s spelling included', () => {
  assert.equal(source(render('/infrastructure?tab=kafka&section=my-kafka-cluster')), 'Kafka')
  assert.equal(source(render('/infrastructure?tab=nginx')), 'Nginx')
  assert.equal(source(render('/infra?tab=kafka&account=1&time=24h')), 'Kafka')
  assert.equal(lit(render('/infrastructure?tab=kafka')), 'Infrastructure')
  assert.equal(source(render('/infrastructure')), 'Host')
  assert.equal(source(render('/infrastructure/postgresql')), 'PostgreSQL')
})

test('a message queue\'s address lights its source, and opens the group it is listed in', () => {
  assert.equal(source(render('/infrastructure?tab=queues')), 'Queues')
  assert.equal(source(render('/infrastructure?tab=rabbitmq&section=rabbitmq-prod')), 'RabbitMQ')
  assert.equal(source(render('/infra?tab=rabbitmq&time=24h')), 'RabbitMQ')
  for (const [tab, name] of [['aws-amq', 'AmazonMQ'], ['aws-msk', 'MSK']]) {
    const all = rows(render(`/infrastructure?tab=${tab}`))
    assert.deepEqual(all.filter(r => r.attrs.includes('aria-current="true"')).map(r => r.name), [name])
    const heads = all.filter(r => r.attrs.includes('aria-expanded='))
    assert.deepEqual(heads.map(r => [r.name, r.attrs.includes('aria-expanded="true"')]), [['AWS', true], ['GCP', false], ['Kubernetes', false]])
  }
  // The list reads A to Z, and nothing opens a group by itself elsewhere.
  const names = rows(render('/infrastructure?tab=queues')).map(r => r.name)
  assert.deepEqual(names.slice(names.indexOf('PostgreSQL'), names.indexOf('Redis') + 1), ['PostgreSQL', 'Queues', 'RabbitMQ', 'Redis'])
  assert.ok(!names.includes('MSK'))
})
