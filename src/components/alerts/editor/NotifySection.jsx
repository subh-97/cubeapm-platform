import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, ExternalLink, Plus, X } from 'lucide-react'
import ExSelect from '@/components/explore/ExSelect'
import { radioGroupKeyDown } from '@/components/alerts/shared/alertShared'
import { newDestination, destinationsOf, destSummary, nameIsTemplated, contactPointText } from '@/utils/alerts/editorDraft'
import { contactPointsHref } from '@/components/alerts/rule/links'
import DestinationCard from './DestinationCard.jsx'
import ContactPointDrawer from '@/components/alerts/config/ContactPointDrawer.jsx'
import '@/components/alerts/config/alerts-config.css'

const CUSTOM = 'custom'

/**
 * Step 3, Receivers (docs/alerts/DESIGN.md D9, as revised 2026-12-17: the
 * user's call, production's terms and journey, reference §6.5).
 *
 * "Choose from pre-defined Receiver Groups or define custom receivers for
 * this alert": rows of one select each, "Custom" or a Receiver Group. With
 * groups chosen, their receivers show below read-only, "Add more" adds a row
 * and each row has "Remove" while there is more than one; with Custom, the
 * rule's own receiver cards, "Add Receiver" adding a Webhook card. Picking
 * Custom copies the chosen groups' receivers into editable cards, as
 * production does. A new rule starts on Custom with one empty Webhook card,
 * as production's does. Then "Notification Grouping", On or Off.
 *
 * Where we part from production: "Add more" adds the first group not chosen
 * yet, where production adds the first group whatever is chosen, so a group
 * could be chosen twice (R32), and it goes when every group is chosen. A rule
 * stored with both groups and receivers of its own (the editor allowed both
 * until 2026-12-17) keeps its own, editable under the groups', rather than
 * losing them on its next save; choosing a group from Custom starts without.
 * A press that takes away the focused control (Remove, Delete, the last Add
 * more) hands focus on, to the row or card that took its place.
 *
 * Which receiver is whose (the user's call, 2026-12-18; production draws every
 * chosen group's receivers as read-only cards in one run, naming no group):
 * each group's receivers are listed under its own row, a line each (type and
 * where it sends), its read-only cards behind "Show receiver settings" and
 * "Edit in Receiver groups" beside it; each option in the select says where
 * its group sends; the rule's own cards are titled and numbered from 1;
 * picking Custom says how many it copied.
 *
 * A group is made without leaving the rule (the user's call, 2026-12-22;
 * production sends you to Contact points, losing the draft): "New receiver
 * group" beside the first row opens the Receiver groups tab's own drawer, and
 * the group it saves is chosen for this rule, added as a row, or, from
 * Custom, put in place of Custom only while its cards are untouched, so typed
 * receivers are never dropped (it is then in the select, and said so).
 *
 * The SLO drawer asks for receivers twice, for the fast burn and the slow one.
 * `scope` ('fast-', 'slow-') goes before each field's name, in its id and in
 * `problems` alike, so the two keep apart; `grouping={false}` leaves out
 * Notification Grouping, which a burn-rate rule does not have; and without
 * `onNewGroup` no group is made from here, since that opens a drawer.
 */
