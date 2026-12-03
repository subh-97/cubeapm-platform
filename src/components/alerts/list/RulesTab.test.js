// The Rules tab rendered from a URL the way a cold load renders it, over the
// seed (docs/alerts/PLAN.md P2 "Done when": the payment incident is the first
// thing on the page, a snoozed or paused rule is distinguishable from an OK
// one without expanding anything, and every control carries a name — icon-only
// Snooze and View through title and aria-label, not left nameless (rule 4)).
//
// What a click or a key does needs a DOM and is checked in the running page;
// the contracts behind them are tested beside the pure modules here.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { resolveWindow } from '@/data/timeWindow'
import { parseAlertsSearch } from '@/utils/alertsUrl'
import { seededAlerts, quietAlerts, emptyAlerts } from './fixtures.js'
import { pinStore } from '@/utils/alerts/pins'
import RulesTab from './RulesTab.jsx'

const noop = () => {}
const hour = resolveWindow({ kind: 'preset', value: '1h' })

// A server render's own warnings (BrowserView.test.js says the same): menus
// and selects settle in layout effects a server render skips.
const EXPECTED = /useLayoutEffect does nothing on the server/
function page(search = '', { alerts = seededAlerts(hour), ...props } = {}) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try {
    return renderToStaticMarkup(
      <MemoryRouter initialEntries={[`/alerts${search}`]}>
        <RulesTab
          win={hour} alerts={alerts} url={parseAlertsSearch(search)} onUrlChange={noop}
          onOpenLink={noop} setToast={noop} setTimeRange={noop} {...props}
        />
      </MemoryRouter>,
    )
  } finally {
    Object.assign(console, { warn, error })
  }
}

const rowIds = html => [...html.matchAll(/class="rtab-rule[^"]*" id="[^"]+" data-rule-id="([^"]+)"/g)].map(m => m[1])
const ENTITIES = { '&#x27;': '\'', '&amp;': '&', '&gt;': '>', '&lt;': '<', '&quot;': '"' }
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&amp;|&gt;|&lt;|&quot;/g, e => ENTITIES[e]).replace(/\s+/g, ' ').trim()
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null

test('above the rules: the timeline, with no title, state pills, banner or "Updated" line', () => {
  // The State facet's counts and the first row already say what is
  // firing now, so the band does not say it again; how old the data is sits
  // in the page bar beside Auto (AlertsView.test).
  const html = page()
  const band = html.slice(0, html.indexOf('class="rtab-frame"'))
  assert.match(band, /class="panel rtab-tl is-collapsed"/, 'the timeline is there while something fires, folded to its head')
  assert.match(band, /<button type="button" class="panel-head rtab-tl-head" aria-expanded="false"/)
  for (const gone of [/Firing now/, /summary-pill/, /rtab-banner/, /state as of now/, /Updated /]) assert.doesNotMatch(band, gone)
  assert.equal(rowIds(html)[0], '501', 'the payment incident leads the rules instead')
})

test('rows come worst first in one list, with no group headers', () => {
  const html = page()
  const ids = rowIds(html)
  assert.equal(ids[0], '501')
  assert.ok(ids.indexOf('501') < ids.indexOf('503'), 'firing before pending')
  assert.ok(ids.indexOf('513') < ids.indexOf('507'), 'a rule error before a snoozed rule that fires')
  assert.ok(ids.indexOf('507') < ids.indexOf('426'), 'which comes before OK')
  assert.doesNotMatch(html, /rtab-group/, 'no group sections or headers')
  assert.match(html, /<div class="rtab-rules">/)
})

test('SLO-managed rules are left off the Rules tab, the Source facet included', () => {
  const html = page()
  // 9011 and 9012 are the seed's SLO burn-rate rules.
  assert.doesNotMatch(html, /data-rule-id="9011"|data-rule-id="9012"/, 'no SLO rule row')
  const results = html.slice(html.indexOf('<div class="rtab-rules"'))
  // The SLO source chip reads "SLO"; the synthetic rules' chip ("Synthetic")
  // stays, so match the SLO label and managed note specifically.
  assert.doesNotMatch(results, /From the SLO for|>SLO<\/span>/, 'no SLO source chip or managed note')
  const filters = html.slice(html.indexOf('class="logs-filters"'), html.indexOf('class="rtab-main"'))
  assert.doesNotMatch(filters, /SLO/, 'the Source facet offers only listed sources, so no SLO')
})

