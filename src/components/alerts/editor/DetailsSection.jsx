import { useId, useMemo } from 'react'
import { Plus, X } from 'lucide-react'
import ExSelect from '@/components/explore/ExSelect'
import InfoTip from '@/components/shared/InfoTip'
import { EVALUATION_INTERVALS, WAIT_FOR, REPEAT_AFTER, SETTINGS_HELP, DEFAULT_GROUP } from '@/utils/alerts/catalog'
import { formatDuration } from '@/utils/alerts/describe'
import { renderTemplate } from '@/utils/alerts/template'
import { nameIsTemplated } from '@/utils/alerts/editorDraft'

const options = (list, zero) => list.map(sec => ({ value: sec, label: sec === 0 ? zero : formatDuration(sec) }))
const INTERVAL_OPTIONS = options(EVALUATION_INTERVALS)
const WAIT_OPTIONS = options(WAIT_FOR, 'Immediately')
const REPEAT_OPTIONS = options(REPEAT_AFTER)
// The tags' help: production's words for tags and for the group (catalog.js,
// SETTINGS_HELP), joined since the group became the first tag (2026-12-17),
// where production's "group cannot be used as a tag key" no longer reads true;
// and its "shown together on the alerts page" gave way to the Rules tab's
// Group filter (on review), the list having had no groups since 2026-11-24.
const TAGS_HELP = 'Key-value pairs to categorize and filter alerts. The first, group, is always there: the Rules tab can be narrowed to one group; pick one of the existing groups from the suggestions, or type a new name to create one. The keys the evaluator sets (alertgroup, alertname, rule_id, query) cannot be used, nor group a second time.'

/**
 * When the rule is checked, how long a breach waits to fire, and how often it
 * is said again: production's "Settings" step's timings. In step 1 under the
 * thresholds since 2026-12-22 (the user's call; D8), as they decide when the
 * thresholds fire; the three share the row.
 */
export function EvaluationSettings({ draft, onDraft }) {
  const set = patch => onDraft({ ...draft, ...patch })
  return (
    <section className="ae-subsection" aria-labelledby="ae-sub-evaluation">
    <div className="ae-field">
      <h3 className="ae-label" id="ae-sub-evaluation">Evaluation</h3>
      <p className="ae-hint">How often the query is checked, how long the condition must hold before the alert fires, and how often it is sent again while firing</p>
    </div>
    <div className="ae-row ae-settings">
      <div className="ae-setting" id="ae-field-intervalSec">
        <span className="ae-label">Check every <InfoTip label="About Check every">{SETTINGS_HELP.interval}</InfoTip></span>
        <ExSelect value={draft.intervalSec} options={INTERVAL_OPTIONS} onChange={v => set({ intervalSec: v })} ariaLabel="Check every" />
      </div>
      <div className="ae-setting" id="ae-field-forSec">
        <span className="ae-label">Fire after <InfoTip label="About Fire after">{SETTINGS_HELP.duration}</InfoTip></span>
        <ExSelect value={draft.forSec} options={WAIT_OPTIONS} onChange={v => set({ forSec: v })} ariaLabel="Fire after" />
      </div>
      <div className="ae-setting" id="ae-field-repeatSec">
        <span className="ae-label">Re-notify every <InfoTip label="About Re-notify every">{SETTINGS_HELP.repeatInterval}</InfoTip></span>
        <ExSelect value={draft.repeatSec} options={REPEAT_OPTIONS} onChange={v => set({ repeatSec: v })} ariaLabel="Re-notify every" />
      </div>
    </div>
    </section>
  )
}

/**
 * Section 2, Details (docs/alerts/DESIGN.md D8): production's "Settings" step
 * less its timings (in step 1 since 2026-12-22, the user's call): what the
 * rule is called, its tags (the
 * first of them the group it is filed under: a field of its own until
 * 2026-12-17, the user's call; D8) and its description. Its rows stand 16px apart, as steps 3
 * and 4's do (2026-12-17); a field's own parts, 6px.
 *
 * The name and grouping are one decision. A templated name ("CPU high on
 * {{ index .Labels "host.name" }}") only reads right when each series is
 * notified on its own, and production's only warning is a red hint on another
 * step (R28). Here, the field says so itself, with the switch to one
 * notification per series beside it, and reads the name back as the first few
 * series would get it. The name is typed, labels and all: the Insert label
 * menu that wrote them, and the note that the environment joins notification
 * titles, went on 2026-12-17 (the user's call; D8).
 */
