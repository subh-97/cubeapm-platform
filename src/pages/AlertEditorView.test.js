// The rule editor's page (docs/alerts/DESIGN.md D6, D13, D18), rendered from
// each way in: a blank rule, an edit, a clone, a card's payload, a template, a
// Logs bar's payload, and the two ways in that cannot edit — a rule that is
// gone, and one its SLO owns. What a click does is checked in the browser;
// this pins what each way in opens on: the head banner, the stepper's open
// step and done steps, and, from a template, how the rule stands against it.
// The preview folded into the head has its own tests (headPreview.test.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { alertPayloadForCard, alertPayloadForQuery } from '@/utils/alerts/editorPayloads'
import { RULE_TEMPLATES, templatePayload } from '@/utils/alerts/ruleTemplates'
import AlertEditorView from './AlertEditorView.jsx'

const noop = () => {}
const EXPECTED = /width\(\d+\) and height\(\d+\) of chart|useLayoutEffect does nothing on the server/
function page({ path = '/alerts/new', ruleId = null, state, incoming } = {}) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try {
    return renderToStaticMarkup(
      <MemoryRouter initialEntries={[{ pathname: path, state }]}>
        <AlertEditorView
          ruleId={ruleId} goHome={noop} timeRange={{ kind: 'preset', value: '1h' }} setTimeRange={noop}
          setToast={noop} onOpenLink={noop} incoming={incoming} onIncomingApplied={noop}
        />
      </MemoryRouter>,
    )
  } finally {
    Object.assign(console, { warn, error })
  }
}
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
const inputValues = html => [...html.matchAll(/<input[^>]*value="([^"]*)"/g)].map(m => m[1])

// The steps, as the bar lists them: title, whether showing, done, complete,
// what is left in it beside the title (if anything), the hover title on its
// face, and what a screen reader is told before the title.
const steps = html => [...html.matchAll(/<li class="ae-step([^"]*)">([\s\S]*?)<\/li>/g)]
  .map(([, cls, item]) => ({
    title: item.match(/class="ae-step-title">([^<]+)</)[1].replace(/&amp;/g, '&'),
    open: /aria-current="step"/.test(item),
    done: /is-done/.test(cls),
    complete: /is-complete/.test(cls),
    current: /is-current/.test(cls),
    line: item.match(/class="ae-step-issues">([^<]+)</)?.[1] ?? null,
    hover: item.match(/<span class="ae-step-face" title="([^"]*)">/)?.[1].replace(/&amp;/g, '&') ?? null,
    said: item.match(/<span class="sr-only">([^<]+)<\/span>/)?.[1] ?? null,
    tick: /<span class="ae-step-mark" aria-hidden="true"><svg[^>]*class="lucide lucide-check/.test(item),
  }))
// What shows under the bar: each step's panel, by its number.
const panel = (html, n) => html.slice(html.indexOf(`id="ae-step-${n}-panel"`), n < 4 ? html.indexOf(`id="ae-step-${n + 1}-panel"`) : undefined)

