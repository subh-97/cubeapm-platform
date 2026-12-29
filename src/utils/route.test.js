// The URL is the only copy of the route, so these cases are the ones a reload
// or a pasted link actually meets: a real service, a stale one, a tab that no
// longer exists, and the round trip back to the one spelling App keeps.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseRoute, routeUrl, serviceUrl, traceUrl, canonicalUrl, alertRuleUrl, alertEditorUrl, SERVICE_TABS,
  monitorUrl, monitorEditUrl, MONITORS_URL, MONITOR_NEW_URL, profileUrl, infraUrl, hasInfraPlace, SAMPLING_URL,
} from './route.js'
import { services } from '@/data/services'
import { endpointsOf } from '@/data/endpoints'
import { INFRA_SOURCE_INDEX } from '@/data/observability'

const first = services[0].id

test('a service path names that service, on Overview by default', () => {
  assert.deepEqual(parseRoute('/service/notify-service'),
    { view: 'service', serviceId: 'notify-service', serviceSubTab: 'overview', serviceEndpoint: '' })
})

test('the tab comes from the query string', () => {
  assert.equal(parseRoute('/service/notify-service', '?tab=red').serviceSubTab, 'red')
  for (const tab of SERVICE_TABS) {
    assert.equal(parseRoute('/service/notify-service', `?tab=${tab}`).serviceSubTab, tab)
  }
})

test('an unknown service falls back to the first, most severe one', () => {
  assert.equal(first, 'payment-service')
  assert.equal(parseRoute('/service/no-such-service').serviceId, first)
  assert.equal(parseRoute('/service/').serviceId, first)
})

test('an unknown tab falls back to Overview, including one the page dropped', () => {
  assert.equal(parseRoute('/service/notify-service', '?tab=bogus').serviceSubTab, 'overview')
  assert.equal(parseRoute('/service/notify-service', '?tab=traces').serviceSubTab, 'overview')
})

test('a trailing slash or extra segment still names the service', () => {
  assert.equal(parseRoute('/service/notify-service/').serviceId, 'notify-service')
  assert.equal(parseRoute('/service/notify-service/red').serviceId, 'notify-service')
})

test('the other pages parse from their paths', () => {
  assert.deepEqual(parseRoute('/logs'), { view: 'logs' })
  assert.deepEqual(parseRoute('/traces'), { view: 'traces' })
  assert.deepEqual(parseRoute('/mobile-traces'), { view: 'mtraces' })
  assert.deepEqual(parseRoute('/explore'), { view: 'explore' })
  assert.deepEqual(parseRoute('/errors'), { view: 'errors' })
  assert.deepEqual(parseRoute('/browser'), { view: 'browser' })
  assert.deepEqual(parseRoute('/infrastructure'), { view: 'infra' })
  assert.deepEqual(parseRoute('/trace/4bf92f3577b34da6'), { view: 'trace', traceId: '4bf92f3577b34da6' })
  assert.deepEqual(parseRoute('/home'), { view: 'home' })
  assert.deepEqual(parseRoute('/'), { view: 'home' })
  assert.deepEqual(parseRoute('/somewhere-else'), { view: 'home' })
})

test('a trace URL with no id is the Traces list', () => {
  assert.deepEqual(parseRoute('/trace/'), { view: 'traces' })
})

// A mobile trace is the one route whose dataset is in the query string, so
// these are the cases that decide whether a reload of one lands on the device's
// request or on a backend trace with the same id.
test('a mobile trace names its datasource; a backend trace has no such key', () => {
  assert.deepEqual(parseRoute('/trace/abc', '?datasource=mobile'),
    { view: 'trace', traceId: 'abc', datasource: 'mobile' })
  assert.deepEqual(parseRoute('/trace/abc', 'datasource=mobile'),
    { view: 'trace', traceId: 'abc', datasource: 'mobile' })
  assert.deepEqual(parseRoute('/trace/abc', ''), { view: 'trace', traceId: 'abc' })
  assert.deepEqual(parseRoute('/trace/abc', '?datasource=traces'), { view: 'trace', traceId: 'abc' })
})

