// The editor's preview, folded into the head (docs/alerts/DESIGN.md D6 as
// revised 2026-12-16): the box that stands where Cancel and Save stood and
// says what the preview found. What it guards: the box saying something the
// open preview does not (both read one `previewRule` answer, and the open
// preview's words are checked against the box's sentence); the box reading an
// old answer against a new draft (`isStale` and `spokenAnswer`, and the hook
// reading `isStale` as it renders); the preview rerunning on what the
// evaluator does not read, the name first (`previewKey`, held to what
// `previewRule` reads); "firing now" said of a range that stops before the
// current minute, or left unsaid of one that reaches it; a severity told by hue alone, a severity hue reaching the series glyph or a
// series hue reaching the severity dot (CLAUDE.md rules 1 and 2, D17); the box
// losing its words (rule 4); and the chart being drawn while folded. Opening,
// the eye struck through while open, Esc, a press outside, focus leaving or
// falling back, and the held answer's dimming need a DOM and are checked in
// the running page.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { resolveWindow } from '@/data/timeWindow'
import { TIME_PRESETS } from '@/utils/timeRange'
import { previewRule } from '@/data/alerts'
import { createAlertsStore, alertsFor } from '@/utils/alerts/store'
import { draftFromRule, ruleFromDraft, setTier } from '@/utils/alerts/editorDraft'
import { browserColor } from '@/utils/chartPalette'
import HeadPreview from './HeadPreview.jsx'
import PreviewPanel from './PreviewPanel.jsx'
import TierRows from './TierRows.jsx'
import { previewSentence, previewVerdict, runsToNow, spokenAnswer } from './previewVerdict.js'
import { isStale, previewKey } from './useRulePreview.js'

const noop = () => {}
const win = resolveWindow({ kind: 'preset', value: '1h' })
const alerts = alertsFor(createAlertsStore({ storage: null }).getState(), win)

// notify-service slow sends: one warning tier at 60 ms that its p90 sits
// above for the whole hour, so it would be firing now and is offered 100 ms.
const noisy = alerts.byId(508)
const noisyResult = previewRule(noisy.rule, win)
// A rule whose range ends inside a critical stretch.
const severe = alerts.byId(501)
const severeResult = previewRule(severe.rule, win)

const box = (result, view = noisy, stale = false, w = win) => renderToStaticMarkup(
  <HeadPreview
    result={result} stale={stale} rule={view.rule} view={view} win={w} nowSec={w.nowSec}
    onFocus={noop} onUseThreshold={noop} destinationsText=""
  />,
)
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim()

// A server render's own two warnings (a chart's frame has no size to draw at,
// layout effects do not run); anything else still reaches the console.
const EXPECTED = /width\(\d+\) and height\(\d+\) of chart|useLayoutEffect does nothing on the server/
function quietly(fn) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try {
    return fn()
  } finally {
    Object.assign(console, { warn, error })
  }
}

test('the verdict is the open preview\'s answer in a few words, the tier in words', () => {
  const v = previewVerdict(noisyResult, noisy, win)
  assert.equal(v.kind, 'fired')
  assert.equal(v.text, 'Would have fired once · 1h')
  assert.equal(v.firingNow, true)
  assert.equal(v.severity, 'warning', 'the tier the open stretch is in')
  assert.equal(v.suggestion, '100 ms', 'the threshold the open preview offers, in the rule\'s unit')
  // The same answer as a sentence: the open preview's words, and its offer.
  assert.equal(
    previewSentence(noisyResult, noisy, win),
    'Would have fired once over last 1 hour, for 1h (100% of it). It would be firing now, at warning. This would fire most of the time. 100 ms is about where the query sits 95% of the range.',
  )
  const s = previewVerdict(severeResult, severe, win)
  assert.equal(s.firingNow, true)
  assert.equal(s.severity, 'critical')
  assert.match(previewSentence(severeResult, severe, win), / It would be firing now, at critical\./)
})

