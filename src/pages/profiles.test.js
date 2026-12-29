// The Profiles pages as they are drawn (docs/profiles/DESIGN.md 3): the list,
// one profile in each of its tabs and filters, two compared, and the trace
// page's tab. Server-rendered, at the real time of day, so what is pinned is
// words, roles and relations and never a figure on its own. The figures are
// data/profiles.test.js's.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import ProfilesView from './ProfilesView'
import ProfileView from './ProfileView'
import ProfileDiffView from './ProfileDiffView'
import TraceProfilesTab from '@/components/profiles/TraceProfilesTab'
import { endpointsOf } from '@/data/endpoints'
import {
  captureBeside, hourEarlier, profileEndpoints, profileRowsForWindow, profileTotal, profileTree, profilesForTrace, sameCapture, servedRequests, traceIdOf,
  traceInProfile,
} from '@/data/profiles'
import { endpointModel, requestSample } from '@/data/requestLatency'
import { BASE_TIME, REFERENCE_WINDOW } from '@/data/timeWindow'
import { resolveTrace } from '@/data/traceResolvers'
import { formatAmount, formatMoment } from '@/utils/profileFormat'
import { NO_ENDPOINT, profileDiffUrl, profilePageUrl, profilesUrl } from '@/utils/profilesUrl'

const NOW = BASE_TIME.getTime()
const noop = () => {}
const pageProps = { goHome: noop, timeRange: { kind: 'preset', value: '1h' }, setTimeRange: noop, setToast: noop, onOpenLink: noop, onOpenTrace: noop }

// A server render has no layout for an effect to run after or a chart to fill.
const EXPECTED = /width\(\d+\) and height\(\d+\) of chart|useLayoutEffect does nothing on the server/
function draw(url, page) {
  const { error, warn } = console
  const quiet = say => (...args) => { if (!args.some(a => EXPECTED.test(String(a)))) say(...args) }
  console.error = quiet(error)
  console.warn = quiet(warn)
  try {
    return renderToStaticMarkup(<MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>)
  } finally {
    console.error = error
    console.warn = warn
  }
}
const list = (url, props) => draw(url, <ProfilesView {...pageProps} {...props} />)
const profilePage = (profile, state) => draw(profilePageUrl(profile.id, state), <ProfileView {...pageProps} profileId={profile.id} />)
const diffPage = (baseline, head, state) => draw(profileDiffUrl(baseline?.id ?? baseline ?? '', head?.id ?? head ?? '', state), <ProfileDiffView {...pageProps} />)

