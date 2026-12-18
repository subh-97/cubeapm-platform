import { useEffect, useMemo, useRef } from 'react'
import { Plus, X } from 'lucide-react'
import ExSelect from '@/components/explore/ExSelect'
import { radioGroupKeyDown } from '@/components/alerts/shared/alertShared'
import { newDestination, destinationsOf, nameIsTemplated } from '@/utils/alerts/editorDraft'
import DestinationCard from './DestinationCard.jsx'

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
 */
export default function NotifySection({ draft, onDraft, receiverGroups, lookups, problems }) {
  const rootRef = useRef(null)
  // The receiver just added, whose card takes focus as it appears.
  const added = useRef(null)
  // Where focus goes once a press has taken the focused control away.
  const handTo = useRef(null)
  useEffect(() => {
    added.current = null
    const sel = handTo.current
    handTo.current = null
    if (sel) (rootRef.current?.querySelector(sel) ?? rootRef.current?.querySelector('#ae-field-notify button'))?.focus()
  })
  const set = patch => onDraft({ ...draft, ...patch })
  const byId = useMemo(() => new Map(receiverGroups.map(g => [g.id, g])), [receiverGroups])
  const options = useMemo(() => [{ value: CUSTOM, label: 'Custom' }, ...receiverGroups.map(g => ({ value: g.id, label: g.name }))], [receiverGroups])
  const ids = draft.receiverGroupIds
  const custom = ids.length === 0
  const rows = custom ? [CUSTOM] : ids
  const rowSel = i => `[data-ae-row="${i}"] button`
  const cardSel = i => `#ae-field-destination-${i} button`

  const pick = (i, value) => {
    if (value === CUSTOM) {
      if (custom) return
      // The chosen groups' receivers, copied into the rule's own cards, after
      // any it already had.
      const copied = ids.flatMap(id => destinationsOf(byId.get(id)?.receiver))
      set({ receiverGroupIds: [], destinations: [...draft.destinations, ...copied] })
      return
    }
    const next = custom ? [value] : ids.map((x, j) => (j === i ? value : x))
    set({ receiverGroupIds: [...new Set(next)], destinations: custom ? [] : draft.destinations })
  }
  const nextGroup = receiverGroups.find(g => !ids.includes(g.id))
  const groupCards = custom ? [] : ids.flatMap(id => destinationsOf(byId.get(id)?.receiver))
  const removeCard = (i) => {
    const left = draft.destinations.filter((_, j) => j !== i)
    handTo.current = left.length ? cardSel(Math.min(i, left.length - 1)) : (custom ? '[data-ae-add-receiver]' : rowSel(0))
    set({ destinations: left })
  }

  return (
    <div className="ae-notify" ref={rootRef}>
      <div className="ae-field" id="ae-field-notify" tabIndex={-1}>
        <span className="ae-label" aria-hidden="true">Receivers</span>
        <span className="ae-hint">Choose from pre-defined Receiver Groups or define custom receivers for this alert</span>
        {rows.map((value, i) => {
          const name = value === CUSTOM ? 'Custom' : byId.get(value)?.name ?? 'group'
          return (
            <div key={i} className="ae-row" data-ae-row={i}>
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
                  onClick={() => { handTo.current = rowSel(Math.max(0, i - 1)); set({ receiverGroupIds: ids.filter((_, j) => j !== i) }) }}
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
            </div>
          )
        })}
        {problems.notify && <span className="ae-field-problem">{problems.notify}</span>}
      </div>

      {groupCards.map((d, i) => <DestinationCard key={`g${i}`} index={i} dest={d} lookups={lookups} readOnly />)}
      {draft.destinations.map((d, i) => (
        <DestinationCard
          key={i}
          index={custom ? i : groupCards.length + i}
          anchor={i}
          dest={d}
          lookups={lookups}
          problem={problems[`destination-${i}`]}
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

      <fieldset className="ae-field" id="ae-field-grouping">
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
      </fieldset>
    </div>
  )
}