test('an unknown datasource reads as the backend, with no key at all', () => {
  for (const q of ['?datasource=bogus', '?datasource=', '?datasource=MOBILE', '?datasource=mobile?datasource=mobile']) {
    const route = parseRoute('/trace/abc', q)
    assert.deepEqual(route, { view: 'trace', traceId: 'abc' }, q)
    assert.ok(!('datasource' in route), `${q} leaves no datasource key`)
    assert.equal(canonicalUrl('/trace/abc', q), '/trace/abc', q)
  }
})

test('a mobile trace URL with no id is the Mobile Traces list', () => {
  assert.deepEqual(parseRoute('/trace/', '?datasource=mobile'), { view: 'mtraces' })
  assert.equal(canonicalUrl('/trace/', '?datasource=mobile'), '/mobile-traces')
  assert.equal(canonicalUrl('/trace/', ''), '/traces')
})

test('traceUrl spells the datasource only for mobile', () => {
  assert.equal(traceUrl('abc'), '/trace/abc')
  assert.equal(traceUrl('abc', 'traces'), '/trace/abc')
  assert.equal(traceUrl('abc', 'bogus'), '/trace/abc')
  assert.equal(traceUrl('abc', 'mobile'), '/trace/abc?datasource=mobile')
  assert.equal(traceUrl('a b/c', 'mobile'), '/trace/a%20b%2Fc?datasource=mobile')
  assert.equal(routeUrl({ view: 'trace', traceId: 'abc', datasource: 'mobile' }), '/trace/abc?datasource=mobile')
  assert.equal(routeUrl({ view: 'trace', traceId: 'abc' }), '/trace/abc')
  assert.equal(routeUrl({ view: 'mtraces' }), '/mobile-traces')
})

test('a mobile trace round-trips with exactly one ?datasource=mobile', () => {
  const once = (url) => {
    const [path, query = ''] = url.split('?')
    return canonicalUrl(path, query ? `?${query}` : '')
  }
  const start = traceUrl('mob_4bf92f3577b34da6', 'mobile')
  assert.equal(once(start), start)
  assert.equal(once(once(start)), start)
  assert.equal(start.split('datasource=').length - 1, 1)
  const [path, query] = start.split('?')
  assert.deepEqual(parseRoute(path, `?${query}`),
    { view: 'trace', traceId: 'mob_4bf92f3577b34da6', datasource: 'mobile' })
  // A trace owns its whole URL, as a service does: a stray parameter is
  // dropped rather than carried, and the datasource survives it.
  assert.equal(canonicalUrl('/trace/abc', '?datasource=mobile&stray=1'), '/trace/abc?datasource=mobile')
  assert.equal(canonicalUrl('/trace/abc', '?stray=1&datasource=mobile'), '/trace/abc?datasource=mobile')
  assert.equal(canonicalUrl('/trace/abc', '?stray=1'), '/trace/abc')
})

test('Overview is left out of the URL, other tabs are spelled as ?tab=', () => {
  assert.equal(serviceUrl('notify-service'), '/service/notify-service')
  assert.equal(serviceUrl('notify-service', 'overview'), '/service/notify-service')
  assert.equal(serviceUrl('notify-service', 'red'), '/service/notify-service?tab=red')
})

test('parsing then printing lands on the canonical URL', () => {
  const canon = (path, search) => routeUrl(parseRoute(path, search))
  assert.equal(canon('/service/notify-service', '?tab=db'), '/service/notify-service?tab=db')
  assert.equal(canon('/service/notify-service', '?tab=overview'), '/service/notify-service')
  assert.equal(canon('/service/notify-service/', ''), '/service/notify-service')
  assert.equal(canon('/service/no-such-service', '?tab=red'), `/service/${first}?tab=red`)
  assert.equal(canon('/', ''), '/home')
  assert.equal(canon('/logs', ''), '/logs')
  assert.equal(canon('/browser', '?service=cubedemo-web&tab=traces'), '/browser')
  assert.equal(routeUrl({ view: 'browser' }), '/browser')
  assert.equal(canon('/trace/abc', ''), traceUrl('abc'))
})