test('a rule\'s group is a tag on its expanded row, first among its tags', () => {
  const html = page('?rule_id=501')
  const dStart = html.indexOf('aria-label="payment-service error rate: details"')
  const details = html.slice(dStart, html.indexOf('data-rule-id="', dStart))
  assert.match(details, /<dt>Tags<\/dt><dd class="rtab-d-list"><span class="rtab-tag">group: Payments<\/span>/)
  // Every rule has a group, so every expanded rule shows one, even one with no other tags.
  const paused = page('?rule_id=427')
  assert.match(paused.slice(paused.indexOf('aria-label="Synthetic down - Marketing Site: details"')), /<span class="rtab-tag">group: [^<]+<\/span>/)
})

test('a snoozed rule and a paused one read as such without expanding anything', () => {
  const html = page()
  const row = id => html.slice(html.indexOf(`data-rule-id="${id}"`), html.indexOf('class="rtab-rule-actions"', html.indexOf(`data-rule-id="${id}"`)))
  assert.match(row('507'), /class="alr-chip suppressed"[^>]*>[\s\S]*?Snoozed · \d+m left/)
  assert.match(row('507'), /title="State: Firing \(warning\)">Firing</, 'snoozed, and still firing at warning (D10)')
  // Paused rules are listed, not folded away (the user's call, 2026-12-02),
  // each with its own chip, after every other rule.
  assert.match(row('427'), /title="State: Paused">[\s\S]*?Paused</)
  assert.doesNotMatch(html, /rtab-fold/, 'no fold')
  const paused = new Set(seededAlerts(hour).rules.filter(r => r.state === 'paused' || r.status === 'PAUSED').map(r => String(r.id)))
  const ids = rowIds(html).slice(0, 20)
  const firstPaused = ids.findIndex(id => paused.has(id))
  assert.ok(firstPaused > 0 && ids.slice(firstPaused).every(id => paused.has(id)), 'after every other rule')
})

test('every control carries a name, even the icon-only Snooze and Pause (rule 4)', () => {
  const html = page('?rule_id=501')
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
  assert.ok(buttons.length > 40)
  for (const [, attrs, inner] of buttons) {
    const named = text(inner).length > 0 || /aria-label="[^"]+"/.test(attrs)
    assert.ok(named, `unlabelled button: <button${attrs}>${inner.slice(0, 80)}`)
  }
  const toggles = [...html.matchAll(/<button type="button" class="rtab-rule-toggle"[^>]*>/g)].map(m => m[0])
  assert.ok(toggles.every(t => /aria-label="Details for [^"]+"/.test(t) && /aria-expanded="(true|false)"/.test(t)))
  for (const [, attrs, inner] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
    assert.ok(text(inner).length > 0 || /aria-label="[^"]+"/.test(attrs), `unlabelled link: <a${attrs}>`)
  }
  const menus = html.match(/class="hbtn small alr-menu-btn[^"]*"[\s\S]*?<\/button>/g) ?? []
  assert.ok(menus.some(m => /Snooze/.test(text(m))) && menus.some(m => /Actions/.test(text(m))))
  for (const div of html.match(/<div[^>]*role="button"[^>]*>/g) ?? []) assert.ok(attr(div, 'title'), div)
})

test('every row has a pin right after its state, labelled, unset until the viewer sets it', () => {
  const html = page()
  const rows = html.match(/<div class="rtab-rule-state">[\s\S]*?<\/div><\/div>/g) ?? []
  assert.equal(rows.length, rowIds(html).length)
  for (const state of rows) {
    assert.match(state, /^<div class="rtab-rule-state"><div class="rtab-state-line"><span class="alr-chip[^"]*"[^>]*>[\s\S]*?<\/span><button type="button" class="rtab-pin" aria-pressed="false" aria-label="Pin [^"]+ to the top" title="Pin to the top">/,
      'the chip, then the pin')
  }
})

test('a pinned rule leads the list with its pin set, above the incident, paused or not', () => {
  const store = pinStore()
  const undoWarning = store.toggle(504)
  const undoPaused = store.toggle(427)
  try {
    const html = page()
    assert.deepEqual(rowIds(html).slice(0, 3), ['504', '427', '501'], 'pins first, worst first among them, then the incident')
    const pin = id => html.match(new RegExp(`data-rule-id="${id}"[\\s\\S]*?(<button type="button" class="rtab-pin[^>]*>)`))[1]
    assert.match(pin('504'), /class="rtab-pin is-pinned" aria-pressed="true"[^>]*title="Unpin from the top"/)
    assert.match(pin('501'), /class="rtab-pin" aria-pressed="false"/)
    assert.equal(rowIds(html).filter(id => id === '427').length, 1, 'the pinned paused rule is drawn once')
  } finally {
    undoPaused()
    undoWarning()
  }
  assert.equal(pinStore().getSnapshot().size, 0)
})