test('every other answer has its own words: working, broken, empty, no threshold, quiet', () => {
  assert.deepEqual(
    [null, { error: 'bad query' }, { ...noisyResult, series: [] }].map(r => previewVerdict(r, noisy).text),
    ['Working it out…', 'Can\'t run this query', 'No data yet'],
  )
  const unset = { ...noisy, tiers: { warning: null, critical: null } }
  assert.equal(previewVerdict(noisyResult, unset).text, 'No threshold yet', 'not "wouldn\'t have fired": there is nothing to fire on')
  const quiet = { ...noisyResult, incidents: 0, firingSec: 0, share: 0, lane: [], suggestion: null }
  assert.deepEqual(previewVerdict(quiet, noisy, win), { kind: 'quiet', text: 'Wouldn\'t have fired', firingNow: false, severity: null, suggestion: null })
  assert.equal(previewSentence(quiet, noisy, win), 'Wouldn\'t have fired over last 1 hour.')
  assert.equal(previewSentence({ error: 'bad query' }, noisy, win), 'The preview can\'t run this query: bad query')
  // A suggestion already taken is not offered again.
  assert.equal(previewVerdict({ ...noisyResult, suggestion: 60 }, noisy).suggestion, null)
})

test('folded, the box says it all and draws no chart', () => {
  const html = box(noisyResult)
  assert.match(html, /^<div class="ae-hp alr-tones"><button type="button" class="hbtn ae-hp-btn" aria-expanded="false" aria-haspopup="dialog" title="Would have fired once over last 1 hour/)
  assert.doesNotMatch(html, /aria-controls/, 'nothing to point at while folded')
  // The words the box shows (rule 4), and before them its name, "Preview",
  // for a screen reader only (since 2026-12-17): the line and the verdict say
  // it to the eye.
  const button = html.slice(0, html.indexOf('</button>'))
  assert.equal(text(button.replace(/<span class="sr-only">[^<]*<\/span>/, '')), 'Would have fired once · 1h firing now · warning Suggests 100 ms', 'the words the box shows')
  assert.match(button, /aria-haspopup="dialog"[^>]*><span class="ae-hp-glyph" aria-hidden="true">[\s\S]*?<\/span><span class="sr-only">Preview: <\/span><span class="ae-hp-verdict">/, 'named for a screen reader, before the verdict')
  assert.equal(text(button), 'Preview: Would have fired once · 1h firing now · warning Suggests 100 ms', 'what a screen reader is told')
  assert.doesNotMatch(html, /ae-hp-label/, 'no name shown')
  // The series glyph wears the chart's colour for the first series; the dot
  // the severity's tone, resolved from the state, beside the tier's word
  // (rules 1 and 2, D17).
  assert.match(html, new RegExp(`<span class="ae-hp-glyph" aria-hidden="true"><svg viewBox="0 0 120 14"[^>]*>[\\s\\S]*?stroke="${browserColor(0)}"`))
  assert.match(html, /<span class="ae-hp-now tone-warning"><span class="ae-hp-dot" aria-hidden="true"><\/span>firing now · warning<\/span>/)
  assert.match(box(severeResult, severe), /<span class="ae-hp-now tone-critical"><span class="ae-hp-dot" aria-hidden="true"><\/span>firing now · critical<\/span>/)
  // The offer's words sit in their own span, so they can give way to the bulb.
  assert.match(html, /<span class="ae-hp-tip"><svg[^>]*class="lucide lucide-lightbulb"[^>]*>[\s\S]*?<\/svg><span class="ae-hp-tip-text">Suggests 100 ms<\/span><\/span>/)
  // An eye at its end, for what a press does: folded, show (since 2026-12-17;
  // a chevron until then). Struck through while open, checked in the page.
  // Matched in the box itself, up to its own </svg> (no svg opens or closes
  // within it) and the box's end, so nothing can follow it there unseen and
  // an eye in some other button does not count (on review).
  assert.match(button, /<svg[^>]*class="lucide lucide-eye ae-hp-eye" aria-hidden="true">(?:(?!<\/?svg\b)[\s\S])*<\/svg>$/, 'an eye, last in the box')
  assert.doesNotMatch(html, /lucide-chevron|ae-hp-chev|lucide-eye-off/, 'no chevron, and folded, not struck through')
  // Said aloud from here, once per answer; the chart is not drawn folded.
  assert.match(html, /<span class="sr-only" aria-live="polite">Would have fired once over last 1 hour, for 1h \(100% of it\)\./)
  assert.doesNotMatch(html, /ae-hp-layer|alr-chart-panel|role="dialog"/)
})

test('the box speaks for one answer at a time, never an old one read against a new draft', () => {
  // Fresh, the answer on the page; stale, the last fresh one, kept as it was.
  const now = { result: noisyResult, stale: false, view: noisy, win }
  assert.deepEqual(spokenAnswer(now, null), { result: noisyResult, view: noisy, win })
  const held = { result: noisyResult, view: noisy, win }
  const later = { ...noisy, tiers: { ...noisy.tiers, warning: { ...noisy.tiers.warning, threshold: 100 } } }
  assert.equal(spokenAnswer({ result: noisyResult, stale: true, view: later, win }, held), held, 'the new threshold waits for its own answer')
  assert.equal(spokenAnswer({ result: noisyResult, stale: true, view: later, win }, null).result, null, 'nothing fresh yet: no answer')
  // So an answer worked out for another draft says nothing, and is not dimmed into saying it.
  const stale = box(noisyResult, noisy, true)
  assert.match(text(stale), /^Preview: Working it out…$/)
  assert.doesNotMatch(stale, /stale/)
  assert.match(stale, /<span class="sr-only" aria-live="polite"><\/span>/)
  // A broken query says so in the problem's colour.
  const broken = box({ error: 'bad query' })
  assert.match(broken, /class="hbtn ae-hp-btn error"/)
  assert.match(broken, /class="lucide lucide-triangle-alert/)
  assert.match(text(broken), /Preview: Can't run this query/)
  // Before the first answer the glyph is a plain chart icon, and nothing is live yet.
  const first = box(null)
  assert.match(first, /class="lucide lucide-chart-line/)
  assert.match(first, /<span class="sr-only" aria-live="polite"><\/span>/)
})

// Every string a little different, every number moved, every flag flipped,
// and one more entry in every list and object.
const changed = v => (typeof v === 'string' ? `${v} (changed)`
  : typeof v === 'number' ? v + 7
  : typeof v === 'boolean' ? !v
  : Array.isArray(v) ? [...v.map(changed), 'extra']
  : v && typeof v === 'object' ? { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, changed(x)])), extra: 'changed' }
  : 'changed')
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]))