test('a page keeps its own query string; a service URL is rewritten whole', () => {
  const errors = '?kind=client&service=payment-service&exception=Jedis'
  assert.equal(canonicalUrl('/errors', errors), `/errors${errors}`)
  // The Browser page's link, pasted from production exactly: its foreign keys
  // (index, name, refresh) are the page's to read past, not App's to strip.
  const browser = '?service=cubedemo-web&view=graph&index=cube%3Aerror&error=TypeError&name=POST+api.stripe.com%2Fv1%2Fpayment_intents&kind=server&time=7d&refresh=1791403390990&tab=pageviews&endpoint=%2Faccount%2F%3AuserId%2Fwishlist'
  assert.equal(canonicalUrl('/browser', browser), `/browser${browser}`)
  assert.equal(canonicalUrl('/browser', ''), '/browser')
  assert.equal(canonicalUrl('/explore', ''), '/explore')
  assert.equal(canonicalUrl('/mobile-traces', ''), '/mobile-traces')
  assert.equal(canonicalUrl('/mobile-traces', '?q=eventType%3AMobileCrash'), '/mobile-traces?q=eventType%3AMobileCrash')
  assert.equal(canonicalUrl('/', ''), '/home')
  assert.equal(canonicalUrl('/service/notify-service', '?tab=red'), '/service/notify-service?tab=red')
  assert.equal(canonicalUrl('/service/notify-service', '?tab=red&stray=1'), '/service/notify-service?tab=red')
  assert.equal(canonicalUrl('/service/notify-service', '?tab=overview'), '/service/notify-service')
})

test('every URL App prints parses back to the same route', () => {
  for (const s of services) {
    for (const tab of SERVICE_TABS) {
      const url = serviceUrl(s.id, tab)
      const [path, query = ''] = url.split('?')
      assert.deepEqual(parseRoute(path, query ? `?${query}` : ''), { view: 'service', serviceId: s.id, serviceSubTab: tab, serviceEndpoint: '' })
    }
  }
})

// ---------- The Detail tab's endpoint ----------

const PAYMENTS = 'POST /v1/payments'
const PAYMENTS_URL = '/service/payment-service?tab=detail&endpoint=POST%20%2Fv1%2Fpayments'

test('the Detail tab names its endpoint; no other tab does', () => {
  assert.equal(serviceUrl('payment-service', 'detail', PAYMENTS), PAYMENTS_URL)
  assert.deepEqual(parseRoute('/service/payment-service', '?tab=detail&endpoint=POST%20%2Fv1%2Fpayments'),
    { view: 'service', serviceId: 'payment-service', serviceSubTab: 'detail', serviceEndpoint: PAYMENTS })
  assert.equal(serviceUrl('payment-service', 'red', PAYMENTS), '/service/payment-service?tab=red')
  assert.equal(serviceUrl('payment-service', 'overview', PAYMENTS), '/service/payment-service')
  assert.equal(serviceUrl('payment-service', 'detail', ''), '/service/payment-service?tab=detail')
  assert.equal(canonicalUrl('/service/payment-service', '?tab=errors&endpoint=POST+%2Fv1%2Fpayments'), '/service/payment-service?tab=errors')
  // Production writes the space as a plus.
  assert.equal(canonicalUrl('/service/payment-service', '?tab=detail&endpoint=POST+/v1/payments&stray=1'), PAYMENTS_URL)
})

