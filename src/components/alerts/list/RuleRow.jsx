import { ChevronRight, EllipsisVertical, Eye, History, Pencil, Pin } from 'lucide-react'
import { AlertStateChip, SuppressionChip, SnoozeMenu, RuleActionsMenu, snoozeBlockedReason, ruleActionItems } from '@/components/alerts/shared'
import { rulePath, ruleEditPath, sinceText, displayName } from './adapters'
import { ruleSource, SOURCE_LABELS } from './rulesQuery'
import { clickTogglesRow, isPlainClick } from './rulesList'
import { managedText, historyHref } from './ruleDisplay'

/**
 * One rule, as D3's row anatomy lays it out: its state (and any snooze or mute
 * beside it), the pin that keeps it at the top of the list, its name as a real
 * link with how long it has been in its state and any "managed by" note small
 * under it, and its controls. Who it tells and its scope (the service, endpoint or host it
 * watches) moved to the expanded panel on 2026-12-02, at the user's request.
 * The condition sentence ("Error % > 3% critical…"), the current value, its
 * threshold multiple and a trend sparkline shared the row until 2026-11-26;
 * they now live on the expanded panel (the sentence at its head, the value on
 * each instance row), so the collapsed row names the rule rather than reading
 * it. Production gave the same row seven icon-only controls (R11).
 *
 * The whole row toggles its details (R12: production's only toggle is a small
 * chevron). A click anywhere on it toggles, except on the things with jobs of
 * their own: the pin, the name link, the menus, and anything a menu opens. For the
 * keyboard the row's toggle is a real button with `aria-expanded`, so Enter
 * and Space toggle it natively, and ↑ / ↓ move between rows.
 *
 * The controls, in the user's order (2 Dec 2026, and 3 Dec for history):
 * View (the rule's page, an eye), Edit (a pencil), Notification history (a
 * clock), Snooze, then Actions — a vertical ⋮ (3 Dec), which holds Pause or
 * Resume again, and no longer Edit or history. Every control is an icon alone,
 * its name in title and `aria-label` (rule 4). Snooze is
 * on every rule (it was on firing and pending ones only until then): a quiet
 * rule can be snoozed ahead of trouble, and a paused or read-only one shows it
 * disabled, saying why. Pause sat beside Snooze as its own button from
 * 2026-11-26 until then.
 */
// Out of the Actions menu, each a button of its own on the row.
const OWN_BUTTON_IDS = ['edit', 'history']

export default function RuleRow({
  view, domId, panelId, open, pinned = false, onToggle, onRowKey, nowSec, handlers,
}) {
  const name = displayName(view)
  const source = ruleSource(view)
  const managed = managedText(view)
  const showSource = source === 'synthetic' || source === 'slo'
  const blocked = snoozeBlockedReason(view)
  // Edit, pulled out of the Actions menu into its own button. The menu's own
  // descriptor carries whether the rule allows it (an SLO rule has no such
  // item, and a read-only one is disabled with its reason).
  const editItem = ruleActionItems(view).find(it => it.id === 'edit')

  const onClick = (e) => {
    if (clickTogglesRow(e.target, e.currentTarget)) onToggle(view.id)
  }
  const openRule = (e) => {
    if (!isPlainClick(e)) return
    e.preventDefault()
    handlers.onOpenRule(view.id)
  }
  const editRule = (e) => {
    if (!isPlainClick(e)) return
    e.preventDefault()
    handlers.onAction(view, 'edit')
  }
  const openHistory = (e) => {
    if (!isPlainClick(e)) return
    e.preventDefault()
    handlers.onAction(view, 'history')
  }

  return (
    <div
      className={`rtab-rule${open ? ' is-open' : ''}`}
      id={domId}
      data-rule-id={view.id}
      onClick={onClick}
    >
      <button
        type="button"
        className="rtab-rule-toggle"
        data-row-toggle=""
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`Details for ${name}`}
        title={open ? 'Hide details' : 'Show details'}
        onKeyDown={onRowKey}
      >
        <ChevronRight aria-hidden="true" />
      </button>

      <div className="rtab-rule-state">
        <div className="rtab-state-line">
          <AlertStateChip state={view.state} severity={view.severity} detail={view.lastError ?? undefined} />
          {/* A set pin stays in view: it is state. An unset one shows on the
              row's hover or focus, as the Logs drawer's field pins do. */}
          <button
            type="button"
            className={`rtab-pin${pinned ? ' is-pinned' : ''}`}
            aria-pressed={pinned}
            aria-label={`Pin ${name} to the top`}
            title={pinned ? 'Unpin from the top' : 'Pin to the top'}
            onClick={e => handlers.onTogglePin?.(view, e)}
          >
            <Pin aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="rtab-rule-main">
        <div className="rtab-rule-title">
          <a className="rtab-rule-name" href={rulePath(view.id)} onClick={openRule} title={name}>{name}</a>
          {showSource && <span className="rtab-source" title={managed ?? undefined}>{SOURCE_LABELS[source]}</span>}
        </div>
        {/* Under the name, small (the user's calls, 2 Dec 2026): how long it
            has been in its state (it had a column of its own), any snooze or
            mute holding it (they sat under the state chip), then any "From
            monitor…" note. */}
        <div className="rtab-rule-sentence">
          <span className="rtab-since">{sinceText(view, nowSec)}</span>
          {view.suppression && <SuppressionChip suppression={view.suppression} nowSec={nowSec} />}
          {managed && <span className="rtab-managed">{managed}</span>}
        </div>
      </div>

      {/* Nothing in here toggles the row, a dialog a menu opens included. */}
      <div className="rtab-rule-actions" data-no-row-toggle="">
        <a className="hbtn small icon-only" href={rulePath(view.id)} onClick={openRule} aria-label={`View ${name}`} title="View rule">
          <Eye aria-hidden="true" />
        </a>
        {editItem && (editItem.disabled ? (
          <button type="button" className="hbtn small icon-only" aria-disabled="true" title={editItem.title ?? undefined} aria-label={`Edit ${name}`}>
            <Pencil aria-hidden="true" />
          </button>
        ) : (
          <a className="hbtn small icon-only" href={ruleEditPath(view.id)} onClick={editRule} aria-label={`Edit ${name}`} title="Edit rule">
            <Pencil aria-hidden="true" />
          </a>
        ))}
        <a className="hbtn small icon-only" href={historyHref(view.id)} onClick={openHistory} aria-label={`Notification history for ${name}`} title="Notification history">
          <History aria-hidden="true" />
        </a>
        <SnoozeMenu
          onSnooze={spec => handlers.onSnooze(view, spec)}
          disabled={!!blocked}
          disabledReason={blocked ?? undefined}
          nowSec={nowSec}
          ruleName={name}
          hideLabel
          className="icon-only"
        />
        <RuleActionsMenu rule={view} onAction={id => handlers.onAction(view, id)} omit={OWN_BUTTON_IDS} icon={EllipsisVertical} hideLabel chevron={false} className="icon-only" />
      </div>
    </div>
  )
}
