// Step 3, Receivers, in production's words and journey (docs/alerts/DESIGN.md
// D9 as revised 2026-12-17, the user's call; reference §6.5 and §7). What it
// guards: production's strings drifting; a new rule not starting on Custom
// with one Webhook card; a chosen group's receivers being editable or sent
// on; a stored rule's own receivers lost beside its groups; Custom not copying the groups' receivers; "Add more"
// offering a group already chosen. Typing, focus and the dropdowns themselves
// need a DOM and are checked in the running page.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server.browser'
import { alertsSeed } from '@/data/alerts'
import { blankDraft, newDestination, ruleFromDraft, setTier, validateDraft } from '@/utils/alerts/editorDraft'
import NotifySection from './NotifySection.jsx'
import DestinationCard from './DestinationCard.jsx'

const state = alertsSeed()
const groups = state.receiverGroups
const lookups = state.lookups ?? {}
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

function rendered(draft) {
  let next = null
  const html = renderToStaticMarkup(<NotifySection draft={draft} onDraft={d => { next = d }} receiverGroups={groups} lookups={lookups} problems={{}} />)
  return { html, text: text(html), next: () => next }
}

test('a new rule starts as production\'s does: Custom, one Webhook card, grouping On', () => {
  const { text: t, html } = rendered(blankDraft())
  for (const s of [
    'Receivers', 'Choose from pre-defined Receiver Groups or define custom receivers for this alert',
    'Custom', 'Receiver Type', 'Webhook', 'Webhook URL', 'Enter Webhook URL to receive alerts ( documentation )',
    'Headers', 'Add', 'Payload', 'Send notifications for resolved alerts', 'Test', 'Delete', 'Add Receiver',
    'Notification Grouping', 'Whether to attempt to group multiple alerts into a single notification. If disabled, each alert will trigger a separate notification.',
    'On', 'Off',
  ]) assert.ok(t.includes(s), s)
  assert.doesNotMatch(t, /Add more|Remove/)
  assert.match(html, /role="radio" aria-checked="true"[^>]*>On</)
})

test('chosen Receiver Groups: their receivers read-only, Add more, no Add Receiver', () => {
  // Choosing a group from Custom starts without the rule's own cards.
  const draft = { ...blankDraft(), receiverGroupIds: [11], destinations: [] }
  const { html, text: t } = rendered(draft)
  assert.ok(t.includes('Add more'))
  assert.doesNotMatch(t, /Add Receiver/)
  assert.doesNotMatch(t, /Remove/, 'one row has no Remove')
  // Payments on-call: Slack then PagerDuty, a line each under its row (the
  // user's call, 2026-12-18), its read-only cards behind a disclosure.
  const list = html.match(/<ul class="ae-rgroup-list" role="list" aria-label="([^"]+)">([\s\S]*?)<\/ul>/)
  assert.equal(list[1], `${groups.find(g => g.id === 11).name} receivers`, 'the list is named for its group')
  assert.equal((list[2].match(/<li>/g) ?? []).length, 2)
  assert.match(text(list[2]), /^\s*Slack \S+ PagerDuty Payments\s*$/, 'type and target only; resolved notifications are in the settings')
  assert.match(html, /<button type="button" class="ae-link" aria-expanded="false" aria-controls="ae-rgroup-11-cards">/)
  assert.match(html, /<div id="ae-rgroup-11-cards" class="ae-rgroup-cards" hidden="">\s*<\/div>/, 'no cards until shown')
  assert.match(html, /<a class="ae-link" href="\/alerts\?tab=receiver-groups" target="_blank" rel="noreferrer">Edit in Receiver groups/)
  const two = rendered({ ...draft, receiverGroupIds: [11, 12], destinations: [] })
  assert.equal((two.html.match(/aria-label="Remove (Payments on-call|Checkout on-call)"/g) ?? []).length, 2, 'each Remove names its group')
  assert.match(two.html, /aria-label="Receivers, row 2"/, 'each select carries the visible label')
  assert.equal((two.html.match(/<ul class="ae-rgroup-list"/g) ?? []).length, 2, 'each group lists its own')
})