test('an endpoint the service does not have reads as its first one, in the address too', () => {
  const [own] = endpointsOf('order-service')
  assert.equal(parseRoute('/service/order-service', '?tab=detail&endpoint=POST%20%2Fv1%2Fpayments').serviceEndpoint, own.endpoint)
  assert.equal(canonicalUrl('/service/order-service', '?tab=detail&endpoint=POST%20%2Fv1%2Fpayments'), serviceUrl('order-service', 'detail', own.endpoint))
  // Naming none is not naming a wrong one: the bare tab keeps its short address.
  assert.equal(canonicalUrl('/service/order-service', '?tab=detail'), '/service/order-service?tab=detail')
  assert.equal(canonicalUrl('/service/order-service', '?tab=detail&endpoint='), '/service/order-service?tab=detail')
})

test('every endpoint of every service round-trips through its address', () => {
  for (const s of services) {
    for (const { endpoint } of endpointsOf(s.id)) {
      const url = serviceUrl(s.id, 'detail', endpoint)
      const [path, query] = url.split('?')
      assert.equal(parseRoute(path, `?${query}`).serviceEndpoint, endpoint, url)
      assert.equal(canonicalUrl(path, `?${query}`), url)
    }
  }
})

// ---------- Monitors, Profiles, Mobile and SLO ----------

test('production\'s Monitors paths: the list, a monitor, the form new and edit', () => {
  assert.deepEqual(parseRoute('/synthetic'), { view: 'monitors' })
  assert.deepEqual(parseRoute('/synthetic/'), { view: 'monitors' })
  assert.deepEqual(parseRoute('/synthetic/new'), { view: 'monitorEditor', monitorId: null })
  assert.deepEqual(parseRoute('/synthetic/16'), { view: 'monitor', monitorId: '16' })
  assert.deepEqual(parseRoute('/synthetic/16/'), { view: 'monitor', monitorId: '16' })
  assert.deepEqual(parseRoute('/synthetic/16/edit'), { view: 'monitorEditor', monitorId: '16' })
  assert.deepEqual(parseRoute('/synthetic/16/checks'), { view: 'monitor', monitorId: '16' }, 'an extra segment still names the monitor')
  for (const [url, expected] of [[MONITORS_URL, '/synthetic'], [MONITOR_NEW_URL, '/synthetic/new'], [monitorUrl(16), '/synthetic/16'], [monitorEditUrl(16), '/synthetic/16/edit']]) {
    assert.equal(url, expected)
    assert.equal(routeUrl(parseRoute(url)), url)
  }
  assert.equal(canonicalUrl('/synthetic', '?monitor_id=16&time=24h'), '/synthetic?monitor_id=16&time=24h', 'its query string is its own')
  assert.equal(canonicalUrl('/synthetic/new', '?clone=16'), '/synthetic/new?clone=16')
})

test('a profile\'s address keeps the colon in its id, so App has nothing to correct', () => {
  const id = '1791403390990000000:8f2c1a90be44d713'
  assert.equal(profileUrl(id), `/profiles/${id}`)
  assert.deepEqual(parseRoute(`/profiles/${id}`), { view: 'profile', profileId: id })
  assert.equal(canonicalUrl(`/profiles/${id}`, '?view=top'), `/profiles/${id}?view=top`)
  // The other spelling is the same profile, and is corrected to this one.
  assert.equal(canonicalUrl(`/profiles/${id.replace(':', '%3A')}`, ''), `/profiles/${id}`)
  assert.equal(profileUrl('a b/c'), '/profiles/a%20b%2Fc')
})

test('/profiles/diff is the comparison, never a profile called "diff"', () => {
  assert.deepEqual(parseRoute('/profiles'), { view: 'profiles' })
  assert.deepEqual(parseRoute('/profiles/'), { view: 'profiles' })
  assert.deepEqual(parseRoute('/profiles/diff'), { view: 'profileDiff' })
  assert.deepEqual(parseRoute('/profiles/diff/'), { view: 'profileDiff' })
  assert.equal(canonicalUrl('/profiles/diff', '?baseline=1:a&head=2:b'), '/profiles/diff?baseline=1:a&head=2:b')
})

