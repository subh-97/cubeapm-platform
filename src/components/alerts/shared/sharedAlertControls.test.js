// The shared alert controls as they render: the state chip, the suppression
// chip, the Snooze and Actions menus' triggers, the delete and custom-snooze
// dialogs, and the toast's Undo.
//
// The risks: a firing alert chip saying "firing" instead of its severity, or
// taking a colour from anywhere but statusForAlertState (CLAUDE.md rule 1, Q2);
// pending, paused and no-data rules becoming indistinguishable; a menu trigger
// that is only an icon (rule 4, production's R11); and the delete dialog falling
// back to production's bare "Yes".

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import AlertStateChip from './AlertStateChip.jsx'
import SuppressionChip from './SuppressionChip.jsx'
import SnoozeMenu from './SnoozeMenu.jsx'
import RuleActionsMenu from './RuleActionsMenu.jsx'
import DeleteRuleDialog from './DeleteRuleDialog.jsx'
import CustomSnoozeDialog from './CustomSnoozeDialog.jsx'
import LeaveDialog from './LeaveDialog.jsx'
import UndoMessage from './UndoMessage.jsx'
import { alertStateWord } from './alertShared.js'

// The menus position their panel in a layout effect, which a server render
// skips and React warns about. That one warning is expected; anything else
// still reaches the console (the CardChart and LegendLineChart tests' filter).
const EXPECTED = /useLayoutEffect does nothing on the server/
function html(el) {
  const { warn, error } = console
  const quiet = log => (...args) => { if (!EXPECTED.test(String(args[0]))) log(...args) }
  console.warn = quiet(warn)
  console.error = quiet(error)
  try {
    return renderToStaticMarkup(el)
  } finally {
    console.warn = warn
    console.error = error
  }
}
const noop = () => {}

test('a firing alert chip says Firing in red, whatever its severity; the title carries the severity', () => {
  // The user's calls (2 Dec 2026), replacing Q2: the word and the colour are the state's.
  const crit = html(<AlertStateChip state="firing" severity="critical" />)
  assert.match(crit, />Firing</)
  assert.match(crit, /class="alr-chip loud critical"/)
  assert.match(crit, /title="State: Firing \(critical\)"/)
  assert.doesNotMatch(crit, />Critical</)
  // No severity label is a warning.
  const warn = html(<AlertStateChip state="firing" severity={null} />)
  assert.match(warn, />Firing</)
  assert.match(warn, /class="alr-chip loud critical"/, 'a warning is as red as a critical')
  assert.match(warn, /title="State: Firing \(warning\)"/)
  // Pending stays the informational blue; only firing is red.
  assert.match(html(<AlertStateChip state="pending" />), /class="alr-chip loud info"/)
})

test('each non-firing state has its own word, and the quiet ones recede', () => {
  const cases = [
    ['pending', 'Pending', 'loud info'],
    ['ok', 'Normal', 'quiet healthy'],
    ['error', 'Rule error', 'loud neutral'],
    ['nodata', 'No data', 'quiet neutral'],
    ['paused', 'Paused', 'quiet neutral'],
  ]
  for (const [state, word, cls] of cases) {
    const out = html(<AlertStateChip state={state} />)
    assert.match(out, new RegExp(`>${word}</span>`), `${state} reads ${word}`)
    assert.match(out, new RegExp(`class="alr-chip ${cls}"`), `${state} is ${cls}`)
    // And in a control's accessible name, where the chip itself is not read.
    assert.equal(alertStateWord(state), word)
  }
  for (const severity of ['critical', 'warning', null]) assert.equal(alertStateWord('firing', severity), 'Firing')
  assert.equal(alertStateWord('resolving'), null)
})

test('the neutral states carry a glyph each, so paused, no data and a rule error tell apart without colour', () => {
  const svgCount = state => (html(<AlertStateChip state={state} />).match(/<svg/g) || []).length
  assert.equal(svgCount('error'), 1)
  assert.equal(svgCount('paused'), 1)
  assert.equal(svgCount('nodata'), 1)
  assert.equal(svgCount('ok'), 0)
})

test('a rule error carries its message in the hover text', () => {
  const out = html(<AlertStateChip state="error" detail="unknown metric kafka_consumergroup_lag" />)
  assert.match(out, /title="State: Rule error: unknown metric kafka_consumergroup_lag"/)
})

test('an unknown state draws nothing rather than guessing', () => {
  assert.equal(html(<AlertStateChip state="weird" />), '')
})

test('a snooze chip reads as an overlay with its time left', () => {
  const now = 1_800_000_000
  const out = html(<SuppressionChip suppression={{ kind: 'snooze', startsAt: now - 60, endsAt: now + 1800 }} nowSec={now} />)
  assert.match(out, /class="alr-chip suppressed"/)
  assert.match(out, /Snoozed · 30m left/)
  assert.equal(html(<SuppressionChip suppression={null} nowSec={now} />), '')
})

test('the Snooze and Actions triggers carry their words and announce a menu', () => {
  const snooze = html(<SnoozeMenu onSnooze={noop} nowSec={1_800_000_000} />)
  assert.match(snooze, /aria-haspopup="menu"/)
  assert.match(snooze, /aria-expanded="false"/)
  assert.match(snooze, /<\/svg>Snooze<svg/)
  const actions = html(<RuleActionsMenu rule={{ id: 'r', name: 'payment-service error rate', status: 'ACTIVE' }} onAction={noop} />)
  assert.match(actions, /<\/svg>Actions<svg/)
  assert.match(actions, /title="Actions for payment-service error rate"/)
})