test('the preview is keyed on what the evaluator reads and nothing else: the name, the summary and the rest do not rerun it', () => {
  const rule = ruleFromDraft(draftFromRule(noisy.rule))
  const key = previewKey(rule)
  const answer = JSON.stringify(previewRule(rule, win))
  const KEYED = ['id', 'datasource', 'kind', 'query', 'query2', 'interval', 'duration', 'labels', 'config']
  const left = Object.keys(rule).filter(k => !KEYED.includes(k))
  assert.ok(['name', 'annotations'].every(k => left.includes(k)), 'the name, and the annotations its alertname, summary and description sit in')
  // Change every field the key leaves out: the key holds, and so does the
  // evaluator's answer, so nothing it reads was left out. Of the labels and
  // the config, only what it reads is keyed.
  const variants = [
    ...left.map(k => [k, { ...rule, [k]: changed(rule[k]) }]),
    ['labels', { ...rule, labels: { ...changed(rule.labels ?? {}), ...pick(rule.labels, ['severity', 'slo_id', 'speed']) } }],
    ['config', { ...rule, config: { ...changed(rule.config ?? {}), ...pick(rule.config, ['model']) } }],
  ]
  for (const [field, other] of variants) {
    assert.equal(previewKey(other), key, `${field} is not keyed`)
    assert.equal(JSON.stringify(previewRule(other, win)), answer, `and the evaluator does not read it: ${field}`)
  }
  // What it reads reruns it.
  const draft = draftFromRule(noisy.rule)
  for (const [what, d] of [
    ['a threshold', setTier(draft, 'warning', { value: '70' })],
    ['a critical tier', setTier(draft, 'critical', { value: '500' })],
    ['the check interval', { ...draft, intervalSec: draft.intervalSec * 2 }],
    ['the hold', { ...draft, forSec: draft.forSec + 60 }],
  ]) assert.notEqual(previewKey(ruleFromDraft(d)), key, what)
  // Each thing it reads moves the key on its own, of the labels and the
  // config one by one. A lone tier moved from Warning to Critical changes
  // nothing the rule holds but its severity label, and changes the answer.
  for (const k of ['id', 'datasource', 'kind', 'query', 'query2', 'interval', 'duration']) {
    assert.notEqual(previewKey({ ...rule, [k]: changed(rule[k]) }), key, k)
  }
  for (const k of ['severity', 'slo_id', 'speed']) {
    assert.notEqual(previewKey({ ...rule, labels: { ...rule.labels, [k]: changed(rule.labels?.[k]) } }), key, `labels.${k}`)
  }
  assert.notEqual(previewKey({ ...rule, config: { ...rule.config, model: changed(rule.config?.model) } }), key, 'config.model')
  const moved = ruleFromDraft(setTier(setTier(draft, 'critical', { op: '>', value: '60' }), 'warning', { value: '' }))
  assert.deepEqual(Object.keys(moved).filter(k => JSON.stringify(moved[k]) !== JSON.stringify(rule[k])), ['labels'])
  assert.notEqual(previewKey(moved), key, 'the severity label')
  assert.notEqual(JSON.stringify(previewRule(moved, win)), answer, 'which the evaluator reads')
  assert.equal(previewKey(null), 'null')
})