test('Mobile and SLO are one page each, and Mobile Traces is not Mobile', () => {
  assert.deepEqual(parseRoute('/mobile'), { view: 'mobile' })
  assert.deepEqual(parseRoute('/mobile/'), { view: 'mobile' })
  assert.deepEqual(parseRoute('/mobile-traces'), { view: 'mtraces' })
  assert.deepEqual(parseRoute('/mobile-traces/'), { view: 'home' }, 'as it was before /mobile existed')
  assert.deepEqual(parseRoute('/mobiles'), { view: 'home' })
  assert.deepEqual(parseRoute('/slo'), { view: 'slo' })
  assert.deepEqual(parseRoute('/slo/'), { view: 'slo' })
  assert.equal(canonicalUrl('/mobile', '?service=Cubedemo%20Shop&tab=errors'), '/mobile?service=Cubedemo%20Shop&tab=errors')
  assert.equal(canonicalUrl('/slo', '?tab=error'), '/slo?tab=error')
})

// ---------- Smart sampling ----------

test('Smart sampling sits under Traces, and keeps its own query string', () => {
  assert.equal(SAMPLING_URL, '/traces/sampling')
  assert.deepEqual(parseRoute('/traces/sampling'), { view: 'sampling' })
  assert.deepEqual(parseRoute('/traces/sampling/'), { view: 'sampling' })
  assert.deepEqual(parseRoute('/traces/sampling', '?service=payment-service&drawer=settings'), { view: 'sampling' })
  assert.equal(routeUrl({ view: 'sampling' }), '/traces/sampling')
  assert.equal(canonicalUrl('/traces/sampling', '?service=payment-service&drawer=settings'), '/traces/sampling?service=payment-service&drawer=settings')
  assert.equal(canonicalUrl('/traces/sampling/', '?drawer=settings'), '/traces/sampling?drawer=settings')
  // It claims its own path and nothing beside it.
  assert.deepEqual(parseRoute('/traces'), { view: 'traces' })
  for (const path of ['/traces/', '/traces/samplings', '/traces/4bf92f3577b34da6']) {
    assert.deepEqual(parseRoute(path), { view: 'home' }, `${path}, as it was before`)
  }
})

// ---------- Infrastructure: Kafka and Nginx ----------

test('a Kafka or Nginx place is in the address, under production\'s own keys', () => {
  const at = q => parseRoute('/infrastructure', q)
  assert.deepEqual(at('?tab=kafka'), { view: 'infra', infra: { source: 'kafka', section: null, section2: null } })
  assert.deepEqual(at('?tab=kafka&section=my-kafka-cluster'), { view: 'infra', infra: { source: 'kafka', section: 'my-kafka-cluster', section2: null } })
  assert.deepEqual(at('?tab=kafka&section=my-kafka-cluster&section2=test-topic'),
    { view: 'infra', infra: { source: 'kafka', section: 'my-kafka-cluster', section2: 'test-topic' } })
  assert.deepEqual(at('?tab=nginx'), { view: 'infra', infra: { source: 'nginx', section: null, section2: null } })
  assert.deepEqual(at('?tab=nginx&section=nginx-01'), { view: 'infra', infra: { source: 'nginx', section: 'nginx-01', section2: null } })
  // A topic outside its cluster, and one on Nginx, name nothing.
  assert.equal(at('?tab=kafka&section2=test-topic').infra.section2, null)
  assert.equal(at('?tab=nginx&section=nginx-01&section2=x').infra.section2, null)
})