test('a group\'s read-only card, shown, says production\'s fields with Test and Delete off, named for its group', () => {
  const g = groups.find(x => x.id === 11)
  const dest = { ...newDestination('pagerduty'), serviceName: 'Payments', routingKey: 'k' }
  const html = renderToStaticMarkup(<DestinationCard index={1} dest={dest} lookups={lookups} readOnly groupName={g.name} />)
  assert.match(html, new RegExp(`role="group" aria-label="${g.name} receiver 2"`))
  assert.equal((html.match(/<button[^>]*disabled=""[^>]*>(Test|Delete)</g) ?? []).length, 2)
  assert.match(html, new RegExp(`aria-label="Delete ${g.name} receiver 2, PagerDuty"`))
  const t = text(html)
  assert.ok(t.includes('Service Name') && t.includes('Integration Key'))
  assert.ok(t.includes('Enabling resolved alerts notifications will also auto-resolve the corresponding incidents on PagerDuty.'))
  assert.doesNotMatch(html, /ae-dest-title/, 'no title: its row names it')
})

test('a rule\'s own card is titled by its number, type and target, "Not set" until it has one', () => {
  const blank = rendered(blankDraft()).html
  assert.match(blank, /<p id="[^"]+-title" class="ae-dest-title">Receiver 1<span class="ae-dest-title-meta"> · Webhook · <span class="ae-dest-title-unset">Not set<\/span><\/span><\/p>/)
  const set = rendered({ ...blankDraft(), destinations: [{ ...newDestination('webhook'), url: 'https://hooks.slack.com/x' }] }).html
  assert.match(set, /<span class="ae-dest-title-target" title="https:\/\/hooks.slack.com\/x">hooks.slack.com<\/span>/)
  const titleId = set.match(/<p id="([^"]+)" class="ae-dest-title">/)[1]
  assert.match(set, new RegExp(`role="group" aria-labelledby="${titleId}"`), 'the card is named by its title')
})


test('a rule stored with groups and its own receivers keeps both, its own editable, and saves both', () => {
  // The editor allowed both until 2026-12-17; the next save must not drop its own (on review).
  const own = { ...newDestination('email'), to: 'a@b.io' }
  const draft = { ...setTier(blankDraft(), 'critical', { value: '3' }), name: 'x', receiverGroupIds: [11], destinations: [own] }
  const { html } = rendered(draft)
  assert.equal((html.match(/<ul class="ae-rgroup-list"/g) ?? []).length, 1, 'the group\'s, listed under its row')
  assert.match(html, /class="ae-dest is-fill" id="ae-field-destination-0"/, 'its own card is editable, anchored at its draft index')
  assert.match(html, /aria-label="Delete receiver 1, Email"/, 'numbered from 1, apart from the groups\'')
  assert.match(text(html), /Custom Sent as well as the Receiver Groups above/)
  assert.deepEqual(ruleFromDraft(draft).receiver.email_configs.map(c => c.to), ['a@b.io'])
  assert.deepEqual(validateDraft(draft), [])
})

test('Test is off while the card cannot send, saying what it needs, as production\'s', () => {
  const blank = rendered(blankDraft()).html
  assert.match(blank, /<button type="button" class="hbtn" disabled="" title="Test needs a complete receiver: Enter a webhook URL starting with http:\/\/ or https:\/\/\." aria-label="Test receiver 1, Webhook">Test<\/button>/)
  const ready = rendered({ ...blankDraft(), destinations: [{ ...newDestination('webhook'), url: 'https://hooks.example/a' }] }).html
  assert.match(ready, /<button type="button" class="hbtn" aria-label="Test receiver 1, Webhook">Test<\/button>/)
})

test('the templated-name warning is production\'s, while grouping is On', () => {
  const on = rendered({ ...blankDraft(), name: 'High errors on {{ $labels.service }}', groupingDisable: false })
  assert.ok(on.text.includes('Notification Grouping should be Off for variables in Alert Name to be replaced properly.'))
  const off = rendered({ ...blankDraft(), name: 'High errors on {{ $labels.service }}', groupingDisable: true })
  assert.doesNotMatch(off.text, /should be Off/)
})

test('a new rule\'s only receiver gap is its Webhook URL', () => {
  const d = { ...setTier(blankDraft(), 'critical', { value: '3' }), name: 'x' }
  assert.deepEqual(validateDraft(d), [{ field: 'destination-0', message: 'Enter a webhook URL starting with http:// or https://.' }])
  assert.deepEqual(validateDraft({ ...d, destinations: [] }), [{ field: 'notify', message: 'Choose a Receiver Group or add a receiver.' }])
})