test('an answer is stale for another draft, range or context, never for a rename, and the hook knows as it renders', () => {
  const draft = draftFromRule(noisy.rule)
  const ctx = {}
  const answer = { result: noisyResult, key: previewKey(ruleFromDraft(draft)), win, ctx }
  assert.equal(isStale(answer, previewKey(ruleFromDraft({ ...draft, name: 'renamed' })), win, ctx), false, 'renamed: the same answer')
  assert.equal(isStale(answer, previewKey(ruleFromDraft(setTier(draft, 'warning', { value: '100' }))), win, ctx), true, 'a new threshold')
  assert.equal(isStale(answer, answer.key, resolveWindow({ kind: 'preset', value: '6h' }), ctx), true, 'another range')
  assert.equal(isStale(answer, answer.key, win, { ...ctx }), true, 'another context')
  assert.equal(isStale(null, answer.key, win, ctx), true, 'no answer yet')
  // The hook keys on previewKey and reads isStale in the render itself, not
  // in an effect after it, which would let one render pass the old answer off
  // as the new draft's.
  const hook = readFileSync(join(process.cwd(), 'src/components/alerts/editor/useRulePreview.js'), 'utf8')
  assert.match(hook, /const key = useMemo\(\(\) => previewKey\(rule\), \[rule\]\)/)
  assert.match(hook, /const stale = isStale\(answer, key, win, ctx\)\n {2}return \{ result: answer\?\.result \?\? null, stale \}\n\}/)
  assert.doesNotMatch(hook, /setStale/)
})

test('"firing now" only on a range that reaches the current minute: every preset and a zoom into the newest buckets, not a range that stops before it', () => {
  // Every preset ends at the current minute, Today later still.
  for (const { value } of TIME_PRESETS) assert.ok(runsToNow(resolveWindow({ kind: 'preset', value })), value)
  // Ranges that stop before now inside a firing stretch, whose last stretch is
  // open only because the range stops in it: half an hour that ended twenty
  // minutes ago, and a day that ended a quarter of an hour ago, near enough
  // for its axis to count back from now (`trailing`, within its 30 min step)
  // but not now.
  const past = resolveWindow({ kind: 'absolute', from: (win.nowSec - 50 * 60) * 1000, to: (win.nowSec - 20 * 60) * 1000 })
  const day = resolveWindow({ kind: 'absolute', from: (win.nowSec - 15 * 60 - 86400) * 1000, to: (win.nowSec - 15 * 60) * 1000 })
  assert.equal(day.trailing, true)
  for (const [name, w] of [['half an hour ago', past], ['a day to a quarter of an hour ago', day]]) {
    assert.equal(runsToNow(w), false, name)
    const result = previewRule(noisy.rule, w)
    assert.ok(result.lane.some(iv => iv.state === 'firing' && iv.end == null), `${name}: its last stretch is open where the range stops`)
    const v = previewVerdict(result, noisy, w)
    assert.equal(v.kind, 'fired', name)
    assert.equal(v.firingNow, false, name)
    assert.equal(v.severity, null, name)
    assert.doesNotMatch(previewSentence(result, noisy, w), /firing now/, name)
    assert.doesNotMatch(box(result, noisy, false, w), /ae-hp-now|firing now/, name)
  }
  // The same open stretch on a range that runs to now is now: the hour; the
  // preview chart's zoom into its newest ten minutes, which ends where the
  // hour does at a 15 s step (so `trailing` is false of it from 15 s past the
  // minute); and the hour read as if its axis could not count back, since
  // the verdict does not ask.
  const zoom = resolveWindow({ kind: 'absolute', from: (win.end - 600) * 1000, to: win.end * 1000 })
  assert.equal(zoom.end, win.end)
  assert.ok(zoom.step < 60)
  for (const [name, w] of [['the hour', win], ['the zoom', zoom], ['the hour, not trailing', { ...win, trailing: false }]]) {
    assert.equal(runsToNow(w), true, name)
    const result = w === zoom ? previewRule(noisy.rule, zoom) : noisyResult
    const v = previewVerdict(result, noisy, w)
    assert.equal(v.firingNow, true, name)
    assert.equal(v.severity, 'warning', name)
    assert.match(previewSentence(result, noisy, w), /It would be firing now, at warning\./, name)
    assert.match(box(result, noisy, false, w), /firing now/, name)
  }
})