test('production\'s /infra link opens its page and becomes the one address', () => {
  const link = '?tab=kafka&section=my-kafka-cluster&section2=test-topic&section3=&account=1&time=24h'
  assert.equal(canonicalUrl('/infra', link), '/infrastructure?tab=kafka&section=my-kafka-cluster&section2=test-topic')
  assert.equal(canonicalUrl('/infra', '?tab=nginx&account=1'), '/infrastructure?tab=nginx')
  // The other sources keep their place in the app, not the address.
  assert.deepEqual(parseRoute('/infra', '?tab=mysql'), { view: 'infra' })
  assert.equal(canonicalUrl('/infra', '?tab=mysql&section=x'), '/infrastructure')
  assert.equal(canonicalUrl('/infra', ''), '/infrastructure')
  for (const q of ['', '?tab=host', '?tab=constructor', '?tab=toString', '?tab=']) {
    assert.deepEqual(parseRoute('/infrastructure', q), { view: 'infra' }, q)
  }
})

test('a preset time is read with a Kafka or Nginx place, and never written', () => {
  const time = q => parseRoute('/infra', q).infra
  assert.equal(time('?tab=kafka&time=24h').time, '24h')
  for (const q of ['?tab=kafka', '?tab=kafka&time=', '?tab=kafka&time=9y', '?tab=kafka&time=1791403390990-1791403990990']) {
    assert.ok(!('time' in time(q)), q)
  }
  assert.equal(infraUrl(time('?tab=kafka&time=24h')), '/infrastructure?tab=kafka')
})

test('every Kafka and Nginx address parses back to the same place', () => {
  for (const place of [
    { source: 'kafka', section: null, section2: null },
    { source: 'kafka', section: 'a b/c&d', section2: 'orders.dlq+retry' },
    { source: 'kafka', section: "o'cluster", section2: null },
    { source: 'nginx', section: 'nginx-01', section2: null },
  ]) {
    const url = infraUrl(place)
    const [path, query] = url.split('?')
    assert.deepEqual(parseRoute(path, `?${query}`).infra, place, url)
    assert.equal(canonicalUrl(path, `?${query}`), url)
  }
  assert.equal(infraUrl({ source: 'kafka' }), '/infrastructure?tab=kafka')
})

// ---------- Infrastructure: the message queues ----------

// Production's word for each in an address, and the source list's id for it.
const QUEUE_TABS = [['rabbitmq', 'rabbit'], ['aws-amq', 'aws-amazonmq'], ['aws-msk', 'aws-msk']]

test('a message system is in the address under production\'s name for it, and in the app under the list\'s', () => {
  for (const [tab, source] of QUEUE_TABS) {
    assert.ok(INFRA_SOURCE_INDEX[source], `${source} is a source`)
    assert.ok(hasInfraPlace(source), source)
    const at = q => parseRoute('/infrastructure', `?tab=${tab}${q}`)
    assert.deepEqual(at(''), { view: 'infra', infra: { source, section: null, section2: null } })
    assert.deepEqual(at('&section=c1&section2=q1'), { view: 'infra', infra: { source, section: 'c1', section2: 'q1' } })
    assert.equal(at('&section2=q1').infra.section2, null, 'a queue outside its cluster names nothing')
    for (const place of [
      { source, section: null, section2: null },
      { source, section: 'a b/c&d', section2: 'orders.dlq+retry' },
      { source, section: "o'cluster", section2: null },
    ]) {
      const [path, query] = infraUrl(place).split('?')
      assert.ok(query.startsWith(`tab=${tab}`), query)
      assert.deepEqual(parseRoute(path, `?${query}`).infra, place)
      assert.equal(canonicalUrl(path, `?${query}`), infraUrl(place))
    }
    assert.equal(canonicalUrl('/infra', `?tab=${tab}&section=c1&section3=&account=1&time=24h`), `/infrastructure?tab=${tab}&section=c1`)
    assert.equal(parseRoute('/infra', `?tab=${tab}&time=24h`).infra.time, '24h')
  }
})

test('Queues is one page, with nothing inside it', () => {
  assert.deepEqual(parseRoute('/infrastructure', '?tab=queues'), { view: 'infra', infra: { source: 'queues', section: null, section2: null } })
  assert.deepEqual(parseRoute('/infrastructure', '?tab=queues&section=a&section2=b').infra, { source: 'queues', section: null, section2: null })
  assert.equal(canonicalUrl('/infrastructure', '?tab=queues&section=a&section2=b'), '/infrastructure?tab=queues')
  assert.equal(infraUrl({ source: 'queues', section: 'a' }), '/infrastructure?tab=queues')
})

