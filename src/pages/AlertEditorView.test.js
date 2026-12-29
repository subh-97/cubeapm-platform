// The rule editor's page (docs/alerts/DESIGN.md D6, D13, D18), rendered from
// each way in: a blank rule, an edit, a clone, a card's payload, a template, a
// Logs bar's payload, and the two ways in that cannot edit — a rule that is
// gone, and one its SLO owns. What a click does is checked in the browser;
// this pins what each way in opens on: the head banner, the stepper's open
// step and done steps, and, from a template, how the rule stands against it.
// The preview folded into the head has its own tests (headPreview.test.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { MemoryRouter } from 'react-router-dom'
import { alertPayloadForCard, alertPayloadForQuery } from '@/utils/alerts/editorPayloads'
import { RULE_TEMPLATES, templatePayload } from '@/utils/alerts/ruleTemplates'
import { blockerBefore, heldNote, liveStopNote, nextStopNote, stopFor } from '@/components/alerts/editor/stepOrder'
import EditorStepper from '@/components/alerts/editor/EditorStepper'
import { createElement } from 'react'
import { sloUrl } from '@/utils/slo/sloUrl'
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
// locked (it cannot open until a step before it is finished), where it stands
// under its title and that line's kind, the hover title on its face, what a
// screen reader is told before the title ("Step N of 4: ", the first line and
// its sr-only rest) and after the standing, and what the mark holds.
const steps = html => [...html.matchAll(/<li class="ae-step([^"]*)">([\s\S]*?)<\/li>/g)]
  .map(([, cls, item]) => {
    const stands = item.match(/<span class="ae-step-status is-([a-z]+)"><span class="sr-only">, <\/span>([^<]+)<\/span>/)
    const first = item.match(/<span class="ae-step-num">([^<]+)<span class="sr-only">([^<]+)<\/span><\/span>/)
    return {
      title: item.match(/class="ae-step-title">([^<]+)</)[1].replace(/&amp;/g, '&'),
      open: /aria-current="step"/.test(item),
      done: /is-done/.test(cls),
      complete: /is-complete/.test(cls),
      current: /is-current/.test(cls),
      locked: /is-locked/.test(cls) && /aria-disabled="true"/.test(item),
      status: stands?.[2] ?? null,
      kind: stands?.[1] ?? null,
      hover: item.match(/<span class="ae-step-face" title="([^"]*)">/)?.[1].replace(/&amp;/g, '&') ?? null,
      said: first ? first[1] + first[2] : null,
      after: item.match(/<span class="ae-step-status[^"]*"><span class="sr-only">, <\/span>[^<]*<\/span><span class="sr-only">([^<]+)<\/span>/)?.[1].replace(/&amp;/g, '&') ?? null,
      tick: /<span class="ae-step-mark" aria-hidden="true"><svg[^>]*class="lucide lucide-check/.test(item),
      empty: /<span class="ae-step-mark" aria-hidden="true"><\/span>/.test(item),
    }
  })
// What shows under the bar: each step's panel, by its number.
const panel = (html, n) => html.slice(html.indexOf(`id="ae-step-${n}-panel"`), n < 4 ? html.indexOf(`id="ae-step-${n + 1}-panel"`) : undefined)