test('each trigger names its rule for a screen reader, so a list of them is not all "Snooze"', () => {
  const snooze = html(<SnoozeMenu onSnooze={noop} nowSec={1_800_000_000} ruleName="payment-service error rate" />)
  assert.match(snooze, /aria-label="Snooze payment-service error rate"/)
  const actions = html(<RuleActionsMenu rule={{ id: 'r', name: 'payment-service error rate', status: 'ACTIVE' }} onAction={noop} />)
  assert.match(actions, /aria-label="Actions for payment-service error rate"/)
  // A templated name reads as its display name, not as Go template syntax.
  const templated = html(<RuleActionsMenu rule={{ id: 't', name: 'CPU high on {{ index .Labels "host.name" }}', status: 'ACTIVE' }} onAction={noop} />)
  assert.match(templated, /aria-label="Actions for CPU high on ‹host\.name›"/)
  assert.doesNotMatch(templated, /\{\{/)
})

test('hideLabel keeps the Snooze word off the trigger but in the DOM for a screen reader', () => {
  const out = html(<SnoozeMenu onSnooze={noop} nowSec={1_800_000_000} ruleName="payment-service error rate" hideLabel className="icon-only" />)
  assert.match(out, /class="hbtn small alr-menu-btn icon-only"/)
  assert.match(out, /<span class="sr-only">Snooze<\/span>/)
  assert.doesNotMatch(out, /<\/svg>Snooze<svg/)
  assert.match(out, /aria-label="Snooze payment-service error rate"/)
})

test('a disabled Snooze says why in its title', () => {
  const out = html(<SnoozeMenu onSnooze={noop} disabled disabledReason="A paused rule sends nothing to snooze" />)
  assert.match(out, /disabled=""/)
  assert.match(out, /title="A paused rule sends nothing to snooze"/)
})

test('deleting says what it does and names the act on its button', () => {
  const out = html(<DeleteRuleDialog ruleName="payment-service error rate" onConfirm={noop} onCancel={noop} />)
  assert.match(out, /role="dialog"/)
  assert.match(out, /aria-modal="true"/)
  assert.match(out, />Delete rule</)
  assert.match(out, /<strong>payment-service error rate<\/strong> stops evaluating and notifying\. Its notification history is kept\./)
  assert.match(out, />Cancel</)
  assert.doesNotMatch(out, />Yes</)
})

test('leaving with unsaved changes is asked about in the words of what is being edited', () => {
  const out = html(<LeaveDialog title="Discard changes to this rule?" onStay={noop} onLeave={noop} />)
  assert.match(out, /role="dialog"/)
  assert.match(out, />Discard changes to this rule\?</)
  assert.match(out, /<p class="alr-dialog-text">Nothing you changed here has been saved\. Leaving now loses it\.<\/p>/)
  assert.match(out, /Keep editing<\/button><button type="button" class="hbtn alr-btn-danger">Discard changes<\/button>/)
  assert.match(html(<LeaveDialog title="x" body="Three edits." onStay={noop} onLeave={noop} />), /<p class="alr-dialog-text">Three edits\.<\/p>/)
  // Something else to lose is asked about in its own words, the safe answer first.
  const remove = html(<LeaveDialog title="Remove the SLO?" body={<>It goes back to <strong>0.5%</strong>.</>} stay="Keep it" go="Remove" onStay={noop} onLeave={noop} />)
  assert.match(remove, /<p class="alr-dialog-text">It goes back to <strong>0\.5%<\/strong>\.<\/p>/)
  assert.match(remove, /class="hbtn">Keep it<\/button><button type="button" class="hbtn alr-btn-danger">Remove<\/button>/)
})

test('a dialog that asks one thing is as narrow as the Dashboards one', () => {
  // index.css sets the trace modals' 820px on .tw-modal and is loaded last, so
  // one class here would lose to it.
  const css = readFileSync('src/components/alerts/shared/alerts-shared.css', 'utf8')
  assert.match(css, /^\.tw-modal\.alr-dialog \{ width: min\(440px, 100%\); \}/m)
})

test('the custom snooze starts now for two hours, with a reason field', () => {
  const out = html(<CustomSnoozeDialog nowSec={1_800_000_000} onConfirm={noop} onCancel={noop} />)
  assert.match(out, /Snooze notifications/)
  assert.match(out, /<legend class="alr-field-label">Starts<\/legend>/)
  assert.match(out, /value="2"/)
  assert.match(out, /Reason \(optional\)/)
  assert.match(out, /Until [A-Z][a-z]{2} \d\d \d\d:\d\d/)
  assert.doesNotMatch(out, /class="hbtn primary" disabled/)
})

test('the toast Undo is a real button beside its message', () => {
  const out = html(<UndoMessage text="Paused payment-service error rate." onUndo={noop} />)
  assert.match(out, /<span>Paused payment-service error rate\.<\/span><button type="button" class="alr-undo-btn" aria-keyshortcuts="Meta\+Z Control\+Z" title="Undo \((⌘Z|Ctrl\+Z)\)">Undo<\/button>/)
  assert.match(out, /<kbd class="alr-undo-kbd" aria-hidden="true">(⌘Z|Ctrl\+Z)<\/kbd>/, 'the shortcut is on the toast, for the keyboard')
})