test('the list\'s own ids are not addresses, and a source without a place has none', () => {
  for (const q of ['?tab=rabbit', '?tab=aws-amazonmq', '?tab=aws-sqs', '?tab=aws']) {
    assert.deepEqual(parseRoute('/infrastructure', q), { view: 'infra' }, q)
  }
  for (const source of ['host', 'mysql', 'postgres', 'aws-sqs', 'rabbitmq', 'constructor', undefined]) {
    assert.equal(hasInfraPlace(source), false, String(source))
  }
})

// ---------- Alerts (docs/alerts/DESIGN.md D14) ----------

test('production\'s Alerts paths parse to the hub, a rule and the editor', () => {
  assert.deepEqual(parseRoute('/alerts'), { view: 'alerts' })
  assert.deepEqual(parseRoute('/alerts/'), { view: 'alerts' })
  assert.deepEqual(parseRoute('/alerts/437'), { view: 'alertRule', ruleId: '437' })
  assert.deepEqual(parseRoute('/alerts/437', '?alert_id=13501299483493697436'), { view: 'alertRule', ruleId: '437' })
  assert.deepEqual(parseRoute('/alerts/new'), { view: 'alertEditor', ruleId: null })
  assert.deepEqual(parseRoute('/alerts/437/edit'), { view: 'alertEditor', ruleId: '437' })
  assert.deepEqual(parseRoute('/alerts/437/edit/'), { view: 'alertEditor', ruleId: '437' })
  assert.deepEqual(parseRoute('/alerts/437/history'), { view: 'alertRule', ruleId: '437' }, 'an extra segment still names the rule')
  assert.deepEqual(parseRoute('/alerts/r%20one'), { view: 'alertRule', ruleId: 'r one' })
})

test('/alerts/templates is the template catalogue, never a rule called "templates"', () => {
  assert.deepEqual(parseRoute('/alerts/templates'), { view: 'alertTemplates' })
  assert.deepEqual(parseRoute('/alerts/templates/'), { view: 'alertTemplates' })
  assert.deepEqual(parseRoute('/alerts/templates/edit'), { view: 'alertTemplates' }, 'not "edit the rule templates"')
  assert.deepEqual(parseRoute('/alerts/templates', '?domain=databases&sub=mysql'), { view: 'alertTemplates' })
  assert.equal(routeUrl({ view: 'alertTemplates' }), '/alerts/templates')
  assert.equal(canonicalUrl('/alerts/templates/', '?sub=mysql&q=lag'), '/alerts/templates?sub=mysql&q=lag', 'its query string is its own')
})

test('each Alerts route prints the one URL it is spelled as', () => {
  assert.equal(alertRuleUrl(437), '/alerts/437')
  assert.equal(alertEditorUrl(437), '/alerts/437/edit')
  assert.equal(alertEditorUrl(null), '/alerts/new')
  for (const path of ['/alerts', '/alerts/437', '/alerts/new', '/alerts/437/edit', '/alerts/r%20one', '/alerts/templates']) {
    assert.equal(routeUrl(parseRoute(path)), path, path)
  }
})

test('the Alerts pages own their query strings, so App carries them across untouched', () => {
  const study = '?service=cubedemo-web&index=cube%3Aerror&time=7d&view=graph&env=UNSET'
  assert.equal(canonicalUrl('/alerts', study), `/alerts${study}`)
  assert.equal(canonicalUrl('/alerts/437', '?alert_id=9&notifyTime=1792056582'), '/alerts/437?alert_id=9&notifyTime=1792056582')
  assert.equal(canonicalUrl('/alerts/', '?tab=alert-logs&rule_id=437'), '/alerts?tab=alert-logs&rule_id=437')
})