export default function DetailsSection({ draft, onDraft, series, groups, problems }) {
  const nameId = useId()
  const rendered = useMemo(() => {
    if (!nameIsTemplated(draft)) return []
    const seen = new Set()
    return (series ?? []).map(s => renderTemplate(draft.name, { labels: s.labels, value: null }))
      .filter(n => (seen.has(n) ? false : seen.add(n))).slice(0, 3)
  }, [draft, series])
  const set = patch => onDraft({ ...draft, ...patch })
  const tags = draft.tags

  return (
    <div className="ae-details">
      <div className="ae-field" id="ae-field-name">
        <label className="ae-label" htmlFor={nameId}>Name</label>
        <input
          id={nameId}
          className={`ae-input wide${problems.name ? ' invalid' : ''}`}
          value={draft.name}
          placeholder="payment-service error rate"
          aria-invalid={problems.name ? true : undefined}
          aria-describedby={problems.name ? `${nameId}-problem` : undefined}
          onChange={e => set({ name: e.target.value })}
        />
        {problems.name && <span id={`${nameId}-problem`} className="ae-field-problem">{problems.name}</span>}
        {rendered.length > 0 && (
          <p className="ae-hint">
            Reads as {rendered.map((n, i) => <span key={n}>{i ? ', ' : ''}<q>{n}</q></span>)}
            {(series?.length ?? 0) > rendered.length ? ', …' : ''}
          </p>
        )}
        {nameIsTemplated(draft) && !draft.groupingDisable && (
          <p className="ae-hint warn">
            Notification Grouping should be Off for variables in Alert Name to be replaced properly.{' '}
            <button type="button" className="ae-link" onClick={() => set({ groupingDisable: true })}>Turn Notification Grouping off</button>
          </p>
        )}
      </div>

      <div className="ae-field" id="ae-field-tags">
        <span className="ae-label">Tags <InfoTip label="About tags">{TAGS_HELP}</InfoTip></span>
        {/* The group the rule is filed under, as the label it is stored as:
            the first tag, always there (the user's call, 2026-12-17; a field
            of its own until then). Its key is fixed and it has no remove,
            since every rule has a group; its value is one of the groups or a
            new name. Left empty, the rule is filed under Default Group, as
            the placeholder says. */}
        <div className="ae-tag-row" id="ae-field-group">
          <span className="ae-input ae-tag-fixed" title="Every rule has a group: its value can change, not its key">group</span>
          <span aria-hidden="true">=</span>
          <input
            className="ae-input"
            list={`${nameId}-groups`}
            value={draft.group}
            placeholder={DEFAULT_GROUP}
            aria-label="Group"
            onChange={e => set({ group: e.target.value })}
          />
          <datalist id={`${nameId}-groups`}>
            {groups.map(g => <option key={g} value={g} />)}
          </datalist>
        </div>
        {tags.map((t, i) => (
          <div key={i} className="ae-tag-row" id={`ae-field-tag-${i}`}>
            <input
              className={`ae-input${problems[`tag-${i}`] ? ' invalid' : ''}`}
              placeholder="Key"
              aria-label={`Tag ${i + 1} key`}
              aria-invalid={problems[`tag-${i}`] ? true : undefined}
              aria-describedby={problems[`tag-${i}`] ? `${nameId}-tag-${i}-problem` : undefined}
              value={t.key}
              onChange={e => set({ tags: tags.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })}
            />
            <span aria-hidden="true">=</span>
            <input
              className="ae-input"
              placeholder="Value"
              aria-label={`Tag ${i + 1} value`}
              value={t.value}
              onChange={e => set({ tags: tags.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })}
            />
            <button type="button" className="hbtn icon-only" aria-label={`Remove tag ${t.key || i + 1}`} title="Remove tag" onClick={() => set({ tags: tags.filter((_, j) => j !== i) })}>
              <X aria-hidden="true" />
            </button>
            {problems[`tag-${i}`] && <span id={`${nameId}-tag-${i}-problem`} className="ae-field-problem">{problems[`tag-${i}`]}</span>}
          </div>
        ))}
        <button type="button" className="ae-link" onClick={() => set({ tags: [...tags, { key: '', value: '' }] })}>
          <Plus aria-hidden="true" />Add tag
        </button>
      </div>

      {/* The rule's description, alone of its details since 2026-12-17 (the
          user's call): its summary line and runbook link are kept as they
          are, set by a template or already stored, but not set here. */}
      <div className="ae-field">
        <label className="ae-label" htmlFor={`${nameId}-description`}>Description</label>
        <textarea id={`${nameId}-description`} className="ae-input wide" rows={2} value={draft.description} onChange={e => set({ description: e.target.value })} />
      </div>
    </div>
  )
}