export default function NotifySection({ draft, onDraft, receiverGroups, lookups, problems, onNewGroup, scope = '', grouping = true }) {
  const rootRef = useRef(null)
  // The receiver just added, whose card takes focus as it appears.
  const added = useRef(null)
  // Where focus goes once a press has taken the focused control away.
  const handTo = useRef(null)
  useEffect(() => {
    added.current = null
    const sel = handTo.current
    handTo.current = null
    if (sel) (rootRef.current?.querySelector(sel) ?? rootRef.current?.querySelector(`#ae-field-${scope}notify button`))?.focus()
  })
  const set = patch => onDraft({ ...draft, ...patch })
  const byId = useMemo(() => new Map(receiverGroups.map(g => [g.id, g])), [receiverGroups])
  // Each group's option says where it sends, so groups are told apart (and
  // found by a channel or an address) while choosing.
  const options = useMemo(() => [
    { value: CUSTOM, label: 'Custom', description: 'Receivers for this alert only' },
    ...receiverGroups.map(g => ({ value: g.id, label: g.name, description: contactPointText(g, lookups) || 'No receivers' })),
  ], [receiverGroups, lookups])
  // The groups whose read-only cards are shown, by id, so a removed or
  // swapped row never inherits another group's.
  const [shown, setShown] = useState(() => new Set())
  const toggleShown = gid => setShown(prev => {
    const next = new Set(prev)
    if (next.has(gid)) next.delete(gid)
    else next.add(gid)
    return next
  })
  // What picking Custom copied, for a screen reader, said only while the
  // cards are still the ones it copied (on review: not stale once edited).
  const [said, setSaid] = useState('')
  const saidFor = useRef(null)
  // A group's settings start folded each time it is chosen (on review).
  const forget = gid => setShown(prev => { if (!prev.has(gid)) return prev; const next = new Set(prev); next.delete(gid); return next })
  const ids = draft.receiverGroupIds
  const custom = ids.length === 0
  const rows = custom ? [CUSTOM] : ids
  const rowSel = i => `[data-ae-row="${i}"] button`
  const cardSel = i => `#ae-field-${scope}destination-${i} button`

  const pick = (i, value) => {
    if (value === CUSTOM) {
      if (custom) return
      // The chosen groups' receivers, copied into the rule's own cards, after
      // any it already had.
      const copied = ids.flatMap(id => destinationsOf(byId.get(id)?.receiver))
      const destinations = [...draft.destinations, ...copied]
      const none = []
      saidFor.current = { destinations, ids: none }
      setSaid(`Copied ${copied.length} receiver${copied.length === 1 ? '' : 's'} from ${ids.length} Receiver Group${ids.length === 1 ? '' : 's'} into Custom`)
      ids.forEach(forget)
      set({ receiverGroupIds: none, destinations })
      return
    }
    setSaid('')
    if (!custom && ids[i] !== value) forget(ids[i])
    const next = custom ? [value] : ids.map((x, j) => (j === i ? value : x))
    set({ receiverGroupIds: [...new Set(next)], destinations: custom ? [] : draft.destinations })
  }
  const nextGroup = receiverGroups.find(g => !ids.includes(g.id))
  const [creating, setCreating] = useState(false)
  const untouched = draft.destinations.every(d => JSON.stringify(d) === JSON.stringify(newDestination(d.type)))
  const created = (group) => {
    const saved = onNewGroup(group)
    setCreating(false)
    if (!saved) return
    // The status line is read while the cards and the rows are these very
    // ones (above), so a later Remove or Add more clears it (on review).
    let destinations = draft.destinations
    let chosen = ids
    if (!custom) {
      chosen = [...ids, saved.id]
      handTo.current = rowSel(ids.length)
      set({ receiverGroupIds: chosen })
      setSaid(`Created ${saved.name} and added it to this rule's receivers`)
    } else if (untouched) {
      destinations = []
      chosen = [saved.id]
      handTo.current = rowSel(0)
      set({ receiverGroupIds: chosen, destinations })
      setSaid(`Created ${saved.name} and chose it for this rule`)
    } else {
      handTo.current = '[data-ae-new-group]'
      setSaid(`Created ${saved.name}. Your custom receivers are kept; choose ${saved.name} under Receivers to use it instead`)
    }
    saidFor.current = { destinations, ids: chosen }
  }
  const removeCard = (i) => {
    const left = draft.destinations.filter((_, j) => j !== i)
    handTo.current = left.length ? cardSel(Math.min(i, left.length - 1)) : (custom ? '[data-ae-add-receiver]' : rowSel(0))
    set({ destinations: left })
  }

  return (
    <div className="ae-notify" ref={rootRef}>
      <div className="ae-field" id={`ae-field-${scope}notify`} tabIndex={-1}>
        <span className="ae-label" aria-hidden="true">Receivers</span>
        <span className="ae-hint">Choose from pre-defined Receiver Groups or define custom receivers for this alert</span>
        {rows.map((value, i) => {
          const name = value === CUSTOM ? 'Custom' : byId.get(value)?.name ?? 'group'
          const group = custom ? null : byId.get(value)
          const cards = group ? destinationsOf(group.receiver) : []
          const open = !!group && shown.has(group.id)
          const cardsId = group ? `ae-rgroup-${scope}${group.id}-cards` : undefined
          const row = (
            <div className="ae-row">
              <ExSelect
                value={value}
                searchable
                options={options.filter(o => o.value === value || o.value === CUSTOM || !ids.includes(o.value))}
                onChange={v => pick(i, v)}
                ariaLabel={rows.length > 1 ? `Receivers, row ${i + 1}` : 'Receivers'}
                width={320}
              />
              {!custom && rows.length > 1 && (
                <button
                  type="button"
                  className="hbtn"
                  aria-label={`Remove ${name}`}
                  onClick={() => { handTo.current = rowSel(Math.max(0, i - 1)); forget(value); set({ receiverGroupIds: ids.filter((_, j) => j !== i) }) }}
                >
                  <X aria-hidden="true" />Remove
                </button>
              )}
              {!custom && i === 0 && nextGroup && (
                <button
                  type="button"
                  className="hbtn primary"
                  onClick={() => {
                    // The last group chosen takes Add more away: focus goes to its row.
                    if (receiverGroups.filter(g => !ids.includes(g.id)).length === 1) handTo.current = rowSel(ids.length)
                    set({ receiverGroupIds: [...ids, nextGroup.id] })
                  }}
                >
                  <Plus aria-hidden="true" />Add more
                </button>
              )}
              {i === 0 && onNewGroup && (
                <button
                  type="button"
                  className="hbtn"
                  data-ae-new-group=""
                  title="Make a receiver group here, without leaving this rule"
                  aria-haspopup="dialog"
                  onClick={() => setCreating(true)}
                >
                  <Plus aria-hidden="true" />New receiver group
                </button>
              )}
            </div>
          )
          if (!group) return <div key={i} data-ae-row={i}>{row}</div>
          return (
            <div key={i} className="ae-rgroup" data-ae-row={i}>
              {row}
              {cards.length ? (
                <ul className="ae-rgroup-list" role="list" aria-label={`${group.name} receivers`}>
                  {cards.map((d, k) => {
                    const sum = destSummary(d, lookups)
                    return (
                      <li key={k}>
                        <span className="ae-rgroup-type">{sum.label}</span>
                        {sum.target && <span className="ae-rgroup-target" title={sum.full || undefined}>{sum.target}</span>}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="ae-rgroup-list ae-rgroup-empty">No receivers in this group</p>
              )}
              <p className="ae-rgroup-links">
                {cards.length > 0 && (
                  <>
                    <button type="button" className="ae-link" aria-expanded={open} aria-controls={cardsId} onClick={() => toggleShown(group.id)}>
                      <ChevronRight className={open ? 'is-open' : undefined} aria-hidden="true" />
                      {open ? 'Hide receiver settings' : 'Show receiver settings'}
                      <span className="sr-only">{` for ${group.name}`}</span>
                    </button>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <a className="ae-link" href={contactPointsHref()} target="_blank" rel="noreferrer">
                  Edit in Receiver groups<span className="sr-only">{` (${group.name}, opens in a new tab)`}</span>
                  <ExternalLink aria-hidden="true" />
                </a>
              </p>
              {cards.length > 0 && (
                <div id={cardsId} className="ae-rgroup-cards" hidden={!open}>
                  {open && cards.map((d, k) => <DestinationCard key={k} index={k} dest={d} lookups={lookups} readOnly fill groupName={group.name} />)}
                </div>
              )}
            </div>
          )
        })}
        {problems[`${scope}notify`] && <span className="ae-field-problem">{problems[`${scope}notify`]}</span>}
        <span className="sr-only" role="status">{saidFor.current && draft.destinations === saidFor.current.destinations && draft.receiverGroupIds === saidFor.current.ids ? said : ''}</span>
      </div>

      {/* A rule stored with groups and its own receivers keeps both (above):
          its own are headed, so they read apart from the groups'. */}
      {!custom && draft.destinations.length > 0 && (
        <div className="ae-field">
          <span className="ae-label">Custom</span>
          <span className="ae-hint">Sent as well as the Receiver Groups above</span>
        </div>
      )}
      {draft.destinations.map((d, i) => (
        <DestinationCard
          key={i}
          index={i}
          titled
          fill
          anchor={`${scope}destination-${i}`}
          dest={d}
          lookups={lookups}
          problem={problems[`${scope}destination-${i}`]}
          onChange={next => set({ destinations: draft.destinations.map((x, j) => (j === i ? next : x)) })}
          onRemove={() => removeCard(i)}
          autoFocus={added.current === i}
        />
      ))}
      {custom && (
        <div>
          <button type="button" className="hbtn" data-ae-add-receiver onClick={() => { added.current = draft.destinations.length; set({ destinations: [...draft.destinations, newDestination('webhook')] }) }}>
            <Plus aria-hidden="true" />Add Receiver
          </button>
        </div>
      )}

      {grouping && <fieldset className="ae-field" id={`ae-field-${scope}grouping`}>
        <legend className="ae-label">Notification Grouping</legend>
        <span className="ae-hint">Whether to attempt to group multiple alerts into a single notification. If disabled, each alert will trigger a separate notification.</span>
        <div className="seg-toggle" role="radiogroup" aria-label="Notification Grouping" onKeyDown={radioGroupKeyDown}>
          {[[false, 'On'], [true, 'Off']].map(([disable, label]) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={draft.groupingDisable === disable}
              className={`seg${draft.groupingDisable === disable ? ' active' : ''}`}
              tabIndex={draft.groupingDisable === disable ? 0 : -1}
              onClick={() => set({ groupingDisable: disable })}
            >
              {label}
            </button>
          ))}
        </div>
        {nameIsTemplated(draft) && !draft.groupingDisable && (
          <span className="ae-field-problem">Notification Grouping should be Off for variables in Alert Name to be replaced properly.</span>
        )}
      </fieldset>}
      {/* On the body, as the Receiver groups tab's sits on its page: inside
          the steps it would be held by their container's layout containment
          and stacking (on review). */}
      {creating && createPortal(
        <ContactPointDrawer
          mode="new"
          group={null}
          usedBy={[]}
          others={receiverGroups.map(g => g.name)}
          lookups={lookups}
          onSave={created}
          onDelete={() => {}}
          onClose={() => setCreating(false)}
        />,
        document.body,
      )}
    </div>
  )
}