test('dashboard paths: the list, a dashboard, the builder new and edit', () => {
  assert.deepEqual(parseRoute('/dashboards'), { view: 'dashboards' })
  assert.deepEqual(parseRoute('/dashboards/'), { view: 'dashboards' })
  assert.deepEqual(parseRoute('/dashboards/new'), { view: 'dashboardEditor', dashboardId: null })
  assert.deepEqual(parseRoute('/dashboards/101'), { view: 'dashboard', dashboardId: '101' })
  assert.deepEqual(parseRoute('/dashboards/101/edit'), { view: 'dashboardEditor', dashboardId: '101' })
  assert.equal(routeUrl({ view: 'dashboardEditor', dashboardId: null }), '/dashboards/new')
  assert.equal(routeUrl({ view: 'dashboardEditor', dashboardId: '7' }), '/dashboards/7/edit')
  assert.equal(canonicalUrl('/dashboards/101', '?var-service=a'), '/dashboards/101?var-service=a', 'the variables stay in the URL')
})

// Query Insights speaks production's paths (docs/query-insights/DESIGN.md D12).
test('PostgreSQL Query Insights paths round-trip, production slugs included', async () => {
  const { pgUrl } = await import('./route.js')
  const pg = p => parseRoute(p).pg
  assert.deepEqual(pg('/infrastructure/postgresql'), { instance: null, tab: 'metrics', queryId: null })
  // An instance opens on Metrics, as production's does; `insights` is Top Queries.
  assert.deepEqual(pg('/infrastructure/postgresql/aurora-pg-insights'), { instance: 'aurora-pg-insights', tab: 'metrics', queryId: null })
  assert.equal(pgUrl({ instance: 'aurora-pg-insights' }), '/infrastructure/postgresql/aurora-pg-insights/metrics')
  assert.equal(canonicalUrl('/infrastructure/postgresql/aurora-pg-insights', ''), '/infrastructure/postgresql/aurora-pg-insights/metrics')
  assert.deepEqual(pg('/infrastructure/postgresql/aurora-pg-insights/insights'), { instance: 'aurora-pg-insights', tab: 'top-queries', queryId: null })
  assert.deepEqual(pg('/infrastructure/postgresql/aurora-pg-insights/insights/dimensions'), { instance: 'aurora-pg-insights', tab: 'top-queries', queryId: null })
  assert.deepEqual(pg('/infrastructure/postgresql/aurora-pg-insights/insights/top-queries/6866536492582542706'), { instance: 'aurora-pg-insights', tab: 'query', queryId: '6866536492582542706' })
  assert.deepEqual(pg('/infrastructure/postgresql/aurora-pg-insights/insights/locks'), { instance: 'aurora-pg-insights', tab: 'locks', queryId: null })
  assert.deepEqual(pg('/infrastructure/postgresql/aurora-pg-insights/metrics'), { instance: 'aurora-pg-insights', tab: 'metrics', queryId: null })
  assert.equal(parseRoute('/infrastructure/postgresql/x').view, 'infra')
  for (const r of [
    { instance: 'aurora-pg-insights', tab: 'top-queries', queryId: null },
    { instance: 'aurora-pg-insights', tab: 'query', queryId: '6866536492582542706' },
    { instance: 'aurora-pg-insights', tab: 'locks', queryId: null },
    { instance: 'aurora-pg-insights', tab: 'active', queryId: null },
    { instance: 'aurora-pg-insights', tab: 'metrics', queryId: null },
  ]) assert.deepEqual(parseRoute(pgUrl(r)).pg, r, pgUrl(r))
  // The page's own query string (slice, view, snapshot) rides along untouched.
  assert.equal(canonicalUrl('/infrastructure/postgresql/aurora-pg-insights/insights/dimensions', '?slice=user'), '/infrastructure/postgresql/aurora-pg-insights/insights?slice=user')
  assert.equal(canonicalUrl('/infrastructure', ''), '/infrastructure')
})
