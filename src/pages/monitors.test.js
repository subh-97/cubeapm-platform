// The Monitors pages rendered from an address, the way a cold load or a pasted
// production link renders them (docs/monitors/DESIGN.md 3): what is failing is
// named first, the groups that failed are open, the form says what a pattern
// accepts, and nothing prints a header's value or a status code a check got.
// Where a press leads is presses.test.js's.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { MONITORS, checkSpan } from '@/data/monitors'
import { alertsFor, alertsStore } from '@/utils/alerts/store'
import DeleteMonitorDialog from '@/components/monitors/DeleteMonitorDialog'
import MonitorAlerts from '@/components/monitors/MonitorAlerts'
import { monitorRows } from '@/utils/monitors/model'
import MonitorsView from './MonitorsView.jsx'
import MonitorView from './MonitorView.jsx'
import MonitorEditorView from './MonitorEditorView.jsx'

const noop = () => {}
const EXPECTED = /useLayoutEffect does nothing on the server/
function render(node, at = '/synthetic') {
  const { error } = console
  console.error = (...args) => { if (!EXPECTED.test(String(args[0]))) error(...args) }
  try {
    return renderToStaticMarkup(<MemoryRouter initialEntries={[at]}>{node}</MemoryRouter>)
  } finally {
    console.error = error
  }
}
const HOUR = { kind: 'preset', value: '1h' }
const common = { goHome: noop, setTimeRange: noop, setToast: noop, onOpenLink: noop }
const list = (search = '', range = HOUR) => render(<MonitorsView {...common} timeRange={range} />, `/synthetic${search}`)
const page = (id, range = HOUR) => render(<MonitorView {...common} timeRange={range} monitorId={String(id)} />, `/synthetic/${id}`)
const form = (id = null, search = '') => render(<MonitorEditorView {...common} timeRange={HOUR} monitorId={id} />, `/synthetic/${id == null ? 'new' : `${id}/edit`}${search}`)
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
const rowsOf = html => html.match(/<tr[^>]*aria-level[\s\S]*?<\/tr>/g) ?? []
const nameOf = tr => text(tr.match(/class="mon-(?:group-)?name"[^>]*>([\s\S]*?)<\/(?:a|span)>/)[1])

test('the list says how many are failing, and for how long each has been', () => {
  const out = list()
  assert.match(out, /1 unhealthy, 8 up, 1 paused · checked every 30s/)
  assert.match(text(rowsOf(out)[1]), /^Payment API health.* Unhealthy 21m /)
})

test('groups are worst first, open where something failed, their monitors worst first', () => {
  const rows = rowsOf(list())
  assert.deepEqual(rows.map(nameOf), [
    'Cubedemo Shop', 'Payment API health', 'Order API health', 'Search API health', 'Storefront', 'Admin console',
    'External Deps', 'Cloudflare', 'GitHub Status', 'CubeAPM Public',
  ])
  assert.match(rows.at(-1), /aria-expanded="false"/)
  assert.equal(rowsOf(list('', { kind: 'preset', value: '7d' })).length, 13, 'over a week every group has failed')
})

test('a row carries its figures, its request in words, and one named control for each thing', () => {
  const tr = rowsOf(list())[1]
  for (const words of ['Unhealthy', '65.00%', '100% before', 's ago', 'Ongoing, 21m', 'Create alert']) assert.ok(text(tr).includes(words), words)
  assert.match(tr, /<span class="sr-only">GET https:\/\/payment\.cubedemo\.com\/actuator\/health, up on 200<\/span>/)
  assert.match(tr, /href="\/synthetic\/20"/)
  assert.match(tr, /role="img" aria-label="Payment API health, Last 1 hour: 39 of 60 minutes up, 21 unhealthy"/)
  assert.match(tr, /aria-label="Actions for Payment API health"/)
  assert.equal((tr.match(/class="health-block"/g) ?? []).length, 30)
})

test('production\'s link opens its monitor\'s group and marks it; a search opens every group it keeps', () => {
  const linked = list('?account=1&service=notify-service&view=graph&monitor_id=14&time=7d')
  assert.match(linked, /<tr class="selected"[^>]*>[\s\S]{0,400}Marketing Site/)
  const found = list('?q=name')
  assert.match(text(found), /0 of 10 monitors/)
  assert.match(text(found), /No monitor matches “name”\./)
  const some = list('?q=group%3Apublic')
  assert.deepEqual(rowsOf(some).map(nameOf), ['CubeAPM Public', 'Docs', 'Marketing Site', 'Playground'])
  assert.match(text(some), /3 of 10 monitors/)
})

test('a pasted address finds its monitor, and a state typed as a word is told how to ask', () => {
  const found = list('?q=https%3A%2F%2Fdocs.cubeapm.com%2F')
  assert.deepEqual(rowsOf(found).map(nameOf), ['CubeAPM Public', 'Docs'])
  assert.doesNotMatch(found, /pod-search-error/)
  assert.match(text(list('?q=unhealthy')), /No monitor matches “unhealthy”\. Try state:unhealthy\./)
  assert.match(text(list('?q=down')), /No monitor matches “down”\. (?!Try)/, 'nothing is down, so asking for it by name would not help')
})

test('a range that ends before now says what is now\'s and what is the range\'s', () => {
  assert.doesNotMatch(list(), /State is as of now/)
  const to = Date.now() - 86400000
  const past = text(list('', { kind: 'absolute', from: to - 3600000, to }))
  assert.match(past, /State is as of now\. The strip, uptime and incidents cover /)
  assert.match(past, /Selected range/)
})