test('a card says "Not set" until its target is chosen, whatever stand-in the summary has; the drawer\'s cards have no title', () => {
  for (const type of ['email', 'opsgenie', 'pagerduty', 'slack', 'webhook']) {
    const html = rendered({ ...blankDraft(), destinations: [newDestination(type)] }).html
    assert.match(html, /<span class="ae-dest-title-unset">Not set<\/span>/, type)
  }
  const email = rendered({ ...blankDraft(), destinations: [{ ...newDestination('email'), to: 'a@b.io, c@d.io' }] }).html
  assert.match(email, /class="ae-dest-title-target"[^>]*>2 recipients</)
  // The receiver group drawer renders the card editable but untitled.
  const drawer = renderToStaticMarkup(<DestinationCard index={0} dest={newDestination('webhook')} lookups={lookups} onChange={() => {}} onRemove={() => {}} />)
  assert.doesNotMatch(drawer, /ae-dest-title|role="group"/)
})

test('step 3\'s cards take the card\'s width; the drawer\'s keep their fixed widths', () => {
  const own = rendered({ ...blankDraft(), destinations: [newDestination('slack')] }).html
  assert.match(own, /class="ae-dest is-fill"/)
  assert.doesNotMatch(own.slice(own.indexOf('class="ae-dest is-fill"')), /class="ex-select" style="width:/, 'no select in the card fixed to a width')
  const drawer = renderToStaticMarkup(<DestinationCard index={0} dest={newDestination('slack')} lookups={lookups} onChange={() => {}} onRemove={() => {}} />)
  assert.doesNotMatch(drawer, /is-fill/)
  assert.match(drawer, /class="ex-select" style="width:256px"/, 'the type select keeps its width in the drawer')
})

test('"New receiver group" sits beside the first row only, labelled, when the editor can save one (2026-12-22)', () => {
  const draft = blankDraft()
  const without = rendered(draft).html
  assert.doesNotMatch(without, /data-ae-new-group/, 'no button where nothing can save a group')
  const html = renderToStaticMarkup(<NotifySection draft={draft} onDraft={() => {}} receiverGroups={groups} lookups={lookups} problems={{}} onNewGroup={g => g} />)
  assert.match(html, /<button type="button" class="hbtn" data-ae-new-group="" title="Make a receiver group here, without leaving this rule" aria-haspopup="dialog">.*?New receiver group<\/button>/)
  const two = { ...draft, receiverGroupIds: groups.slice(0, 2).map(g => g.id), destinations: [] }
  const rows = renderToStaticMarkup(<NotifySection draft={two} onDraft={() => {}} receiverGroups={groups} lookups={lookups} problems={{}} onNewGroup={g => g} />)
  assert.equal((rows.match(/data-ae-new-group/g) ?? []).length, 1, 'once, on the first row')
  assert.ok(rows.indexOf('data-ae-new-group') < rows.indexOf('data-ae-row="1"'), 'on row one')
  assert.doesNotMatch(rows, /role="dialog"/, 'the drawer is closed until asked for')
})

test('two of them stand in one drawer: every field\'s name, in its id and its problem, carries the scope', () => {
  const draft = { receiverGroupIds: [11], destinations: [newDestination('webhook')] }
  const problems = { 'fast-notify': 'Choose who hears of a fast burn.', 'fast-destination-0': 'Enter a webhook URL.' }
  const html = scope => renderToStaticMarkup(<NotifySection draft={draft} onDraft={() => {}} receiverGroups={groups} lookups={lookups} problems={problems} scope={scope} grouping={false} />)
  const fast = html('fast-')
  const idsOf = h => [...h.matchAll(/ id="(ae-[^"]+)"/g)].map(m => m[1])
  assert.deepEqual(idsOf(fast), ['ae-field-fast-notify', 'ae-rgroup-fast-11-cards', 'ae-field-fast-destination-0'])
  assert.match(fast, /aria-controls="ae-rgroup-fast-11-cards"/)
  assert.ok(text(fast).includes('Choose who hears of a fast burn.') && text(fast).includes('Enter a webhook URL.'))
  const slow = html('slow-')
  assert.doesNotMatch(text(slow), /fast burn|Enter a webhook URL\./, 'the other pair\'s problems are the other pair\'s')
  assert.deepEqual(idsOf(slow).filter(id => idsOf(fast).includes(id)), [])
  // A burn-rate rule has no grouping to choose, and a drawer opens no drawer.
  assert.doesNotMatch(text(fast), /Notification Grouping|New receiver group/)
})