test('a new rule opens on the first of four steps, in production\'s order, and says what it still needs', () => {
  const html = page()
  assert.deepEqual(steps(html).map(s => s.title), ['Query & evaluation', 'Details', 'Receivers', 'Mutes & access'])
  assert.deepEqual(steps(html).map(s => s.open), [true, false, false, false], 'one step showing at a time')
  assert.ok(steps(html).every(s => !s.done && !s.complete), 'a new rule has done nothing yet')
  // Across (since 2026-12-16): one panel, the bar of the four steps first and
  // every step's panel after it, all but the one showing hidden.
  // Each step its mark, then its words on three lines (the user's reference,
  // 2026-12-17): "Step N", the title, and where it stands.
  assert.match(html, /<div class="ae-steps"><ol class="ae-stepper" aria-label="Steps to make the rule"><li class="ae-step is-current"><button type="button" id="ae-step-1" class="ae-step-toggle" aria-controls="ae-step-1-panel" aria-current="step"><span class="ae-step-face" title="Query &amp; evaluation: In Progress"><span class="ae-step-mark" aria-hidden="true"><\/span><span class="ae-step-text"><span class="ae-step-num">Step 1<span class="sr-only"> of 4: <\/span><\/span><span class="ae-step-title">Query &amp; evaluation<\/span><span class="ae-step-status is-progress"><span class="sr-only">, <\/span>In Progress<\/span><\/span><\/span><\/button><\/li>/)
  assert.ok(html.indexOf('</ol>', html.indexOf('class="ae-stepper"')) < html.indexOf('id="ae-step-1-panel"'), 'the bar comes before the steps it shows')
  assert.equal((html.match(/<section id="ae-step-\d-panel" class="ae-step-body" aria-labelledby="ae-step-\d-name" hidden="">/g) ?? []).length, 3, 'the other three are hidden')
  assert.match(panel(html, 1), /^id="ae-step-1-panel" class="ae-step-body" aria-labelledby="ae-step-1-name"><h2 class="ae-step-name" id="ae-step-1-name">Query &amp; evaluation<\/h2>/, 'the step showing is named by its heading')
  // The timings stand in step 1 under the thresholds since 2026-12-22 (the
  // user's call; D8), and step 2 holds the rule's name, tags and description.
  const stepOne = panel(html, 1)
  const timings = ['intervalSec', 'forSec', 'repeatSec'].map(f => stepOne.indexOf(`id="ae-field-${f}"`))
  assert.ok(timings.every(at => at > stepOne.indexOf('id="ae-field-tiers"')), 'Check every, Fire after, Re-notify every, under the thresholds')
  assert.deepEqual([...timings].sort((x, y) => x - y), timings, 'in that order')
  assert.doesNotMatch(panel(html, 2), /ae-field-(intervalSec|forSec|repeatSec)/)
  assert.match(panel(html, 2), /id="ae-field-name"/)
  // The bar names the steps, and under a title says where it stands (no
  // summary of what it holds, since review): the first in progress, the rest
  // pending, nothing yet said to be left, before anyone leaves a step or
  // tries to save.
  assert.deepEqual(steps(html).map(s => s.status), ['In Progress', 'Pending', 'Pending', 'Pending'])
  assert.deepEqual(steps(html).map(s => s.kind), ['progress', 'pending', 'pending', 'pending'])
  const bar = html.slice(html.indexOf('<ol class="ae-stepper"'), html.indexOf('</ol>', html.indexOf('<ol class="ae-stepper"')))
  assert.equal(text(bar).trim(), 'Step 1 of 4: Query & evaluation , In Progress Step 2 of 4: Details , Pending , finish Query & evaluation first Step 3 of 4: Receivers , Pending , finish Query & evaluation first Step 4 of 4: Mutes & access , Pending , finish Query & evaluation first', 'each step its number, its title and where it stands, and to a screen reader why it cannot open yet')
  // The steps open in order (since 2026-12-17): nothing is in step 1 yet, so
  // the three after it are locked, each naming the step to finish first. They
  // stay buttons a keyboard reaches, marked unavailable rather than disabled:
  // pressed, they stop at the step that holds them back, as Continue does.
  assert.deepEqual(steps(html).map(s => s.locked), [false, true, true, true])
  assert.deepEqual(steps(html).map(s => s.after), [null, ', finish Query & evaluation first', ', finish Query & evaluation first', ', finish Query & evaluation first'])
  assert.match(bar, /<li class="ae-step is-locked"><button type="button" id="ae-step-2" class="ae-step-toggle" aria-controls="ae-step-2-panel" aria-disabled="true">/)
  assert.doesNotMatch(bar, /<button[^>]* disabled=""/, 'none is disabled outright')
  // Each step's face holds its name and standing whole in its title, the
  // showing step's too, for when the bar cuts them short or shows only the
  // marks: inside the button, whose name its words already are, so that it is
  // a tooltip only. A locked step's says why it is locked.
  assert.deepEqual(steps(html).map(s => s.hover), ['Query & evaluation: In Progress', 'Details: Pending; finish Query & evaluation first', 'Receivers: Pending; finish Query & evaluation first', 'Mutes & access: Pending; finish Query & evaluation first'])
  assert.doesNotMatch(html, /<button[^>]*class="ae-step-toggle"[^>]*title=/, 'no title on a step\'s button: it would be read again as its description')
  assert.doesNotMatch(html, /<li class="ae-step[^"]*" title=/, 'nor on its column: it would be read as the list item\'s name')
  assert.deepEqual(steps(html).map(s => s.said), ['Step 1 of 4: ', 'Step 2 of 4: ', 'Step 3 of 4: ', 'Step 4 of 4: '])
  assert.ok(steps(html).every(s => !s.tick && s.empty), 'no mark holds a check or a numeral: the first line numbers the step')
  // Step 1 runs query, then the type (Static / Anomaly), then the thresholds it
  // decides (D6 as revised 2026-12-16; production puts the type first).
  const one = panel(html, 1)
  assert.ok(one.indexOf('class="ex-card ae-query-card"') < one.indexOf('id="ae-field-kind"'), 'the query comes first')
  assert.ok(one.indexOf('id="ae-field-kind"') < one.indexOf('id="ae-field-tiers"'), 'the type sits just above the thresholds')
  assert.match(one, /<div class="ae-row"><div class="seg-toggle" role="radiogroup" aria-label="Alert type" id="ae-field-kind">[\s\S]*?<\/div><\/div><div class="ae-tiers" id="ae-field-tiers"/, 'the thresholds straight after the type')
  // Both are headed "Condition", and the timings "Evaluation", each as step
  // 3's Receivers: a label, then its help (the user's call, 2026-12-22).
  assert.match(one, /<section class="ae-subsection" aria-labelledby="ae-sub-condition"><div class="ae-field"><h3 class="ae-label" id="ae-sub-condition">Condition<\/h3><p class="ae-hint">Alerts will fire when query results satisfy this condition, at Warning, at Critical, or both<\/p><\/div><div class="ae-row"><div class="seg-toggle"/)
  assert.match(one, /<\/section><section class="ae-subsection" aria-labelledby="ae-sub-evaluation"><div class="ae-field"><h3 class="ae-label" id="ae-sub-evaluation">Evaluation<\/h3><p class="ae-hint">How often the query is checked, [^<]+<\/p><\/div><div class="ae-row ae-settings">/, 'the timings straight after the thresholds')
  // The step showing ends with its way on; the first has no Back. Nothing is
  // in step 1 yet, so Continue looks off (since 2026-12-17), its hover title
  // saying what is left; marked unavailable, not disabled, so a keyboard
  // still reaches it and a press stops there and says so. Each later step's
  // way on counts every step up to it, Save on the last all of them.
  assert.match(panel(html, 1), /<button type="button" class="hbtn primary ae-step-next" aria-disabled="true" title="Query &amp; evaluation: 1 to finish\. Set a Warning or a Critical threshold, or both\.">Continue<svg/)
  assert.doesNotMatch(html, /ae-tier-clear/, 'no tier holds a value yet, so none has a cross')
  assert.doesNotMatch(panel(html, 1), /ae-step-back/)
  assert.match(panel(html, 2), /class="hbtn primary ae-step-next" aria-disabled="true" title="Query &amp; evaluation: 1 to finish; Details: 1 to finish\. Set a Warning or a Critical threshold, or both\.">Continue<svg/)
  assert.match(panel(html, 4), /<button type="button" class="hbtn primary ae-step-next" aria-disabled="true" title="Query &amp; evaluation: 1 to finish; Details: 1 to finish; Receivers: 1 to finish\. Set a Warning or a Critical threshold, or both\.">Save rule<\/button>/, 'the last step ends with Save, held as Continue is')
  assert.doesNotMatch(html, /<button[^>]*class="hbtn primary ae-step-next"[^>]* disabled=""/, 'never disabled outright')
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
  assert.match(html, /<\/label><div class="ae-hp alr-tones"><button type="button" class="hbtn ae-hp-btn" aria-expanded="false" aria-haspopup="dialog"[^>]*>[\s\S]*?<span class="sr-only">Preview: <\/span><span class="ae-hp-verdict">/)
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
  // Step 2's name is a field alone (since 2026-12-17): no Insert label menu
  // beside it, and no note under it that the environment joins titles.
  const two = panel(html, 2)
  assert.match(two, /<div class="ae-field" id="ae-field-name"><label class="ae-label" for="[^"]+">Name<\/label><input id="[^"]+" class="ae-input wide" placeholder="payment-service error rate" value=""\/><\/div>/)
  assert.doesNotMatch(html, /Insert label|Insert a label|ae-name-row|environment is added|add it to the name/)
  // Its details end on the description (since 2026-12-17): no summary line or
  // runbook field. A rule's own are kept as they are (the seed round trip in
  // editorDraft.test.js holds every stored one through an edit).
  assert.match(two, /<div class="ae-field"><label class="ae-label" for="[^"]+-description">Description<\/label><textarea [^>]*><\/textarea><\/div><\/div><div class="ae-step-foot">/, 'the description is the last of the step')
  assert.doesNotMatch(two, />Summary<|>Runbook<|-summary"|-runbook"|type="url"/)
  // The group is the first tag, always there, its key fixed and no remove
  // (2026-12-17): no field of its own, nor a word on a group being created.
  assert.match(two, /<div class="ae-field" id="ae-field-tags"><span class="ae-label">Tags <button type="button" class="infotip-btn" aria-label="About tags"[\s\S]*?<\/button><\/span><div class="ae-tag-row" id="ae-field-group"><span class="ae-input ae-tag-fixed" title="[^"]+">group<\/span><span aria-hidden="true">=<\/span><input class="ae-input" list="([^"]+)" placeholder="Default Group" aria-label="Group" value="Default Group"\/><datalist id="\1">(?:<option value="[^"]+"><\/option>)+<\/datalist><\/div><button type="button" class="ae-link">/)
  assert.doesNotMatch(two, />Group<\/label>|About Group|is created when the rule is saved/)
})

test('a step opens once every step before it holds nothing missing', () => {
  const missing = { 1: 0, 2: 1, 3: 2, 4: 0 }
  const missingIn = n => missing[n]
  assert.deepEqual([1, 2, 3, 4].map(n => blockerBefore(n, missingIn)), [0, 0, 2, 2], 'the first step before it with something missing')
  assert.deepEqual([1, 2, 3, 4].map(n => blockerBefore(n, () => 0)), [0, 0, 0, 0], 'nothing missing anywhere, every step opens')
  assert.equal(blockerBefore(4, n => (n === 1 ? 1 : 3)), 1, 'the earliest, not the nearest')
  // Asked for a step: going back is always open, going on is held by the
  // earliest step before it with something missing. The bar's lock and a
  // press's stop both read this, for a new rule, an edit and a clone alike.
  assert.deepEqual([1, 2, 3, 4].map(n => stopFor(n, 3, missingIn)), [0, 0, 0, 2], 'from step 3: back to 1 or 2 is open, on to 4 stops at 2')
  assert.deepEqual([1, 2, 3, 4].map(n => stopFor(n, 1, n2 => (n2 === 1 ? 1 : 0))), [0, 1, 1, 1], 'from step 1 with something missing in it, every step on stops there')
  assert.equal(stopFor(4, 4, missingIn), 0, 'the step showing is never held')
  // Back past a step with something missing (the name emptied from the head
  // on step 4) still opens: the D6 case the two above cannot tell apart, as
  // nothing is missing before steps 1 and 2 (on review, 2026-12-17).
  assert.equal(stopFor(3, 4, missingIn), 0, 'back from 4 to 3 is open though step 2 holds something missing')
  // A locked step that also has something left in it (left behind, then a
  // step before it emptied) keeps both in its hover title, as a screen reader
  // hears both (on review, 2026-12-17).
  const bar = renderToStaticMarkup(createElement(EditorStepper, {
    current: 1,
    onOpen: noop,
    steps: [
      { n: 1, title: 'Query & evaluation', issues: 1 },
      { n: 2, title: 'Details', done: true, lockedBy: 'Query & evaluation' },
      { n: 3, title: 'Receivers', issues: 1, lockedBy: 'Query & evaluation' },
    ],
  }))
  assert.deepEqual([...bar.matchAll(/class="ae-step-face" title="([^"]*)"/g)].map(m => m[1].replace(/&amp;/g, '&')), [
    'Query & evaluation: 1 to finish',
    'Details: Completed; finish Query & evaluation first',
    'Receivers: 1 to finish; finish Query & evaluation first',
  ])
  assert.match(text(bar), /Step 3 of 3: Receivers , 1 to finish , finish Query & evaluation first/)
  // What is left, once it shows, takes the standing's line, the showing
  // step's too, in critical ink (alert-editor.css); a done step stays
  // Completed, locked or not.
  assert.deepEqual(steps(bar).map(s => [s.status, s.kind]), [['1 to finish', 'left'], ['Completed', 'done'], ['1 to finish', 'left']])
})

test('what a stop tells a screen reader stands until the draft next changes', () => {
  const draft = { name: '' }
  const first = nextStopNote(null, draft, 'Details: 1 to finish. Name the rule.')
  assert.equal(liveStopNote(first, draft), first, 'said of this draft, it stands')
  assert.equal(liveStopNote(first, { ...draft, name: 'x' }), null, 'any edit retires it')
  assert.equal(liveStopNote(first, { ...draft }), null, 'even one that changes nothing it named: it never comes back by itself')
  assert.equal(liveStopNote(null, draft), null)
  const again = nextStopNote(first, draft, first.text)
  assert.notEqual(again.n, first.n, 'pressing on again is a new node, so it is heard again')
  assert.equal(liveStopNote(again, draft), again)
})

test('a stored rule with something missing opens held at it, as a new one does', () => {
  // #437's query is production's demo rule, which Explore's PromQL parser
  // cannot read (PLAN Known gaps): its steps 2 to 4 open locked behind step
  // 1, keeping their checks, edited or cloned.
  for (const html of [page({ path: '/alerts/437/edit', ruleId: '437' }), page({ state: { cloneOf: 437 } })]) {
    const bar = steps(html)
    assert.deepEqual(bar.map(s => s.locked), [false, true, true, true])
    assert.deepEqual(bar.map(s => s.tick), [false, true, true, true], 'done before, done still')
    assert.deepEqual(bar.slice(1).map(s => s.hover), ['Details', 'Receivers', 'Mutes & access'].map(t => `${t}: Completed; finish Query & evaluation first`))
    assert.ok(bar.slice(1).every(s => s.after === ', finish Query & evaluation first'))
    // Its Continue looks off, as a new rule's does, saying why: the parser's
    // reason, without the whole query its words quote; those stay under the
    // query, in the Code tab it opens on.
    assert.match(panel(html, 1), /class="hbtn primary ae-step-next" aria-disabled="true" title="Query &amp; evaluation: 1 to finish\. The query cannot be parsed: unexpected token &quot;\[&quot;; want &quot;\)&quot;\.">Continue<svg/)
    assert.match(text(panel(html, 1)), /cannot parse "sum\(increase/)
  }
})

test('a tier\'s cross follows its value, named for its own row, before what is wrong with it', () => {
  // Since 2026-12-17 a cross empties a tier (a "Clear" link until then). Each
  // row is read on its own, from its id to the next row's (the critical one's
  // to the step's foot), so the two crosses cannot swap names unseen.
  const rows = html => {
    const w = html.indexOf('id="ae-field-tier-warning"')
    const c = html.indexOf('id="ae-field-tier-critical"')
    return { Warning: html.slice(w, c), Critical: html.slice(c, html.indexOf('<div class="ae-step-foot">', c)) }
  }
  const cross = (tier, unit) => `<span class="ae-tier-unit">${unit}</span></span><button type="button" class="hbtn icon-only ae-tier-clear" aria-label="Clear the ${tier} threshold" title="Clear the ${tier} threshold"><svg[^>]*class="lucide lucide-x"[^>]*aria-hidden="true">[\\s\\S]*?</svg></button>`
  const stored = rows(page({ path: '/alerts/502/edit', ruleId: '502' }))
  for (const tier of ['Warning', 'Critical']) {
    assert.match(stored[tier], new RegExp(`${cross(tier, 'ms')}</div>`), tier)
    assert.equal(stored[tier].match(/ae-tier-clear/g).length, 1, `one cross in the ${tier} row`)
  }
  // A value that is not a number says so at once: after the cross, which
  // stays beside the value it empties. An empty tier has no cross.
  const bad = rows(page({ state: { suggestion: { calculate: 'error_percentage', service: 'payment-service', name: 'x', tiers: { warning: { op: '>', threshold: 'abc' } } } } }))
  assert.match(bad.Warning, new RegExp(`<input [^>]*aria-label="Warning threshold in %"[^>]*/>${cross('Warning', '%')}<span id="ae-tier-warning-problem" class="ae-field-problem">Warning must be a number\\.</span></div>`))
  assert.doesNotMatch(bad.Critical, /ae-tier-clear/)
})

test('the page bar has no rule under it on the editor alone', () => {
  // index.css rules off the page bar where a .svc-main follows it; the
  // editor takes it off its form (the user's call, 2026-12-17), by a selector
  // that needs the page to follow the bar at once. Its not-found and SLO
  // pages keep it. The sheet is read without its comments, so a rule
  // commented out is not counted (on review).
  const css = readFileSync(join(process.cwd(), 'src/components/alerts/editor/alert-editor.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /^\.card-crumbs:has\(\+ \.svc-main\.ae-page\) \{ border-bottom: none; \}$/m)
  const barEnd = html => {
    const tag = /<(\/?)div\b[^>]*>/g
    let depth = 0
    for (let m = tag.exec(html); m; m = tag.exec(html)) {
      depth += m[1] ? -1 : 1
      if (!depth) return tag.lastIndex
    }
    return -1
  }
  for (const html of [page(), page({ path: '/alerts/502/edit', ruleId: '502' }), page({ state: { cloneOf: 502 } })]) {
    assert.ok(html.startsWith('<div class="card-crumbs">'), 'the page bar first')
    assert.ok(html.slice(barEnd(html)).startsWith('<div class="svc-main ae-page">'), 'the form right after it')
  }
  for (const [id, why] of [['999', 'a rule that is gone'], ['9011', 'an SLO\'s rule']]) {
    const held = page({ path: `/alerts/${id}/edit`, ruleId: id })
    assert.ok(held.slice(barEnd(held)).startsWith('<div class="svc-main alerts-reserved">'), `${why} keeps the rule`)
  }
})

test('the bar gives up its words on the panel\'s width, and a hover adds to a mark\'s ring', () => {
  // The words need the panel 640px wide; the window's width says nothing of
  // it, the nav's expanded rail taking 116px of it, and the page keeps its
  // scrollbar's gutter so the panel's width never turns on whether it scrolls
  // (on review, 2026-12-17). A state sets --ae-ring, never box-shadow, and the
  // hover's halo goes round it, so a mark keeps its ring under a pointer, in
  // forced colours too (on review). Read by block, rule and property, so a
  // reformat passes and a rule moved or undone does not (on review).
  const css = readFileSync(join(process.cwd(), 'src/components/alerts/editor/alert-editor.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const block = at => { const open = css.indexOf('{', at); let d = 0; for (let i = open; i < css.length; i++) { if (css[i] === '{') d++; else if (css[i] === '}' && !--d) return css.slice(open + 1, i) } return '' }
  const rulesIn = src => [...src.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(m => [m[1].trim().replace(/\s+/g, ' '), m[2]])
  const value = (body, prop) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1].trim()
  const ends = (sel, cls) => sel.split(',').some(x => new RegExp(`\\.${cls}$`).test(x.trim()))
  const rules = rulesIn(css)
  const own = rules.filter(([sel]) => sel === '.ae-steps')
  assert.ok(own.some(([, b]) => /inline-size/.test(value(b, 'container-type') ?? value(b, 'container') ?? '') && /\bae-steps\b/.test(value(b, 'container-name') ?? value(b, 'container') ?? '')), 'the panel is the container')
  for (const [sel, b] of rules) if (ends(sel, 'ae-steps')) { const v = value(b, 'container-type') ?? value(b, 'container'); if (v != null) assert.match(v, /inline-size/, `${sel} undoes the container`) }
  assert.ok(rules.some(([sel, b]) => sel === '.ae-page' && value(b, 'scrollbar-gutter') === 'stable'), 'the page keeps its scrollbar\'s gutter')
  const q = css.search(/@container ae-steps \((?:max-width:\s*639(?:\.\d+)?px|width\s*<\s*640px)\)\s*\{/)
  assert.ok(q >= 0, 'the marks alone under 640px of the panel')
  assert.ok(rulesIn(block(q)).some(([sel, b]) => sel === '.ae-step-text' && value(b, 'position') === 'absolute'), 'the words hidden there')
  for (const m of css.matchAll(/@media[^{]*\{/g)) assert.ok(!rulesIn(block(m.index)).some(([sel]) => /\.ae-step-text$/.test(sel)), 'not on the window\'s width')
  for (const [sel, b] of rules) {
    if (!ends(sel, 'ae-step-mark')) continue
    const sh = value(b, 'box-shadow'); if (sh == null) continue
    if (sel === '.ae-step-mark') assert.equal(sh, 'var(--ae-ring)', 'the mark draws its state\'s ring')
    else assert.ok(/:hover/.test(sel) && /^var\(--ae-ring\)\s*,\s*0 0 0 3px var\(--ae-halo\)$/.test(sh), `${sel} sets box-shadow; a state sets --ae-ring, so the hover keeps it`)
  }
  assert.ok(rules.some(([sel, b]) => /:hover/.test(sel) && ends(sel, 'ae-step-mark') && value(b, 'box-shadow')), 'a hover draws the halo')
  const forced = [...css.matchAll(/@media \(forced-colors: active\)\s*\{/g)].map(m => rulesIn(block(m.index))).flat()
  assert.ok(forced.some(([sel, b]) => sel === '.ae-step-mark' && /CanvasText/.test(value(b, '--ae-ring') ?? '') && value(b, '--ae-halo') === 'Highlight'), 'forced colours: CanvasText ring, Highlight halo')
})

test('a way on that cannot go on says what holds it', () => {
  // The hover title of a held Continue (or Save, on the last step): each step
  // up to it with something missing, as the bar counts it, then the first
  // thing missing (since 2026-12-17). Nothing missing, nothing held.
  const missing = { 1: 0, 2: 1, 3: 2, 4: 0 }
  const missingIn = n => missing[n]
  const titles = [null, 'Query & evaluation', 'Details', 'Receivers', 'Mutes & access']
  const firstIn = k => `the first of step ${k}`
  assert.equal(heldNote(1, missingIn, titles, firstIn), '', 'step 1 holds nothing missing: its Continue goes on')
  assert.equal(heldNote(2, missingIn, titles, firstIn), 'Details: 1 to finish. the first of step 2')
  assert.equal(heldNote(4, missingIn, titles, firstIn), 'Details: 1 to finish; Receivers: 2 to finish. the first of step 2', 'Save counts every step, and names the first thing missing')
  assert.equal(heldNote(4, () => 0, titles, firstIn), '', 'a rule with nothing missing saves')
})

test('a link to a field lands on the control that takes its value', () => {
  // The thresholds as a whole: the tier that is set, or Warning when both or
  // neither are (a Critical-only monitor rule's Tune lands on Critical).
  const marks = html => [...html.matchAll(/aria-label="(Warning|Critical) threshold[^"]*"[^>]*data-ae-focus="([^"]*)"/g)].map(m => `${m[1]}: ${m[2]}`)
  const fresh = page()
  assert.deepEqual(marks(fresh), ['Warning: tiers tier-warning', 'Critical: tier-critical'])
  assert.deepEqual(marks(page({ path: '/alerts/426/edit', ruleId: '426' })), ['Warning: tier-warning', 'Critical: tiers tier-critical'])
  assert.deepEqual(marks(page({ path: '/alerts/502/edit', ruleId: '502' })), ['Warning: tiers tier-warning', 'Critical: tier-critical'], 'both set: Warning, the first')
  // The query: its editor, not the datasource and mode tabs above it.
  assert.match(fresh, /<div class="ex-card-editor" role="tabpanel" data-ae-focus="query" aria-label="Metrics query editor">/)
  // What a stop says to a screen reader stands in the page, empty until one.
  assert.match(fresh, /<\/section><\/div><div class="sr-only" role="status"><\/div><\/div>/)
})

test('editing a rule opens it as stored, under its own crumb', () => {
  const html = page({ path: '/alerts/502/edit', ruleId: '502' })
  assert.match(html, /<a href="\/alerts\/502">payment-service p90 latency<\/a>/)
  assert.match(html, /<span class="current">Edit<\/span>/)
  assert.match(panel(html, 2), /aria-label="About tags"[\s\S]*?<\/button><\/span><div class="ae-tag-row" id="ae-field-group">[\s\S]*?aria-label="Group" value="Payments"\/><datalist id="[^"]+">[\s\S]*?<\/datalist><\/div><div class="ae-tag-row" id="ae-field-tag-0">/, 'its group, as the first tag, before its own')
  assert.match(text(html), /%ile Latency \(millis\)/, 'an alert reads latency in milliseconds, and says so')
  // Made from the p90 template and narrowed to one service, it opens on the
  // block that says how it differs, in place of the sentence.
  assert.match(html, /<section class="ae-tpl" aria-label="Changed from the template">[\s\S]*?Query/)
  assert.ok(inputValues(html).includes('payment-service p90 latency'))
  assert.match(html, /<input class="ae-head-name"[^>]*value="payment-service p90 latency"\/>/, 'the banner\'s name is the rule\'s')
  assert.ok(['150', '300'].every(v => inputValues(html).includes(v)))
  assert.doesNotMatch(html, />Clear</, 'a cross empties a tier now (the tier\'s cross test)')
  assert.match(html, />Save changes</)
  assert.doesNotMatch(html, /class="hbtn primary ae-step-next" aria-disabled/, 'nothing missing: no way on is held')
  // A stored rule has nothing left to see: every step but the one showing is
  // done, and every one is complete, so the bar's lines are all filled.
  assert.deepEqual(steps(html).map(s => s.done), [false, true, true, true])
  assert.deepEqual(steps(html).map(s => s.complete), [true, true, true, true])
  // A done step's mark is a check, and it says Completed, to a screen reader
  // too; the one showing is in progress.
  assert.deepEqual(steps(html).map(s => s.tick), [false, true, true, true])
  assert.deepEqual(steps(html).map(s => s.status), ['In Progress', 'Completed', 'Completed', 'Completed'])
  assert.deepEqual(steps(html).map(s => s.said), ['Step 1 of 4: ', 'Step 2 of 4: ', 'Step 3 of 4: ', 'Step 4 of 4: '])
  // Nothing is missing in a stored rule, so every step opens from the bar.
  assert.ok(steps(html).every(s => !s.locked && !s.after), 'no step is locked')
  assert.doesNotMatch(html, /is-locked|class="ae-step-toggle"[^>]*aria-disabled/)
})

test('a clone of a paused monitor rule says it will be saved paused, and where it came from', () => {
  const html = page({ state: { cloneOf: 427 } })
  assert.match(html, /<span class="current">Clone<\/span>/)
  assert.ok(inputValues(html).includes('Copy of Synthetic down - Marketing Site'))
  // Production copies the paused status silently (R41). Ours copies it too, and
  // says so under the name; the editor has no control to change it (2026-12-16).
  assert.match(text(html), /This rule will be saved paused: it won't be evaluated or notify anyone until it's resumed from its page\./)
  assert.doesNotMatch(html, /ae-status|role="radio"[^>]*aria-label="(Active|Paused)"/, 'no status control')
  assert.match(html.replace(/<[^>]+>/g, ''), /Created from the monitor “Marketing Site”\. Changes apply to this rule only, not to the monitor\./)
  assert.match(html, /“<a class="alr-link" href="\/synthetic\/14">Marketing Site<\/a>”/, 'its name opens it')
  // Editing the paused rule itself says the same; saving does not resume it.
  assert.match(text(page({ path: '/alerts/427/edit', ruleId: '427' })), /This rule will be saved paused/)
})

test('a rule that is gone, and one its SLO owns, say so instead of opening a form', () => {
  assert.match(text(page({ path: '/alerts/9999/edit', ruleId: '9999' })), /Alert not found/)
  const slo = text(page({ path: '/alerts/9011/edit', ruleId: '9011' }))
  assert.match(slo, /This rule belongs to its SLO/)
  assert.doesNotMatch(slo, /Save changes/)
  assert.match(slo, /Edit SLO +Back to the rule/, 'where it can be edited comes first')
  const target = sloUrl({ tab: 'error', service: 'payment-service', endpoint: 'POST /v1/payments' }).replaceAll('&', '&amp;')
  assert.ok(page({ path: '/alerts/9011/edit', ruleId: '9011' }).includes(`<a class="hbtn primary" href="${target}">Edit SLO</a>`))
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
  // Its query, thresholds and name arrive with it, so the first three steps
  // open; nobody has been chosen to tell, so the last waits on Notifications.
  assert.deepEqual(steps(html).map(s => s.locked), [false, false, false, true])
  assert.equal(steps(html)[3].hover, 'Mutes & access: Pending; finish Receivers first')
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
  assert.match(html, /<div class="sr-only" role="status"><\/div><div class="ae-steps">/, 'the template block\'s own, before the steps (the stop\'s stands after them)')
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