test('a new rule opens on the first of four steps, in production\'s order, and says what it still needs', () => {
  const html = page()
  assert.deepEqual(steps(html).map(s => s.title), ['Query & condition', 'Evaluation & details', 'Notifications', 'Mutes & access'])
  assert.deepEqual(steps(html).map(s => s.open), [true, false, false, false], 'one step showing at a time')
  assert.ok(steps(html).every(s => !s.done && !s.complete), 'a new rule has done nothing yet')
  // Across (since 2026-12-16): one panel, the bar of the four steps first and
  // every step's panel after it, all but the one showing hidden.
  assert.match(html, /<div class="ae-steps"><ol class="ae-stepper" aria-label="Steps to make the rule"><li class="ae-step is-current"><button type="button" id="ae-step-1" class="ae-step-toggle" aria-controls="ae-step-1-panel" aria-current="step"><span class="ae-step-face" title="Query &amp; condition"><span class="ae-step-mark" aria-hidden="true">1<\/span>/)
  assert.ok(html.indexOf('</ol>', html.indexOf('class="ae-stepper"')) < html.indexOf('id="ae-step-1-panel"'), 'the bar comes before the steps it shows')
  assert.equal((html.match(/<section id="ae-step-\d-panel" class="ae-step-body" aria-labelledby="ae-step-\d-name" hidden="">/g) ?? []).length, 3, 'the other three are hidden')
  assert.match(panel(html, 1), /^id="ae-step-1-panel" class="ae-step-body" aria-labelledby="ae-step-1-name"><h2 class="ae-step-name" id="ae-step-1-name">Query &amp; condition<\/h2>/, 'the step showing is named by its heading')
  // The bar names the steps, and beside a title says only what is left in that
  // step (no summary of what it holds, since review): nothing, before anyone
  // leaves a step or tries to save.
  assert.deepEqual(steps(html).map(s => s.line), [null, null, null, null])
  const bar = html.slice(html.indexOf('<ol class="ae-stepper"'), html.indexOf('</ol>', html.indexOf('<ol class="ae-stepper"')))
  assert.equal(text(bar).trim(), '1 Step 1 of 4: Query & condition 2 Step 2 of 4: Evaluation & details 3 Step 3 of 4: Notifications 4 Step 4 of 4: Mutes & access', 'each step its mark and its title, and nothing more')
  // Each step's face holds its name whole in its title, the showing step's
  // too, for when the bar cuts it short or shows only the marks: inside the
  // button, whose name its words already are, so that it is a tooltip only.
  assert.deepEqual(steps(html).map(s => s.hover), ['Query & condition', 'Evaluation & details', 'Notifications', 'Mutes & access'])
  assert.doesNotMatch(html, /<button[^>]*class="ae-step-toggle"[^>]*title=/, 'no title on a step\'s button: it would be read again as its description')
  assert.doesNotMatch(html, /<li class="ae-step[^"]*" title=/, 'nor on its column: it would be read as the list item\'s name')
  assert.deepEqual(steps(html).map(s => s.said), ['Step 1 of 4: ', 'Step 2 of 4: ', 'Step 3 of 4: ', 'Step 4 of 4: '])
  assert.ok(steps(html).every(s => !s.tick), 'each mark its number')
  // Step 1 runs query, then the type (Static / Anomaly), then the thresholds it
  // decides (D6 as revised 2026-12-16; production puts the type first).
  const one = panel(html, 1)
  assert.ok(one.indexOf('class="ex-card ae-query-card"') < one.indexOf('id="ae-field-kind"'), 'the query comes first')
  assert.ok(one.indexOf('id="ae-field-kind"') < one.indexOf('id="ae-field-tiers"'), 'the type sits just above the thresholds')
  assert.match(one, /<\/div><\/div><div class="ae-row"><div class="seg-toggle" role="radiogroup" aria-label="Alert type" id="ae-field-kind">[\s\S]*?<\/div><\/div><div class="ae-tiers" id="ae-field-tiers"/, 'with nothing between it and them')
  // The step showing ends with its way on; the first has no Back.
  assert.match(panel(html, 1), /class="hbtn primary ae-step-next">Continue<svg/)
  assert.doesNotMatch(panel(html, 1), /ae-step-back/)
  assert.match(panel(html, 4), /class="hbtn primary ae-step-next">Save rule<\/button>/, 'the last step ends with Save')
  // The head is the name, then the preview, folded where Cancel and Save stood
  // until 2026-12-16. A rule started from scratch has no sentence yet: it
  // comes in once step 1 is complete.
  assert.doesNotMatch(html, /<section class="ae-head"|ae-sentence/, 'no sentence until the first step is complete')
  assert.doesNotMatch(html, /ae-head-eyebrow/, 'the crumb already says New rule; the banner does not repeat it')
  // The name is a blank, the pen inside it, empty and reading "Rule name" on a new rule.
  assert.match(html, /<label class="ae-head-name-field"><svg[^>]*class="lucide lucide-pen ae-head-name-icon" aria-hidden="true">[\s\S]*?<\/svg><input class="ae-head-name" placeholder="Rule name" aria-label="Rule name" spellcheck="false" autoComplete="off" value=""\/><\/label>/)
  // The preview alone at the row's right, folded: a box that opens it, and no
  // chart drawn, nor a column for one beside the steps. No Cancel (the crumbs
  // and Back are the way out) and no Save but the last step's. The editor sets
  // no status (since 2026-12-16), so a new rule saves active and says nothing of it.
  assert.match(html, /<\/label><div class="ae-hp alr-tones"><button type="button" class="hbtn ae-hp-btn" aria-expanded="false" aria-haspopup="dialog"[^>]*>[\s\S]*?<span class="ae-hp-label">Preview<\/span>/)
  // Nothing of the preview is drawn folded (in a server render it would be
  // its waiting state, `.ae-preview`), and nothing of the old rail is left.
  assert.doesNotMatch(html, /ae-hp-layer|class="ae-preview|<aside|ae-rail|ae-layout/, 'folded, and the stepper has the page to itself')
  assert.doesNotMatch(html, /ae-head-actions|ae-cancel|ae-save|>Cancel</, 'no Cancel or Save in the head')
  assert.equal((html.match(/>Save rule</g) ?? []).length, 1, 'one Save, at the end of the last step')
  assert.doesNotMatch(html, /ae-status|ae-head-sep|Save the rule as|role="radio"[^>]*aria-label="(Active|Paused)"/, 'no status control')
  assert.doesNotMatch(text(html), /saved paused/)
  assert.doesNotMatch(html, /ae-head-bar|>Active<|>Paused</)
  assert.doesNotMatch(html, /ae-finish|ae-ready|>Save as</, 'no count in the head: Save lists what is missing, and each step says its own')
  assert.doesNotMatch(html, /ae-tpl/, 'no template, no template banner')
  assert.match(html, /role="tab" aria-selected="false" aria-disabled="true" title="Mobile alerts aren&#x27;t available yet"/, 'Mobile is listed, disabled with its reason')
  assert.doesNotMatch(html, /ae-field-problem/, 'nothing is red before anyone tries to save')
})

test('editing a rule opens it as stored, under its own crumb', () => {
  const html = page({ path: '/alerts/502/edit', ruleId: '502' })
  assert.match(html, /<a href="\/alerts\/502">payment-service p90 latency<\/a>/)
  assert.match(html, /<span class="current">Edit<\/span>/)
  assert.match(text(html), /%ile Latency \(millis\)/, 'an alert reads latency in milliseconds, and says so')
  // Made from the p90 template and narrowed to one service, it opens on the
  // block that says how it differs, in place of the sentence.
  assert.match(html, /<section class="ae-tpl" aria-label="Changed from the template">[\s\S]*?Query/)
  assert.ok(inputValues(html).includes('payment-service p90 latency'))
  assert.match(html, /<input class="ae-head-name"[^>]*value="payment-service p90 latency"\/>/, 'the banner\'s name is the rule\'s')
  assert.ok(['150', '300'].every(v => inputValues(html).includes(v)))
  assert.match(html, />Save changes</)
  // A stored rule has nothing left to see: every step but the one showing is
  // done, and every one is complete, so the bar's lines are all filled.
  assert.deepEqual(steps(html).map(s => s.done), [false, true, true, true])
  assert.deepEqual(steps(html).map(s => s.complete), [true, true, true, true])
  // A done step shows a check for its number, and a screen reader is told it is done.
  assert.deepEqual(steps(html).map(s => s.tick), [false, true, true, true])
  assert.deepEqual(steps(html).map(s => s.said), ['Step 1 of 4: ', 'Step 2 of 4, done: ', 'Step 3 of 4, done: ', 'Step 4 of 4, done: '])
})

test('a clone of a paused monitor rule says it will be saved paused, and where it came from', () => {
  const html = page({ state: { cloneOf: 427 } })
  assert.match(html, /<span class="current">Clone<\/span>/)
  assert.ok(inputValues(html).includes('Copy of Synthetic down - Marketing Site'))
  // Production copies the paused status silently (R41). Ours copies it too, and
  // says so under the name; the editor has no control to change it (2026-12-16).
  assert.match(text(html), /This rule will be saved paused: it won't be evaluated or notify anyone until it's resumed from its page\./)
  assert.doesNotMatch(html, /ae-status|role="radio"[^>]*aria-label="(Active|Paused)"/, 'no status control')
  assert.match(text(html), /Created from the monitor “Marketing Site”/)
  // Editing the paused rule itself says the same; saving does not resume it.
  assert.match(text(page({ path: '/alerts/427/edit', ruleId: '427' })), /This rule will be saved paused/)
})

test('a rule that is gone, and one its SLO owns, say so instead of opening a form', () => {
  assert.match(text(page({ path: '/alerts/9999/edit', ruleId: '9999' })), /Alert not found/)
  const slo = text(page({ path: '/alerts/9011/edit', ruleId: '9011' }))
  assert.match(slo, /This rule belongs to its SLO/)
  assert.doesNotMatch(slo, /Save changes/)
})

test('a rule that arrives with its query shows its sentence from the start; only one from scratch waits', () => {
  const suggested = page({ state: { suggestion: { calculate: 'error_percentage', service: 'payment-service', name: 'payment-service error rate' } } })
  assert.match(suggested, /<section class="ae-head" aria-label="Rule summary">/)
  assert.match(text(suggested), /Alert when Error % of payment-service is anything at all/)
  assert.match(page({ path: '/alerts/503/edit', ruleId: '503' }), /<section class="ae-head" aria-label="Rule summary">/, 'a stored rule shows it')
  assert.match(page({ state: { cloneOf: 427 } }), /class="ae-sentence"/, 'a clone shows it')
})

test('a card\'s Create Alert opens on the card\'s query, thresholds, name and folder', () => {
  const html = page({ incoming: { view: 'alertEditor', ...alertPayloadForCard({ action: 'Create Alert', title: 'p90 Latency', serviceId: 'payment-service' }) } })
  assert.match(text(html), /p90 latency of payment-service is at or above 150 ms \(critical at or above 300 ms\)/)
  assert.ok(inputValues(html).includes('payment-service p90 latency'))
  assert.ok(inputValues(html).includes('Payments'), 'the folder payment-service\'s rules already use')
})

test('a template opens with its crumb back to Browse Templates; any other payload does not', () => {
  const crumb = /<a href="\/alerts\/templates">Browse Templates<\/a>/
  const fromTemplates = page({ incoming: { view: 'alertEditor', from: 'templates', datasource: 'prometheus', query: 'redis_connected_clients', name: 'Redis: Clients climbing' } })
  assert.match(fromTemplates, crumb)
  assert.ok(inputValues(fromTemplates).includes('Redis: Clients climbing'))
  assert.doesNotMatch(page({ incoming: { view: 'alertEditor', datasource: 'prometheus', query: 'redis_connected_clients' } }), crumb)
  assert.doesNotMatch(page(), crumb)
})

test('a template\'s rule says where it came from beside its sentence, and shows nothing more while it matches', () => {
  const t = RULE_TEMPLATES.find(x => x.id === 'services.error-rate-high')
  const html = page({ incoming: { view: 'alertEditor', ...templatePayload(t) } })
  // Where it came from, at the right of the sentence's line; the title for a screen reader.
  assert.match(html, /<div class="ae-head-line"><p class="ae-sentence"[\s\S]*?<\/p><p class="ae-head-from" id="ae-tpl-head" tabindex="-1">From template · APM · Services<span class="sr-only">: Error rate is high<\/span><\/p><\/div>/)
  assert.match(html, /<input class="ae-head-name"[^>]*value="Services: Error rate is high"\/>/, 'a template\'s rule arrives named')
  // While it matches, no block: only the live region that will announce moving off.
  assert.doesNotMatch(html, /<section class="ae-tpl"|ae-tpl-restore/, 'nothing to show or restore while it matches')
  assert.match(html, /<div class="sr-only" role="status"><\/div>/)
  const plain = page({ path: '/alerts/503/edit', ruleId: '503' })
  assert.doesNotMatch(plain, /ae-tpl|ae-head-from/, 'a rule from no template says nothing of one')
  // Moved off (here, a warning the template does not set): the block says so, and the head's line steps aside.
  const payload = templatePayload(t)
  const moved = page({ incoming: { view: 'alertEditor', ...payload, tiers: { ...payload.tiers, warning: { op: '>', threshold: 2 } } } })
  assert.match(moved, /<section class="ae-tpl" aria-label="Changed from the template">[\s\S]*?Warning threshold/)
  assert.doesNotMatch(moved, /ae-head-box|ae-sentence|ae-head-from/, 'the sentence box steps aside while the block speaks for the rule')
})

test('a Logs bar\'s Create Alert opens on Logs, counting its query', () => {
  const html = page({ incoming: { view: 'alertEditor', ...alertPayloadForQuery({ datasource: 'vlogs', query: 'log.level:="error"' }) } })
  assert.match(html, /role="tab" aria-selected="true" class="tab active">Logs</)
  assert.match(text(html), /log\.level:="error" \| stats count\(\)/)
  assert.doesNotMatch(text(html), /needs its query to end in a stats or math pipe/)
})