const ENTITIES = { '&#x27;': '\'', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&amp;': '&' }
const plain = markup => markup.replace(/<[^>]+>/g, ' ').replace(/&(?:#x27|quot|lt|gt|amp);/g, e => ENTITIES[e]).replace(/\s+/g, ' ').trim()
const attrsOf = (markup, name) => [...markup.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map(m => m[1])

const rows = profileRowsForWindow(REFERENCE_WINDOW).map(r => r.tags.profile)
const newest = (service, type, host) => rows.find(p => p.service === service && p.type === type && (!host || p.host === host))
const PAYMENT_HOST = 'ip-10-0-142-133'
const CPU = newest('payment-service', 'cpu', PAYMENT_HOST)
const WALL = sameCapture(CPU).find(p => p.type === 'wall_time')
const CAPTURE = 'POST /v1/payments/:id/capture'

test('the list: the profile columns, and rows that are links', () => {
  const markup = list('/profiles')
  for (const label of ['profile.type', 'host.name', 'vs 1 hour earlier', 'trace_id']) assert.ok(markup.includes(label), label)
  assert.match(markup, /aria-label="Auto-refresh interval"/)
  assert.ok(!/Go Live|Create Alert/.test(plain(markup)))
  const links = attrsOf(markup, 'href').filter(h => /^\/profiles\/\d+000000000:[0-9a-f]{64}$/.test(h))
  assert.ok(links.length > 0 && links.length <= 40, 'rows are links, and come twenty at a time')
})

test('the list opens on what its address says', () => {
  const markup = list(profilesUrl({ filters: { service: ['search-service'], 'profile.type': ['heap'] } }))
  const names = attrsOf(markup, 'aria-label').filter(l => / on ip-/.test(l))
  assert.ok(names.length > 0 && names.every(l => l.startsWith('search-service, Heap in use')))
})

test('a link to part of a trace id says to paste a whole one, once', () => {
  const said = query => plain(list(`/profiles?query=${encodeURIComponent(query)}`)).split('Paste a whole trace ID').length - 1
  for (const query of ['trace_id:~"abc"', 'NOT trace_id:~"abc"', 'service:="payment-service" trace_id:abc*', 'service:="order-service" OR trace_id:abc']) {
    assert.equal(said(query), 1, query)
  }
  for (const query of ['', 'trace_id:*', `trace_id:="${traceIdOf(CPU)}"`, `trace_id:${traceIdOf(CPU)}`, 'trace_id:="abc"', 'host.name:~"142"']) {
    assert.equal(said(query), 0, query)
  }
})

test('a profile: the total with what it means, what it is against, and where most of the change is', () => {
  const said = plain(profilePage(CPU))
  assert.ok(said.includes(formatAmount(CPU.total, 'ns')))
  assert.match(said, /[\d.]+% of a core|[\d.]+ cores/)
  assert.match(said, /(↑|↓) [\d.]+(%|×)( lower)? vs 1 hour earlier \(/)
  assert.match(said, /Most of the change is in PatternLayout\.doLayout ?: [\d.]+% of the profile an hour earlier, [\d.]+% here\./)
  assert.match(said, /Also captured Wall time Allocations Lock wait/)
  for (const fact of ['Service', 'Host', 'Environment', 'Runtime', 'Agent', 'Trace', 'Time', 'Samples', 'File size', 'Version', 'SHA-256', 'Container', 'Process']) {
    assert.ok(profilePage(CPU).includes(`<dt>${fact}`), fact)
  }
})

test('the three tabs, each the panel of its own tab', () => {
  for (const [view, says] of [
    ['flame', 'Rows above a frame are the functions it called.'],
    ['top', 'Self is time in the function itself. Total adds the functions it called.'],
    ['sandwich', 'Pick a function to see who calls it and what it calls.'],
  ]) {
    const markup = profilePage(CPU, { view })
    assert.ok(plain(markup).includes(says), view)
    assert.match(markup, new RegExp(`id="prof-${view}"[^>]*aria-selected="true"|aria-selected="true"[^>]*id="prof-${view}"`))
    assert.match(markup, new RegExp(`role="tabpanel" id="prof-panel" aria-labelledby="prof-${view}"`))
  }
  // Production's fourth tab is not one here, and a link to it is not an error.
  assert.ok(plain(draw(`${profilePageUrl(CPU.id)}?view=jvm-health`, <ProfileView {...pageProps} profileId={CPU.id} />)).includes('Wider is more.'))
})

test('Top functions opens by self, and has the change only where there is one to show', () => {
  const markup = profilePage(CPU, { view: 'top' })
  assert.match(markup, /aria-sort="descending"[^>]*>[\s\S]{0,140}Self</)
  assert.ok(plain(markup).includes('Self vs 1 hour earlier'))
  assert.ok(!plain(profilePage(CPU, { view: 'top', endpoint: [CAPTURE] })).includes('Self vs 1 hour earlier'))
  assert.match(plain(profilePage(CPU, { view: 'top', function_search: 'no such thing' })), /No functions match this search/)
  assert.match(plain(profilePage(CPU, { view: 'top', function_search: 'G1' })), /\d+ of \d+ functions/)
})

test('the sandwich: callers above, callees below, and an end said as an end', () => {
  const middle = plain(profilePage(WALL, { view: 'sandwich', focus: 'redis.clients.jedis.JedisPool.getResource' }))
  assert.match(middle, /\d (min|s) in all, [\d.]+% of the profile, 0 in the function itself/)
  assert.ok(middle.includes('Rows above are the functions that called it.') && middle.includes('Rows below are the functions it called.'))
  assert.ok(plain(profilePage(WALL, { view: 'sandwich', focus: 'jdk.internal.misc.Unsafe.park' })).includes('It calls nothing else in this profile.'))
  assert.ok(plain(profilePage(CPU, { view: 'sandwich', focus: 'java.lang.Thread.run' })).includes('Nothing calls it: the thread starts here.'))
})

test('the search says how many it found, that it found none, or that it cannot be read', () => {
  assert.match(plain(profilePage(CPU, { function_search: 'G1' })), /[1-9]\d* matches/)
  assert.ok(plain(profilePage(CPU, { function_search: 'no such thing' })).includes('No match'))
  const broken = profilePage(CPU, { function_search: '(' })
  assert.ok(plain(broken).includes('Not a valid pattern'))
  assert.match(broken, /aria-invalid="true"/)
})

test('cut down to a trace: the bar, its own total, and nothing about the whole capture', () => {
  const traceId = traceIdOf(WALL)
  const markup = profilePage(WALL, { trace_id: traceId })
  const said = plain(markup)
  assert.match(said, /Only the samples of trace [0-9a-f]{8}…/)
  assert.ok(said.includes(traceInProfile(WALL, traceId).name))
  assert.ok(said.includes('Show all samples') && said.includes('Open trace'))
  assert.match(said, /of [\d.]+ (min|s)( \d+ s)? in the whole capture/)
  assert.ok(said.includes(formatAmount(profileTree(WALL, { traceId }).value, 'ns')))
  assert.ok(!said.includes('1 hour earlier') && !said.includes('per capture'))
  const other = plain(profilePage(WALL, { trace_id: '0'.repeat(32) }))
  assert.ok(other.includes('This trace did not run during this capture') && other.includes('Show all samples'))
  // Only samples taken by thread carry a trace, so another type has no such filter.
  const alloc = sameCapture(CPU).find(p => p.type === 'alloc_space')
  assert.ok(!plain(profilePage(alloc, { trace_id: traceId })).includes('Only the samples of trace'))
})

test('cut down to endpoints: how much of how much, and the way to that endpoint', () => {
  assert.ok(endpointsOf('payment-service').some(e => e.endpoint === CAPTURE))
  const markup = profilePage(WALL, { endpoint: [CAPTURE] })
  assert.match(plain(markup), /Only POST \/v1\/payments\/:id\/capture [\d.]+ (min|s)( \d+ s)? of [\d.]+ min( \d+ s)? Open endpoint Show all endpoints/)
  const two = plain(profilePage(WALL, { endpoint: [CAPTURE, 'POST /v1/payments'] }))
  assert.ok(two.includes('Only 2 endpoints') && !two.includes('Open endpoint'))
  const outside = plain(profilePage(CPU, { endpoint: [NO_ENDPOINT] }))
  assert.ok(outside.includes('Only samples outside a request') && !outside.includes('Open endpoint'))
  assert.ok(!plain(profilePage(WALL, { endpoint: ['GET /not/an/endpoint'] })).includes('Show all endpoints'))
})

test('both at once: two bars, the trace\'s first', () => {
  const said = plain(profilePage(WALL, { trace_id: traceIdOf(WALL), endpoint: [CAPTURE] }))
  assert.ok(said.indexOf('Only the samples of trace') < said.indexOf('Only POST'))
  const elsewhere = profileEndpoints(WALL).find(e => e.value !== CAPTURE).value
  const none = plain(profilePage(WALL, { trace_id: traceIdOf(WALL), endpoint: [elsewhere] }))
  assert.ok(none.includes('No samples from this trace') && none.includes('It spent its time outside the endpoint picked here.'))
})

test('no profile, no page: what may have happened and the way back', () => {
  const said = plain(draw('/profiles/nonsense', <ProfileView {...pageProps} profileId="nonsense" />))
  assert.ok(said.includes('Profile not found') && said.includes('Back to Profiles'))
  assert.ok(!said.includes('Compare with'))
})

test('another sample type goes by its own name, and the chip keeps the profile\'s', () => {
  const heap = newest('search-service', 'heap')
  const allocated = plain(profilePage(heap, { sample_type: 'alloc_space' }))
  assert.match(allocated, /Heap in use ?heap [\d.]+ GB allocated/)
  assert.ok(allocated.includes('Allocated per capture'))
  assert.match(allocated, /Allocated, total [\d.]+ GB\. Wider is more\./)
  assert.match(plain(profilePage(heap)), /Heap in use per capture[\s\S]*Heap in use, total [\d.]+ MB/)
  const samples = plain(profilePage(CPU, { sample_type: 'samples' }))
  assert.match(samples, /CPU samples, total [\d,]+\./)
  assert.match(samples, /[\d,]+ CPU samples/)
  const before = hourEarlier(heap)
  assert.ok(plain(diffPage(before, heap, { sample_type: 'alloc_objects' })).includes(`Objects allocated per capture on ${heap.host}`))
})

test('grouped, the list beside the graph is headed by what it lists', () => {
  const heads = state => plain(profilePage(CPU, state)).match(/(Functions|Classes|Packages) [\w.$]+/)[1]
  assert.deepEqual([heads({}), heads({ group_by: 'class' }), heads({ group_by: 'package' })], ['Functions', 'Classes', 'Packages'])
  const top = plain(profilePage(CPU, { view: 'top', group_by: 'package' }))
  assert.ok(top.includes('crypto.provider') && top.includes('security.provider'))
})

test('the pages beside it are ones that describe the service, and a button where there is no address', () => {
  const links = markup => [...markup.matchAll(/aria-label="View these 5 minutes in (\w+)"/g)].map(m => m[1])
  const own = profilePage(CPU)
  assert.deepEqual(links(own), ['Errors', 'Traces', 'Runtime'])
  // The Runtime tab draws payment-service's hosts on every service.
  for (const service of ['search-service', 'order-service']) assert.deepEqual(links(profilePage(newest(service, 'cpu'))), ['Errors', 'Traces'])
  // A link's address goes where its click does: none is a page without its host or range.
  assert.ok(!attrsOf(own, 'href').some(h => h === '/infrastructure' || h === '/traces' || h.startsWith('/errors')))
  assert.match(own, new RegExp(`<button type="button" class="alr-link">${PAYMENT_HOST}</button>`))
  for (const [tag] of own.matchAll(/<\w+[^>]*title="Also sets the time range[^>]*>/g)) assert.ok(tag.startsWith('<button'), tag)
})

test('a line that breaks says why, and one that does not says nothing', () => {
  const restarted = newest('payment-service', 'cpu', 'ip-10-0-142-2')
  assert.match(plain(profilePage(restarted)), /payment-service restarted on ip-10-0-142-2 at (\w{3} \d\d, )?\d\d:\d\d:\d\d, so the profile of that time was lost\./)
  const added = newest('payment-service', 'cpu', 'ip-10-0-130-150')
  assert.match(plain(profilePage(added)), /payment-service started on ip-10-0-130-150 at/)
  const steady = plain(profilePage(CPU))
  assert.ok(!/ (re)?started on /.test(steady))
})

test('a range past what is kept says from when there are profiles, one that ends before it holds none', () => {
  const DAY = 86_400_000
  const over = (from, to) => plain(list('/profiles', { timeRange: { kind: 'absolute', from: NOW - from * DAY, to: NOW - to * DAY } }))
  assert.match(over(32, 29), /Profiles are kept for 30 days, so there are none before \w{3} \d\d, \d\d:\d\d:\d\d\./)
  assert.ok(!over(3, 2).includes('Profiles are kept for'))
  const gone = over(40, 35)
  assert.ok(gone.includes('Profiles are kept for 30 days, and this range ends before that.') && gone.includes('Last 15 minutes'))
  assert.ok(!gone.includes('so there are none before'))
  assert.ok(plain(list('/profiles', { timeRange: { kind: 'preset', value: '5m' } })).includes('Last 15 minutes'))
})

// The buttons beside the trend, by their words.
const beside = (markup, words) => markup.match(new RegExp(`<button[^>]*>[^<]*${words}[^<]*</button>`))[0]

test('at the ends the capture buttons say why, and are never disabled', () => {
  const next = beside(profilePage(CPU), 'Next capture')
  assert.match(next, /aria-disabled="true"/)
  assert.match(next, /title="This is the newest capture"/)
  assert.ok(!/\sdisabled/.test(next))
  assert.ok(!/aria-disabled/.test(beside(profilePage(CPU), 'Previous capture')))

  let first = newest('payment-service', 'cpu', 'ip-10-0-130-150')
  for (let p = first; p; p = captureBeside(p, -1)) first = p
  const markup = profilePage(first)
  assert.match(beside(markup, 'Previous capture'), /aria-disabled="true"[^>]*title="No earlier capture: payment-service started on this host at (\w{3} \d\d, )?\d\d:\d\d:\d\d"/)
  // It started during the incident, so there is nothing to hold it against.
  assert.match(plain(markup), /No profile an hour earlier: payment-service started on this host at (\w{3} \d\d, )?\d\d:\d\d:\d\d\./)
  assert.ok(!plain(markup).includes('Most of the change'))
})

test('the comparison: both sides named, the requests printed, and the same figures as text', () => {
  const before = hourEarlier(CPU)
  const said = plain(diffPage(before, CPU))
  assert.ok(said.includes(`Baseline ${PAYMENT_HOST}, ${formatMoment(before.startMs, NOW)}`))
  assert.ok(said.includes(`Compared ${PAYMENT_HOST}, ${formatMoment(CPU.startMs, NOW)}`))
  assert.ok(said.includes(`Requests: ${servedRequests(before).toLocaleString('en-US')} in baseline, ${servedRequests(CPU).toLocaleString('en-US')} in compared`))
  assert.ok(said.includes('More than baseline Less than baseline Unchanged'))
  assert.match(said, /Largest changes/)
  assert.match(said, /StringBuilder\.append [\d.]+ ms [\d.]+ s \+[\d.]+ s \([\d.]+×\)/)
  assert.ok(plain(diffPage(before, CPU, { per: 'request' })).includes('per request'))
  // A heap is what is held, not what requests used up.
  const heap = newest('search-service', 'heap')
  assert.ok(!plain(diffPage(hourEarlier(heap), heap, { per: 'request' })).includes('Per request'))
})

test('swapped, every word is still true', () => {
  const before = hourEarlier(CPU)
  const one = plain(diffPage(before, CPU))
  const other = plain(diffPage(CPU, before))
  const total = p => formatAmount(profileTotal(p), 'ns')
  assert.ok(one.includes(`${total(before)} → ${total(CPU)} ↑`))
  assert.ok(other.includes(`${total(CPU)} → ${total(before)} ↓`))
  assert.match(other, /StringBuilder\.append [\d.]+ s [\d.]+ ms -[\d.]+ s \([\d.]+× lower\)/)
  for (const said of [one, other]) assert.ok(!/\bNow\b|\bGone\b|\bjoined\b|\bBefore\b|\bAfter\b/.test(said))
})

test('two that cannot be compared say why', () => {
  assert.ok(plain(diffPage()).includes('Pick a baseline and a profile to compare it with'))
  assert.ok(plain(diffPage('', CPU)).includes('Pick a baseline to compare this profile with'))
  assert.ok(plain(diffPage('nonsense', CPU)).includes('The baseline was not found. Pick another.'))
  assert.ok(plain(diffPage(CPU, CPU)).includes('Both sides are the same profile. Pick another baseline.'))
  const heap = newest('notify-service', 'heap')
  const cpu = newest('notify-service', 'cpu')
  const said = plain(diffPage(cpu, heap))
  assert.ok(said.includes('These profiles are of different types'))
  assert.ok(said.includes('One is CPU time, the other Heap in use. Pick two of the same type.'))
  assert.match(said, /Baseline CPU time, ip-.* Compared Heap in use, ip-/, 'and which is which')
  assert.ok(!said.includes('Sample type'), 'nothing to choose a figure for')
  assert.ok(plain(diffPage(newest('order-service', 'cpu'), CPU)).includes('These profiles are of different services'))
})

/* ---------- the trace page's tab ---------- */

const tab = (traceId, props) => {
  const trace = resolveTrace(traceId)
  return draw('/', <TraceProfilesTab trace={trace} span={trace.spans[0]} narrow={false} onNarrow={noop} onOpenLink={noop} {...props} />)
}

test('a trace\'s profiles: the two that can be cut down to it first, the others as the whole process', () => {
  const traceId = traceIdOf(CPU)
  const markup = tab(traceId)
  const said = plain(markup)
  assert.match(said, /\d+ profiles: \d+ java/)
  assert.match(said, /wall_time \d+ in this trace 5m/)
  assert.match(said, /cpu \d+ in this trace 5m/)
  assert.match(said, /lock_time [\d,]+ , whole process 5m/)
  const links = attrsOf(markup, 'href')
  assert.ok(links.includes(profilePageUrl(WALL.id, { trace_id: traceId })))
  assert.ok(links.includes(profilePageUrl(sameCapture(CPU).find(p => p.type === 'lock_time').id)))
  assert.match(markup, /<input type="checkbox"\/>/)
})

test('narrowed to a span, the counts are that span\'s', () => {
  const said = plain(tab(traceIdOf(CPU), { narrow: true }))
  assert.match(said, /wall_time \d+ in this span 5m/)
})

test('a trace whose profile is still being recorded says when it will be there', () => {
  const recent = requestSample(endpointModel('payment-service', CAPTURE), REFERENCE_WINDOW, { fromMs: NOW - 300_000 }, 50)
    .find(r => profilesForTrace(resolveTrace(r.traceId)).pending.length)
  assert.match(plain(tab(recent.traceId)), /payment-service is still recording the profile that covers this trace\. It will be uploaded at (\w{3} \d\d, )?\d\d:\d\d:\d\d\./)
})

test('a trace that ran as its process was killed says the profile was lost, and never that nothing was recorded', () => {
  const killed = requestSample(endpointModel('payment-service', CAPTURE), REFERENCE_WINDOW, {}, 600)
    .find(r => profilesForTrace(resolveTrace(r.traceId)).lost.some(l => l.reason === 'restarted'))
  assert.ok(killed, 'the restart falls inside the hour')
  const said = plain(tab(killed.traceId))
  assert.match(said, /payment-service restarted on ip-10-0-142-2 at (\w{3} \d\d, )?\d\d:\d\d:\d\d, so the profile of that time was lost/)
})

/* ---------- the words ---------- */

test('no em dash of ours, months first, and no system the demo does not have', () => {
  const before = hourEarlier(CPU)
  const pages = [
    profilePage(CPU), profilePage(CPU, { view: 'top' }), profilePage(WALL, { view: 'sandwich', focus: 'redis.clients.jedis.JedisPool.getResource' }),
    profilePage(WALL, { trace_id: traceIdOf(WALL) }), diffPage(before, CPU), diffPage(), diffPage('nonsense', CPU), tab(traceIdOf(CPU)),
  ]
  for (const markup of pages) {
    // An empty cell's dash is the tables' own.
    const said = plain(markup.replace(/<span class="prof-none">—<\/span>/g, ''))
    assert.ok(!said.includes('—'), said.slice(Math.max(0, said.indexOf('—') - 60), said.indexOf('—') + 20))
    assert.ok(!/kafka/i.test(markup))
    assert.ok(!/\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/.test(said))
  }
})