test('a row\'s controls: View (an eye), Edit (a pencil), Notification history (a clock), Snooze, then Actions (a vertical ⋮)', () => {
  const html = page('?rule_id=501') // firing, active, not SLO
  const start = html.indexOf('data-rule-id="501"')
  const block = html.slice(html.indexOf('class="rtab-rule-actions"', start), html.indexOf('</div></div></div>', start))
  // Snooze is icon-only: its word is there for a screen reader, named for the rule.
  assert.match(block, /aria-label="Snooze payment-service error rate"/)
  assert.match(block, /<span class="sr-only">Snooze<\/span>/)
  // View is the rule's page, an eye alone, named for a screen reader and a pointer.
  assert.match(block, /<a class="hbtn small icon-only" href="\/alerts\/501" aria-label="View payment-service error rate" title="View rule"><svg[^>]*lucide-eye/)
  // Edit is a link to the editor, a pencil alone, named; it is no longer in the menu.
  assert.match(block, /<a class="hbtn small icon-only" href="\/alerts\/501\/edit" aria-label="Edit payment-service error rate" title="Edit rule"><svg[^>]*lucide-pencil[\s\S]*?<\/svg><\/a>/)
  assert.doesNotMatch(block, /aria-label="Pause /, 'Pause is back in the Actions menu')
  // Notification history is a link to the rule's sends, a clock alone, named; it left the menu too.
  assert.match(block, /<a class="hbtn small icon-only" href="\/alerts\?tab=alert-logs&amp;rule_id=501" aria-label="Notification history for payment-service error rate" title="Notification history"><svg[^>]*lucide-history/)
  // Actions is a vertical ⋮ alone: its word is for a screen reader, no chevron.
  const actions = block.match(/<button[^>]*aria-label="Actions for payment-service error rate"[\s\S]*?<\/button>/)?.[0] ?? ''
  assert.match(actions, /lucide-ellipsis-vertical/)
  assert.match(actions, /<span class="sr-only">Actions<\/span>/)
  assert.doesNotMatch(actions, /chev/, 'no chevron')
  // In the user's order.
  const at = re => block.search(re)
  assert.ok(at(/lucide-eye/) < at(/lucide-pencil/) && at(/lucide-pencil/) < at(/lucide-history/) && at(/lucide-history/) < at(/Snooze/) && at(/Snooze/) < at(/lucide-ellipsis-vertical/))
  // Snooze is on every rule: a quiet one can be snoozed ahead of trouble; a
  // paused one shows it disabled, saying why.
  const controls = id => {
    const from = html.indexOf('class="rtab-rule-actions"', html.indexOf(`data-rule-id="${id}"`))
    return html.slice(from, html.indexOf('</div></div>', from))
  }
  const snoozeOf = id => controls(id).match(/<button[^>]*aria-label="Snooze [^"]*"[^>]*>/)?.[0]
  assert.ok(snoozeOf('509') && !/disabled/.test(snoozeOf('509')), 'a quiet rule can be snoozed')
  assert.match(snoozeOf('427') ?? '', /disabled=""[^>]*title="A paused rule sends nothing to snooze"|title="A paused rule sends nothing to snooze"[^>]*disabled=""/)
})

test('how long a rule has been in its state, and any snooze or mute, sit small under its name', () => {
  const html = page()
  const start = html.indexOf('data-rule-id="501"')
  const row = html.slice(start, html.indexOf('class="rtab-rule-actions"', start))
  assert.match(row, /<div class="rtab-rule-main">[\s\S]*?class="rtab-rule-name"[\s\S]*?<div class="rtab-rule-sentence"><span class="rtab-since">Firing \d+m<\/span>/)
  assert.doesNotMatch(html, /rtab-rule-since/)
  // 507 is snoozed: its chip follows its age on that line, not the state chip.
  const at = html.indexOf('data-rule-id="507"')
  const snoozed = html.slice(at, html.indexOf('class="rtab-rule-actions"', at))
  const state = snoozed.slice(0, snoozed.indexOf('class="rtab-rule-main"'))
  assert.doesNotMatch(state, /alr-chip suppressed/, 'not under the state chip')
  assert.match(snoozed, /<div class="rtab-rule-sentence"><span class="rtab-since">Firing \d+m<\/span><span class="alr-chip suppressed"[^>]*>[\s\S]*?Snoozed/)
})

test('no row carries Pause or Resume: both are in Actions, a paused rule\'s included', () => {
  const html = page()
  assert.doesNotMatch(html, /aria-label="(Pause|Resume) /)
  assert.ok(rowIds(html).includes('427'), 'the paused rule has its row')
})

test('rule_id opens its rule in place, with its settings, snoozes and alerts', () => {
  const html = page('?rule_id=507')
  const toggle = html.match(/<button type="button" class="rtab-rule-toggle"[^>]*aria-label="Details for shipment-service p90 latency"[^>]*>/)?.[0]
  assert.equal(attr(toggle, 'aria-expanded'), 'true')
  const panelId = attr(toggle, 'aria-controls')
  const panel = html.slice(html.indexOf(`id="${panelId}"`))
  assert.match(panel, /role="region" aria-label="shipment-service p90 latency: details"/)
  const words = text(panel.slice(0, panel.indexOf('data-rule-id="')))
  for (const w of ['Check every 1m', 'Fire after 5m', 'Notification grouping', 'Unsnooze', 'Last evaluated', '1 alert', 'Traces', 'Logs']) {
    assert.ok(words.includes(w), w)
  }
  // No row of links back out: the rule's own name opens its page.
  assert.doesNotMatch(panel.slice(0, panel.indexOf('data-rule-id="')), /Open rule|Open in Explore|rtab-d-foot/)
  // The raw query stands under the sentence, as the main platform shows it.
  assert.match(panel, /<dt>Query<\/dt><dd class="rtab-d-query"><code>[^<]/)
  assert.equal((html.match(/aria-expanded="true" aria-controls="rtab-rule-/g) ?? []).length, 1, 'only that one is open')
})

test('a rule made from a template opens on "From templates, alert when…"; one written from scratch on its settings', () => {
  const panelOf = (html, id) => {
    const at = html.indexOf(`id="rtab-rule-${id}-details"`)
    return html.slice(at, html.indexOf('</dl>', at))
  }
  const fromTemplate = panelOf(page('?rule_id=501'), 501)
  assert.match(fromTemplate, /<p class="rtab-d-sentence">From templates, alert when Error % of payment-service is above 1%/)
  const scratch = panelOf(page('?rule_id=503'), 503)
  assert.doesNotMatch(scratch, /rtab-d-sentence/, 'no sentence for a rule written from scratch')
  assert.match(scratch, /<dt>Source<\/dt>/)
})

test('a rule\'s alerts fold past two: the first two, and Show all at the head\'s right', () => {
  const html = page('?rule_id=515') // CPU high: three hosts fire
  const panel = html.slice(html.indexOf('id="rtab-rule-515-details"'))
  const list = panel.slice(panel.indexOf('class="rtab-inst"'))
  assert.match(list, /<h4 class="rtab-inst-head">3 alerts<\/h4><button type="button" class="rtab-inst-toggle" aria-expanded="false" aria-controls="rtab-rule-515-details-alerts">Show all<svg[^>]*lucide-chevron-down/)
  assert.equal((list.match(/class="rtab-inst-row"/g) ?? []).length, 2, 'folded to the first two')
  // Two or fewer: every one, and no toggle.
  const one = page('?rule_id=501')
  const own = one.slice(one.indexOf('id="rtab-rule-501-details"'))
  assert.doesNotMatch(own.slice(own.indexOf('class="rtab-inst"')), /rtab-inst-toggle/)
})

test('state counts sit above the list; each is the search for its state, pressed while it is the search', () => {
  const strip = html => html.slice(html.indexOf('class="rtab-counts"'), html.indexOf('class="rtab-frame"'))
  const tiles = html => [...strip(html).matchAll(/<button type="button" class="rtab-count([^"]*)" aria-pressed="(true|false)" title="([^"]*)">([\s\S]*?)<\/button>/g)]
    .map(([, cls, pressed, title, inner]) => ({ cls, pressed: pressed === 'true', title, words: text(inner) }))
  const plain = tiles(page())
  assert.deepEqual(plain.map(t => t.words.replace(/ \d+$/, '')), ['Critical firing', 'Warning firing', 'Pending', 'Rule error', 'No data', 'Normal', 'Off'])
  assert.ok(plain.every(t => !t.pressed) && plain[0].title === 'Search state:critical')
  const total = plain.reduce((n, t) => n + Number(/\d+$/.exec(t.words)[0]), 0)
  assert.equal(total, seededAlerts(hour).rules.filter(r => r.managedBy?.kind !== 'slo').length, 'every rule in one state')
  // A state search lights its tile, and the list is what the count says.
  const html = page('?q=state:critical')
  const lit = tiles(html).find(t => t.pressed)
  assert.equal(lit?.words.replace(/ \d+$/, ''), 'Critical firing')
  assert.equal(lit.title, 'Clear this search')
  assert.equal(rowIds(html).length, Number(/\d+$/.exec(lit.words)[0]))
})

test('what a rule watches is in the body under its label, not on the row', () => {
  const html = page('?rule_id=501')
  const row = html.slice(html.indexOf('data-rule-id="501"'), html.indexOf('class="rtab-rule-actions"', html.indexOf('data-rule-id="501"')))
  assert.doesNotMatch(row, /rtab-scope/, 'no scope chip on the row')
  const panel = html.slice(html.indexOf('id="rtab-rule-501-details"'))
  assert.match(panel, /<dt>Service<\/dt><dd><span class="rtab-scope" title="Service: payment-service">[\s\S]*?payment-service<\/span><\/dd>/)
})

test('Notifies is in the body, not the row: a line per contact point, every channel and email address on its own', () => {
  assert.doesNotMatch(page(), /rtab-notifies/, 'the row no longer says who it tells')
  const notifiesOf = id => {
    const html = page(`?rule_id=${id}`)
    const panel = html.slice(html.indexOf(`id="rtab-rule-${id}-details"`))
    return panel.slice(panel.indexOf('<dt>Notifies</dt>'), panel.indexOf('<dt>Mutes</dt>'))
  }
  const dests = section => [...section.matchAll(/<li class="rtab-dest" title="([^"]+)"/g)].map(m => m[1])
  const payments = notifiesOf(501)
  assert.match(payments, /<span class="rtab-notify-name">Payments on-call<\/span>/)
  assert.deepEqual(dests(payments), ['Slack: #payments-oncall', 'PagerDuty: Payments'])
  // One email destination with two addresses: each its own chip.
  const platform = dests(notifiesOf(513))
  assert.ok(platform.includes('Email: platform@cubedemo.example') && platform.includes('Email: sre@cubedemo.example'), platform.join(' | '))
  assert.equal(platform.length, 3, 'the two addresses and the Teams webhook')
  // A rule's own destination, outside any contact point.
  const own = notifiesOf(426)
  assert.match(own, /<span class="rtab-notify-name is-own">One-off<\/span>/)
  assert.deepEqual(dests(own), ['Email: oncall@cubedemo.example'])
})

test('an alert counts "Firing" from when it fired, matching its rule, not from when it began pending', () => {
  // The instance's activeAt is when it went pending; five minutes later it
  // fired. Counting from activeAt made the instance read "Firing 20m" under a
  // rule reading "Firing 15m".
  const html = page('?rule_id=501')
  const toggle = html.match(/<button type="button" class="rtab-rule-toggle"[^>]*aria-label="Details for payment-service error rate"[^>]*>/)?.[0]
  const panelId = attr(toggle, 'aria-controls')
  const at = html.indexOf(`id="${panelId}"`)
  const row = text(html.slice(html.lastIndexOf('class="rtab-rule', html.indexOf(toggle)), at))
  const panel = text(html.slice(at, html.indexOf('data-rule-id="', at)))
  const ruleSince = row.match(/Firing (\d+[a-z]+(?: \d+[a-z]+)?)/)?.[1]
  const alertSince = panel.match(/Firing (\d+[a-z]+(?: \d+[a-z]+)?)/)?.[1]
  assert.ok(ruleSince, 'the rule says how long it has fired')
  assert.equal(alertSince, ruleSince)
})

test('an alert on a host offers that host, beside the evidence its labels reach', () => {
  const html = page('?rule_id=515')
  const toggle = html.match(/<button type="button" class="rtab-rule-toggle"[^>]*aria-label="Details for CPU high on ‹host\.name›"[^>]*>/)?.[0]
  const at = html.indexOf(`id="${attr(toggle, 'aria-controls')}"`)
  const panel = html.slice(at, html.indexOf('data-rule-id="', at))
  const alerts = [...panel.matchAll(/<div class="rtab-inst-row">([\s\S]*?)<div class="rtab-inst-links">([\s\S]*?)<\/div>/g)]
  assert.match(panel, /<h4 class="rtab-inst-head">3 alerts<\/h4>/, 'one alert per host')
  assert.equal(alerts.length, 2, 'the first two drawn; the third behind Show all')
  for (const [, row, links] of alerts) {
    const host = /title="host\.name: ([^"]+)"/.exec(row)?.[1]
    assert.ok(host, 'the alert names its host')
    const ways = [...links.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, inner]) => ({ attrs, text: text(inner) }))
    assert.deepEqual(ways.map(w => w.text), ['Host'], 'no service, so no Traces or Logs')
    assert.equal(attr(ways[0].attrs, 'title'), `Open ${host} on Infrastructure`)
  }
})

test('rule_id of a paused rule opens its row', () => {
  const html = page('?rule_id=427')
  assert.match(html, /data-rule-id="427"/)
  assert.match(html, /aria-label="Synthetic down - Marketing Site: details"/)
  assert.match(html, /Never evaluated/)
})

test('one stale line however many refreshes failed, and the data stays', () => {
  const html = page('', { stale: { since: hour.nowSec - 300 }, onRetry: noop })
  assert.equal((html.match(/Couldn&#x27;t refresh, showing data from \d\d:\d\d/g) ?? []).length, 1)
  assert.match(html, />Retry<\/button>/)
  assert.ok(rowIds(html).length > 10, 'the last good rows are still listed')
})

test('loading draws skeletons in the rows\' and band\'s own shapes, and nothing else', () => {
  const html = page('', { loading: true })
  assert.ok((html.match(/ovsk-bone/g) ?? []).length > 20)
  assert.equal(rowIds(html).length, 0)
  assert.doesNotMatch(html, /rtab-banner/)
  assert.doesNotMatch(html, /rtab-controls/)
})

test('no rules at all says what goes here and offers a start from a service', () => {
  const html = page('', { alerts: emptyAlerts(hour) })
  assert.match(html, /No alert rules yet/)
  assert.match(html, /Start from a service/)
  assert.match(text(html), /payment-service Error % > 3% critical, > 1% warning, for 5m/)
  assert.match(html, />New rule<\/button>/)
})

test('filters that match nothing name themselves, a seeded value at 0 included, with Clear', () => {
  const html = page('?source=nosuchsource')
  assert.match(html, /No rules match these filters/)
  const filters = text(html.match(/<ul class="rtab-empty-list" aria-label="Active filters">[\s\S]*?<\/ul>/)?.[0] ?? '')
  assert.equal(filters, 'Source nosuchsource · 0', 'the seeded-but-absent value stays, at 0')
  assert.match(html, /class="search-empty-clear">Clear filters</)
})

test('a calm day is one line, with the timeline closed until asked for', () => {
  const html = page('', { alerts: quietAlerts(hour) })
  assert.match(html, /Nothing firing · no alert fired in the last 1 hour/)
  assert.doesNotMatch(html, /rtab-banner/)
  assert.doesNotMatch(html, /class="panel rtab-tl"/)
})

test('the toolbar is Home\'s table search; a rule starts from the banners above; no Group by', () => {
  const html = page()
  const bar = html.slice(html.indexOf('<div class="rtab-toolbar">'), html.indexOf('<div class="rtab-rules"'))
  assert.match(bar, /<div class="pod-search-wrap"><div class="svc-search pod-search-field">/, 'the shared TableQuerySearch, as on Home')
  assert.match(bar, /placeholder="Search name, group, service, label or state \( eg\. name:abc AND label\.tag:value \)"/)
  assert.doesNotMatch(bar, /qb-input|qb-chip/, 'no chip bar')
  assert.doesNotMatch(bar, /rtab-quick-chip/, 'no quick chips')
  assert.doesNotMatch(bar, /New rule/)
  assert.doesNotMatch(bar, /Group by|filter-select/)
  assert.match(html, /<section class="rtab-slot rtab-create is-scratch"[\s\S]*?<\/svg>Create rule<\/button>/)
  // The template banner is a link to Browse Templates, a page of its own, not a drawer's trigger.
  const template = html.slice(html.indexOf('<section class="rtab-slot rtab-create is-template"'), html.indexOf('<section class="rtab-slot rtab-create is-scratch"'))
  assert.match(template, /<a class="hbtn rtab-create-cta" href="\/alerts\/templates">Browse<svg/)
  assert.doesNotMatch(template, /aria-haspopup|<button/)
  // An old link's grouping is read past: the list is one list whatever it asks for.
  for (const g of ['service', 'contact', 'none']) {
    const linked = page(`?group_by=${g}`)
    assert.deepEqual(rowIds(linked), rowIds(html), g)
    assert.doesNotMatch(linked, /rtab-group/, g)
  }
})

test('the filter rail is the catalog: checkbox lists, tri-state toggles, text boxes and a section per tag key', () => {
  const html = page()
  const rail = html.slice(html.indexOf('class="logs-filters-scroll"'), html.indexOf('class="rtab-main"'))
  for (const title of ['Group \\(Tags\\)', 'State', 'Health', 'Source', 'Type', 'Receiver group']) {
    assert.match(rail, new RegExp(`class="facet-title-btn"[^>]*>${title}<`), `checkbox list: ${title}`)
  }
  for (const label of ['Enabled', 'Has receiver', 'Muted now', 'Notification grouping']) {
    assert.match(rail, new RegExp(`class="facet-group facet-toggle"[^>]*aria-label="${label}"`), `toggle: ${label}`)
  }
  assert.doesNotMatch(rail, /aria-label="Alert name"/, 'Alert name is searched from the bar, not the rail')
  assert.match(rail, /class="facet-group facet-text"[^>]*aria-label="Query contains"/)
  assert.match(rail, /class="facet-title-btn"[^>]*>kind</, 'one section per tag key')
})

test('a filtered link fills the bar with its search and keeps the rail\'s filters beside it', () => {
  const html = page('?state=firing&q=payment')
  const bar = html.slice(html.indexOf('<div class="rtab-toolbar">'), html.indexOf('<div class="rtab-rules"'))
  assert.match(bar, /<input[^>]*value="payment"/)
  assert.match(text(bar), /\d+ of \d+ rules/, 'the count under the field')
  assert.ok(rowIds(html).length > 0)
  assert.ok(rowIds(html).every(id => rowIds(page('?q=payment')).includes(id) && rowIds(page('?state=firing')).includes(id)), 'both narrow the list')
})

test('a link\'s search arrives in the search field and filters the list; old alert= and svc= links too', () => {
  const field = html => html.slice(html.indexOf('<div class="rtab-toolbar">'), html.indexOf('<div class="rtab-rules"'))
  const html = page('?q=redis')
  assert.match(field(html), /<input[^>]*value="redis"/)
  assert.deepEqual(rowIds(html), ['514'])
  // The chip bar's name filter and the service page's link, in the bar's words.
  assert.match(field(page('?alert=redis')), /<input[^>]*value="redis"/)
  const svc = page('?svc=order-service')
  assert.match(field(svc), /<input[^>]*value="service:order-service"/)
  assert.deepEqual(rowIds(svc).sort(), ['505', '506'])
})

test('nothing sits between the toolbar and the rules, and rows are not selectable', () => {
  const html = page()
  const between = html.slice(html.indexOf('<div class="rtab-toolbar">'), html.indexOf('<div class="rtab-rules"'))
  assert.doesNotMatch(between, /rtab-controls|rules · |Select all/)
  assert.doesNotMatch(html, /data-row-select|type="checkbox" class="rtab-check"/)
})

test('a long list draws twenty rows then more on scroll; a linked rule past the cut is drawn', () => {
  // 427 is the twentieth rule (paused). Linked, the first twenty draw, with
  // the twenty-first (428) left for a scroll (the sentinel).
  const cut = page('?rule_id=427')
  const cutIds = rowIds(cut)
  assert.equal(cutIds.length, 20)
  assert.equal(cutIds.at(-1), '427')
  assert.ok(!cutIds.includes('428'), 'the twenty-first waits for a scroll')
  assert.match(cut, /class="reveal-sentinel"/)
  // 428 is the twenty-first; linked, every rule down to it is drawn (keep).
  const html = page('?rule_id=428')
  const ids = rowIds(html)
  assert.equal(ids.length, 21)
  assert.equal(ids.at(-1), '428')
  assert.ok(ids.includes('427') && ids.includes('433'))
})
