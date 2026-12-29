import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { CalendarClock, ChevronDown, ChevronUp, FileText, HardDrive, Server, Waypoints } from 'lucide-react'
import { AlertStateChip, ManagedNote, SuppressionChip } from '@/components/alerts/shared'
import Sparkline from '@/components/charts/Sparkline'
import { ALERT_STATE_LABELS, alertStateKey } from '@/utils/status'
import { ruleDescription, formatValue, formatDuration, formatElapsed, displayName, templateOf } from './adapters'
import { ruleSource, SOURCE_LABELS } from './rulesQuery'
import { tracesLink, logsLink, hostLink } from './handoffs'
import { managedSource } from '@/components/alerts/rule/links'
import {
  integrationIcon, destinationItems, receiversOf, oneOffReceivers, valueTone, tierFor, tierCondition,
  instanceLabels, lastEvaluatedText, snoozesOf, seriesTrend, scopeChips, cappedHeight,
} from './ruleDisplay'

const SCOPE_ICONS = { service: Server, endpoint: Waypoints, host: HardDrive }

/** A receiver group's destinations, one chip per channel, address or target. */
function Destinations({ list }) {
  const items = list.flatMap(r => destinationItems(r).map(d => ({ ...d, type: r.type })))
  if (!items.length) return <span className="rtab-d-muted">no destinations</span>
  return (
    <ul className="rtab-dests">
      {items.map((d, i) => {
        const Icon = integrationIcon(d.type)
        return (
          <li key={i} className="rtab-dest" title={`${d.label}: ${d.text}`}>
            <Icon aria-hidden="true" />
            <span className="sr-only">{d.label}: </span>
            <span className="rtab-dest-text">{d.text}</span>
          </li>
        )
      })}
    </ul>
  )
}

// More alerts than this fold to the first ones behind Show all (the user's
// call, 2026-12-03); opened, the list shows five rows (cappedHeight) and
// scrolls the rest.
const FOLDED = 2

/**
 * A rule's alerts: every one when there are two or fewer; past that the
 * first two, with Show all ⌄ at the head's right to open the rest and Show
 * less ⌃ to fold them again. Opened past five, the list stops at the fifth
 * row and scrolls.
 */