test('the open preview says what the box says, and offers what the box names', () => {
  const panel = (result, view) => quietly(() => renderToStaticMarkup(
    <PreviewPanel result={result} stale={false} rule={view.rule} view={view} win={win} nowSec={win.nowSec} onFocus={noop} onUseThreshold={noop} destinationsText="" />,
  ))
  const words = html => {
    const summary = text(html.match(/<p class="ae-preview-summary">([\s\S]*?)<\/p>/)[1])
    const offer = html.match(/<div class="ae-suggest">[\s\S]*?<span>([\s\S]*?)<\/span>/)
    return offer ? `${summary} ${text(offer[1])}` : summary
  }
  for (const [result, view] of [[noisyResult, noisy], [severeResult, severe], [{ ...noisyResult, suggestion: 60 }, noisy]]) {
    const html = panel(result, view)
    assert.equal(words(html), previewSentence(result, view, win))
    const offered = previewVerdict(result, view).suggestion
    assert.equal(/>Use [^<]+<\/button>/.test(html), offered != null, 'Use shows exactly when the box names a suggestion')
    if (offered) assert.match(html, new RegExp(`>Use ${offered}</button>`))
  }
})

// Focus in a threshold opens the preview (the user's call, 2026-12-18; typing
// a value did, earlier the same day): the values say when they are focused
// or typed into, and mark the block the layer stops above. Opening without
// taking focus, staying up while focus moves between the thresholds, Esc
// keeping it folded until focus leaves them, and the layer ending above them
// need a DOM and are checked in the running page.
test('focus in a threshold value, or a value typed, asks the preview to open; an emptied one does not', () => {
  const rows = { warning: { op: '>', value: '' }, critical: { op: '>', value: '' } }
  let asked = 0
  const tree = TierRows({ kind: 'static', rows, unit: '%', onTier: () => {}, problems: {}, onPeek: () => { asked++ } })
  assert.equal(tree.props['data-ae-preview-keep'], '', 'the block the layer stops above')
  const inputs = []
  const walk = (n) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (n.type === 'input') inputs.push(n)
    walk(n.props?.children)
  }
  walk(tree)
  assert.equal(inputs.length, 2)
  inputs[0].props.onFocus()
  inputs[1].props.onFocus()
  assert.equal(asked, 2, 'each value, focused while still empty')
  inputs[0].props.onChange({ target: { value: '2' } })
  inputs[1].props.onChange({ target: { value: ' ' } })
  inputs[1].props.onChange({ target: { value: '' } })
  assert.equal(asked, 3)
  assert.match(renderToStaticMarkup(<TierRows kind="static" rows={rows} unit="%" onTier={() => {}} problems={{}} />), /<div class="ae-tiers" id="ae-field-tiers" tabindex="-1" data-ae-preview-keep="">/)
})