test('a monitor\'s page: what it is, who is told, where to look, and how it has been', () => {
  const out = page(20)
  const said = text(out)
  for (const words of [
    'No alert rule watches this monitor, so nobody is told when it fails.',
    'Unhealthy for 21m. It answers, but with a status code that does not match 200.',
    'Open payment-service', 'Failing traces', 'Errors', 'Open in Explore',
    '98.54 %', '99.79 %', '1 incident, 21m unhealthy', 'Checked every 30s', '65.00% uptime · 100% in the previous hour',
  ]) assert.ok(said.includes(words), words)
  assert.match(out, /<a class="mon-address mono" href="https:\/\/payment\.cubedemo\.com\/actuator\/health" target="_blank" rel="noreferrer"/)
  for (const word of ['Pause', 'Edit', 'Actions']) assert.match(said, new RegExp(`\\b${word}\\b`))
})

test('a paused monitor offers Resume and says what was not checked', () => {
  const said = text(page(24, { kind: 'preset', value: '7d' }))
  assert.match(said, /\bResume\b/)
  assert.match(said, /No incidents · 3d 1h not checked/)
  assert.match(text(page(24)), /Nothing was checked in this range\./)
})

test('a monitor made a moment ago says one thing about its first check, in every place', () => {
  const { monitor, undo } = alertsStore().actions.saveMonitor({ name: 'Nope', group_name: 'X', method: 'GET', url: 'https://nope.invalid', headers: {}, success_codes_regex: '2..' })
  const out = page(monitor.id)
  const said = text(out)
  for (const words of ['Down for', '0.00 % 1 incident, 1m down · 23h 59m not checked', '0.00% uptime · not checked in the previous hour', '1 incident, 1m down · 59m not checked', 'Ongoing']) assert.ok(said.includes(words), words)
  assert.doesNotMatch(said, /Nothing was checked|First checked/)
  assert.match(out, /title="[^"]*: 1 of 1 minute down"/)
  const tr = rowsOf(list()).find(r => /Nope/.test(r))
  assert.match(text(tr), /Down .* 0\.00% .*Ongoing/)
  undo()
})

test('no incidents in the range is said in the range\'s own terms, whatever it is', () => {
  for (const value of ['1h', 'today']) assert.match(text(page(15, { kind: 'preset', value })), /No incidents in this range\./)
})

test('a header is named and its value never shown, on any page but the form\'s own password field', () => {
  const secret = MONITORS.find(m => m.id === 21).headers['X-Monitor-Key']
  assert.match(text(page(21)), /X-Monitor-Key •••••••• value hidden/)
  for (const out of [list(), page(21)]) assert.ok(!out.includes(secret))
  assert.match(form('21'), new RegExp(`<input class="ae-input mono mon-header-value" type="password"[^>]*value="${secret}"`))
})

test('an id that names nothing says so, on the page and on the form', () => {
  for (const out of [page(99), page('abc'), form('99'), form(null, '?clone=99')]) {
    assert.match(text(out), /Monitor not found There is no monitor (99|abc)\. It may have been deleted\. Back to Monitors/)
    assert.doesNotMatch(out, /<form/)
  }
})

test('the form opens clean, says what its pattern accepts, and names what it copies', () => {
  const blank = form()
  assert.match(text(blank), /Accepts 200, 201, 204\. Any other answer reads Unhealthy\./)
  assert.doesNotMatch(blank, /ae-field-problem|aria-invalid/)
  assert.match(blank, /value="Default Group"/)
  assert.match(form(null, '?clone=20'), /value="Copy of Payment API health"/)
  assert.match(text(form('20')), /Edit Payment API health/)
  assert.match(text(form('20')), /Save changes/)
  // Every field has a label, and every label a field.
  for (const [, id] of blank.matchAll(/<label[^>]*for="([^"]+)"/g)) assert.ok(blank.includes(`id="${id}"`), id)
})

test('the delete dialog sorts the rules made for it from the ones it shares', () => {
  const { rules } = alertsFor(alertsStore().getState())
  const [docs] = monitorRows(MONITORS.filter(m => m.id === 15), rules, checkSpan(HOUR))
  const said = row => text(render(<DeleteMonitorDialog row={row} onConfirm={noop} onCancel={noop} />))
  assert.match(said(docs), /Docs stops being checked and leaves the list\. 1 alert rule watches it and will stay, with no data to read: Synthetic down - Docs Cancel Delete monitor/)
  const shared = { ...docs, rules: docs.rules.map(w => ({ ...w, alone: false })) }
  assert.match(said(shared), /1 alert rule also watches other monitors and will go on without this one:/)
  assert.doesNotMatch(said({ ...docs, rules: [] }), /alert rule/)
})

test('the alert button says what its rules are doing', () => {
  const { rules } = alertsFor(alertsStore().getState())
  const button = id => render(<MonitorAlerts row={monitorRows(MONITORS.filter(m => m.id === id), rules, checkSpan(HOUR))[0]} onOpenLink={noop} />)
  assert.match(button(20), /aria-label="Create alert for Payment API health"/)
  assert.match(button(14), /aria-label="Alert rules for Marketing Site: 1 rule, paused"/)
  assert.match(button(15), /aria-haspopup="menu"/)
})

test('no page prints a status code a check received, or an em dash in a sentence', () => {
  for (const out of [list('', { kind: 'preset', value: '7d' }), page(18), page(20), page(24), form(), form('20')]) {
    const said = [out.replace(/<[^>]+>/g, '|'), ...[...out.matchAll(/(?:title|aria-label)="([^"]*)"/g)].map(m => m[1])].join(' | ')
    // A figure nothing was measured for is a dash alone, not a pause in a line.
    assert.doesNotMatch(said, /[a-z.] — [a-zA-Z]/)
    assert.doesNotMatch(said.replace(/Accepts [^.]*\./g, ''), /\b(503|403)\b/)
  }
})