function AlertList({ view, instances, listId, nowSec, seriesFor, onOpenLink }) {
  const [all, setAll] = useState(false)
  const [maxHeight, setMaxHeight] = useState(null)
  const listRef = useRef(null)
  const foldable = instances.length > FOLDED
  const shown = foldable && !all ? instances.slice(0, FOLDED) : instances
  useLayoutEffect(() => {
    setMaxHeight(all ? cappedHeight(listRef.current?.children) : null)
  }, [all, instances.length])
  return (
    <div className="rtab-inst">
      <div className="rtab-inst-top">
        <h4 className="rtab-inst-head">{instances.length === 1 ? '1 alert' : `${instances.length} alerts`}</h4>
        {foldable && (
          <button type="button" className="rtab-inst-toggle" aria-expanded={all} aria-controls={listId} onClick={() => setAll(a => !a)}>
            {all ? 'Show less' : 'Show all'}
            {all ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
          </button>
        )}
      </div>
      <div id={listId} ref={listRef} className={`rtab-inst-list${maxHeight ? ' is-capped' : ''}`} style={maxHeight ? { maxHeight } : undefined}>
        {shown.map(inst => (
          <InstanceRow
            key={inst.id ?? inst.key}
            view={view}
            instance={inst}
            points={seriesTrend(view, seriesFor, inst.labels).points}
            nowSec={nowSec}
            onOpenLink={onOpenLink}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * A rule, expanded in place (D3; signed off as Q5, production's behaviour):
 * production's details panel restyled. It carries what the main platform shows
 * — the query, the evaluation settings, notification grouping, who it tells,
 * what is holding it, its tags and the firing value — and leads with the rule
 * in words (the sentence) above the raw PromQL, so a glance needs no PromQL and
 * a check still has it. Its tags put the group first, the folder a person put
 * the rule in, since the list itself is not grouped; it adds when the rule last
 * ran (R8), then one row per firing or pending series with the way to its
 * evidence. The rule's own name opens its page, so the panel ends with the
 * alerts rather than a row of links back out.
 */
export default function RuleDetails({ view, panelId, nowSec, seriesFor, handlers }) {
  const name = displayName(view)
  const source = ruleSource(view)
  const managed = managedSource(view.managedBy)
  const cps = (view.contactPoints ?? []).filter(c => c?.name)
  const oneOff = oneOffReceivers(view)
  const tags = [...(view.group ? [['group', view.group]] : []), ...Object.entries(view.tags ?? {})]
  const schedules = view.muteSchedules ?? []
  const snoozes = snoozesOf(view)
  const muted = view.suppression?.kind === 'mute' ? view.suppression : null
  const instances = view.instances ?? []
  // An SLO's rule can be snoozed (D18), so it can be unsnoozed; a read-only
  // rule of any other kind cannot be changed from here at all.
  const canUnsnooze = !view.readonly || view.managedBy?.kind === 'slo'

  return (
    <div className="rtab-details" id={panelId} role="region" aria-label={`${name}: details`}>
      {/* The rule in words, for a rule made from a template only (the user's
          call, 2 Dec 2026): a rule written from scratch opens on its query. */}
      {templateOf(view) && <p className="rtab-d-sentence">{ruleDescription(view)}</p>}
      <dl className="rtab-d-grid">
        <dt>Source</dt>
        <dd>
          {SOURCE_LABELS[source] ?? source} · {view.kind === 'anomaly' ? 'Anomaly' : 'Static'}
          {managed && <span className="rtab-d-muted"> · <ManagedNote note={managed} goTo={handlers.goTo} /></span>}
        </dd>

        {/* What it watches, each under its own label: moved here from the row
            (the user's call, 2 Dec 2026). */}
        {scopeChips(view).map(c => {
          const Icon = SCOPE_ICONS[c.key]
          return (
            <Fragment key={c.key}>
              <dt>{c.label}</dt>
              <dd>
                <span className="rtab-scope" title={`${c.label}: ${c.value}`}>
                  <Icon aria-hidden="true" />
                  {c.value}
                </span>
              </dd>
            </Fragment>
          )
        })}

        {/* The raw query, as the main platform shows it, under the sentence
            that reads it in words: the sentence for a glance, the query to
            confirm or copy the exact PromQL. */}
        {view.query && (
          <>
            <dt>Query</dt>
            <dd className="rtab-d-query"><code>{view.query}</code></dd>
          </>
        )}

        <dt>Evaluation</dt>
        <dd className="rtab-d-settings">
          <span>Check every <b>{formatDuration(view.intervalSec)}</b></span>
          <span>Fire after <b>{formatDuration(view.forSec)}</b></span>
          <span>Re-notify every <b>{formatDuration(view.repeatSec)}</b></span>
        </dd>

        <dt>Notification grouping</dt>
        <dd>{view.groupingDisable ? 'Off' : 'On'}</dd>

        {/* Who it tells, moved here from the row (the user's call, 2 Dec
            2026): a line per receiver group, then every destination on its
            own — several Slack channels, each email address. */}
        <dt>Notifies</dt>
        <dd className="rtab-d-notify">
          {cps.length === 0 && oneOff.length === 0 && <span className="rtab-d-muted">Nobody</span>}
          {cps.map(cp => (
            <div key={cp.id ?? cp.name} className="rtab-notify">
              <span className="rtab-notify-name">{cp.name}</span>
              <Destinations list={receiversOf(view, cp)} />
            </div>
          ))}
          {oneOff.length > 0 && (
            <div className="rtab-notify">
              <span className="rtab-notify-name is-own">One-off</span>
              <Destinations list={oneOff} />
            </div>
          )}
        </dd>

        {/* "Mutes" alone (the user's call, 2 Dec 2026); a snooze still lists
            here, its chip saying Snoozed. */}
        <dt>Mutes</dt>
        <dd className="rtab-d-list">
          {snoozes.length === 0 && !muted && schedules.length === 0 && <span className="rtab-d-muted">None</span>}
          {snoozes.map(s => (
            <span key={s.silenceId ?? `${s.startsAt}-${s.endsAt}`} className="rtab-d-list">
              <SuppressionChip suppression={s} nowSec={nowSec} />
              {(s.createdBy || s.comment) && (
                <span className="rtab-d-muted">
                  {[s.createdBy && `by ${s.createdBy}`, s.comment && `“${s.comment}”`].filter(Boolean).join(' · ')}
                </span>
              )}
              {canUnsnooze && (
                <button type="button" className="rtab-link-btn" onClick={() => handlers.onUnsnooze(view, s)}>
                  {s.scheduled || s.startsAt > nowSec ? 'Cancel snooze' : 'Unsnooze'}
                </button>
              )}
            </span>
          ))}
          {muted && <SuppressionChip suppression={muted} nowSec={nowSec} />}
          {schedules.map(m => (
            <span key={m.id ?? m.name} className="rtab-cp" title="Mute schedule">
              <CalendarClock aria-hidden="true" />
              {m.name}
            </span>
          ))}
        </dd>

        {tags.length > 0 && (
          <>
            <dt>Tags</dt>
            <dd className="rtab-d-list">
              {tags.map(([k, v]) => <span key={k} className="rtab-tag">{k}: {v}</span>)}
            </dd>
          </>
        )}

        <dt>Last evaluated</dt>
        <dd>{lastEvaluatedText(view, nowSec)}</dd>
      </dl>

      {view.lastError && (
        <pre className="rtab-d-error"><span className="rtab-d-error-label">Rule error</span>{view.lastError}</pre>
      )}

      {instances.length > 0 && (
        <AlertList view={view} instances={instances} listId={`${panelId}-alerts`} nowSec={nowSec} seriesFor={seriesFor} onOpenLink={handlers.onOpenLink} />
      )}
    </div>
  )
}

/**
 * One alert the rule raised: production's instance row, with the value in the
 * rule's unit against the condition it crossed (production printed
 * `0.28150713`), how long, and Traces and Logs opening in place, with its host
 * on Infrastructure when the alert names one.
 */
function InstanceRow({ view, instance, points, nowSec, onOpenLink }) {
  const entry = tierFor(view, instance.severity)
  const condition = tierCondition(view, entry)
  const tone = valueTone(instance.state, instance.severity)
  const labels = instanceLabels(view, instance)
  const key = alertStateKey(instance.state, instance.severity)
  const word = instance.state === 'firing' ? 'Firing' : instance.state === 'pending' ? 'Pending' : ALERT_STATE_LABELS[key] ?? ''
  // A firing alert counts from when it fired, not from `activeAt`, which is
  // when it began pending; the rule's own "Firing 15m" and the rule page's
  // instances count the same way, so the three cannot disagree.
  const start = instance.state === 'firing' ? (instance.firingAt ?? instance.activeAt) : instance.activeAt
  const since = Number.isFinite(start) ? `${word} ${formatElapsed(nowSec - start)}` : word
  const host = hostLink(view, instance)
  const traces = tracesLink(view, instance)
  const logs = logsLink(view, instance)
  return (
    <div className="rtab-inst-row">
      <AlertStateChip state={instance.state} severity={instance.severity} />
      <div className="rtab-inst-labels" title={instance.name && instance.name !== view.name ? instance.name : undefined}>
        {labels.length === 0 && <span className="rtab-d-muted">All series</span>}
        {labels.map(l => <span key={l.key} className="rtab-scope" title={`${l.key}: ${l.value}`}>{l.key}={l.value}</span>)}
      </div>
      <div className="rtab-inst-value">
        <span className={`rtab-val ${tone}`}>{formatValue(view, instance.value)}</span>
        {condition && <span className="rtab-inst-of" title={`The ${entry.name} condition`}>{condition}</span>}
        {points.length > 1 && (
          <span className="rtab-spark" title={`${view.metric ?? 'Value'} over the range`}>
            <Sparkline data={points} color="var(--brand)" height={18} />
          </span>
        )}
      </div>
      <span className="rtab-since">{since}</span>
      <div className="rtab-inst-links">
        {host && (
          <button type="button" className="hbtn small" onClick={() => onOpenLink(host)} title={`Open ${host.resource} on Infrastructure`}>
            <HardDrive aria-hidden="true" />
            Host
          </button>
        )}
        {traces && (
          <button type="button" className="hbtn small" onClick={() => onOpenLink(traces)} title="Open this alert's traces">
            <Waypoints aria-hidden="true" />
            Traces
          </button>
        )}
        {logs && (
          <button type="button" className="hbtn small" onClick={() => onOpenLink(logs)} title="Open this alert's logs">
            <FileText aria-hidden="true" />
            Logs
          </button>
        )}
      </div>
    </div>
  )
}
