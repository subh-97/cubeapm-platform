import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, Trash2 } from 'lucide-react'
import ConfigDrawer from '@/components/alerts/config/ConfigDrawer'
import { focusFirstIssue } from '@/components/alerts/config/focusIssue'
import NotifySection from '@/components/alerts/editor/NotifySection'
import LeaveDialog from '@/components/alerts/shared/LeaveDialog'
import { findEndpoint } from '@/data/endpoints'
import { BURNS, previewTarget } from '@/data/slo'
import { bothTargetsText, spentText, targetText } from '@/utils/slo/sloFormat'
import { burnRateText } from '@/utils/slo/sloState'
import { draftCounts, goodBudget, goodThreshold, OBJECTIVE_MODES, parseNumber, sloDraftOf, sloIssues, sloOf } from '@/utils/slo/targetDrafts'
import { serviceTargetFor } from '@/utils/slo/targets'
import NumberBox from './NumberBox'
import SloSegments from './SloSegments'
import '@/components/alerts/config/alerts-config.css'
import './slo.css'

const WORKBOOK = 'https://sre.google/workbook/alerting-on-slos/'

const OBJECTIVES = {
  error: {
    title: 'Errors',
    inherited: t => (t.counted ? `At most ${targetText(t)} of requests may fail.` : 'Failures are not counted.'),
    excluded: 'Failures here are left out of every verdict, and no error alerts are made.',
    promise: ({ budget }) => `${share(100 - budget)} of requests must succeed.`,
    every: 'if every request failed',
  },
  latency: {
    title: 'Latency',
    inherited: t => (t.counted ? `At most ${share(t.budget)} of requests may take over ${ms(t.thresholdMs)}.` : 'Slow requests are not counted.'),
    excluded: 'Slow requests here are left out of every verdict, and no latency alerts are made.',
    promise: ({ budget, thresholdMs }) => `${share(100 - budget)} of the requests that succeed must answer within ${ms(thresholdMs)}.`,
    every: 'if every request were slow',
  },
}
const SPEEDS = {
  fast: {
    title: 'Receivers for Fast Burn alerts',
    when: 'Critical: over {factor}× the allowed rate for the last hour and the last 5 minutes. That is about 2% of the budget in an hour.',
  },
  slow: {
    title: 'Receivers for Slow Burn alerts',
    when: 'Warning: over {factor}× for the last 6 hours and the last 30 minutes. That is about 5% of the budget in 6 hours.',
  },
}

const share = pct => targetText({ budget: pct })
const ms = n => `${n.toLocaleString('en-US')} ms`
const fromText = (from, service) => (from === 'service' ? `From ${service}'s default.` : 'From the default for all services.')

// What a draft's objective would be judged by, or null while its boxes hold
// something that is not a target.
function targetOf(draft, objective) {
  if (!draftCounts(draft, objective)) return null
  const { mode, budget, thresholdMs } = draft[objective]
  if (mode === 'inherited') return draft.inherited[objective]
  const target = { counted: true, budget: parseNumber(budget), ...(objective === 'latency' ? { thresholdMs: parseNumber(thresholdMs) } : null) }
  const good = goodBudget(target.budget) && (objective !== 'latency' || goodThreshold(target.thresholdMs))
  return good ? target : null
}

// "With this target: …", asked of the same tally the table reads.
function Preview({ entry, objective, target }) {
  const { budget, thresholdMs } = target
  const said = useMemo(() => previewTarget(entry, objective, { budget, thresholdMs, counted: true }), [entry, objective, budget, thresholdMs])
  return (
    <p className="ae-hint slo-preview" aria-live="polite">
      With this target: {spentText(said.spent)} of the budget is spent, and {said.daysOver} of the last {said.days} days were over.
    </p>
  )
}

function Objective({ objective, draft, entry, problems, onChange, onLeave }) {
  const words = OBJECTIVES[objective]
  const { mode } = draft[objective]
  const target = targetOf(draft, objective)
  const pick = (value, e) => {
    onChange({ mode: value })
    // The boxes are there to be typed in, so a click goes on to the first. Not
    // from the arrow keys, which may be passing through to Not counted.
    if (value === 'own' && e?.detail > 0) {
      requestAnimationFrame(() => {
        const box = document.getElementById(`ae-field-${objective === 'latency' ? 'latency-threshold' : 'error-budget'}`)
        box?.focus()
        box?.select()
      })
    }
  }
  const box = (key, field, label, unit) => (
    <span className="slo-labelled">
      <span aria-hidden="true">{label}</span>
      <NumberBox
        field={field}
        label={label}
        unit={unit}
        value={draft[objective][key]}
        onChange={v => onChange({ [key]: v })}
        onLeave={() => onLeave(field)}
        problem={problems[field]}
        problemId={`${field}-problem`}
      />
    </span>
  )
  const fields = objective === 'latency' ? ['latency-threshold', 'latency-budget'] : ['error-budget']
  return (
    <section className="slo-block" aria-label={words.title}>
      <h3 className="slo-block-title">{words.title}</h3>
      <SloSegments label={`${words.title} target`} options={OBJECTIVE_MODES} value={mode} onChange={pick} />
      {mode === 'own' && (
        <>
          <div className="slo-boxes">
            {objective === 'latency' ? (
              <>
                {box('thresholdMs', 'latency-threshold', 'A request is slow over', 'ms')}
                {box('budget', 'latency-budget', 'Slow budget', '%')}
              </>
            ) : box('budget', 'error-budget', 'Error budget', '%')}
          </div>
          {fields.filter(f => problems[f]).map(f => <span key={f} id={`${f}-problem`} className="ae-field-problem">{problems[f]}</span>)}
          {target && <p className="slo-says">{words.promise(target)}</p>}
        </>
      )}
      {mode === 'inherited' && <p className="slo-says">{words.inherited(draft.inherited[objective])} {fromText(draft.inherited[objective].from, draft.service)}</p>}
      {mode === 'excluded' && <p className="slo-says">{words.excluded}</p>}
      {target && <Preview entry={entry} objective={objective} target={target} />}
    </section>
  )
}

// Which counted objectives a speed's alert could never fire for, however bad
// things got: a loose budget caps the rate at 100 / budget.
function cannotFire(draft, { speed, factor }) {
  return ['error', 'latency'].flatMap((objective) => {
    const target = targetOf(draft, objective)
    if (!target || 100 / target.budget >= factor) return []
    return `With a ${share(target.budget)} ${objective === 'error' ? 'error' : 'slow'} budget the ${speed} alert cannot fire: ${OBJECTIVES[objective].every}, the rate would be ${burnRateText(100 / target.budget)}.`
  })
}

/**
 * One endpoint's SLO (docs/slo/DESIGN.md 3.5): what its errors and its latency
 * are held to, inherited, its own or not counted at all, what that target would
 * have meant, and who hears when a budget is going too fast. Opened as
 * "Edit SLO" on the SLO page and on the service page's Detail tab.
 *
 * `alerts` is `useAlerts()`'s answer; the drawer saves through its actions and
 * hands `onSaved(text, undo)` the toast. The draft is taken once, as it opens:
 * a change made elsewhere meanwhile does not pull the form from under anyone.
 * `at` 'alerts' opens it on the burn-rate alerts, for a chart's Create Alert.
 */
export default function SloDrawer({ service, endpoint, alerts, at, onClose, onSaved }) {
  const { slos, sloTargets, receiverGroups, lookups, actions } = alerts
  const [slo] = useState(() => slos.find(s => s.service === service && s.endpoint === endpoint) ?? null)
  const [initial] = useState(() => sloDraftOf(slo ?? { service, endpoint }, serviceTargetFor(service, { sloTargets })))
  const [draft, setDraft] = useState(initial)
  const [attempted, setAttempted] = useState(false)
  const [left, setLeft] = useState(() => new Set())
  const [asking, setAsking] = useState(null)
  const entry = useMemo(() => findEndpoint(service, endpoint), [service, endpoint])

  // After ConfigDrawer has brought focus in, past the targets to the switch.
  useEffect(() => {
    if (at !== 'alerts') return
    const toggle = document.getElementById('ae-field-alerts')
    toggle?.closest('section')?.scrollIntoView({ block: 'start' })
    toggle?.focus({ preventScroll: true })
  }, [at])

  const issues = sloIssues(draft)
  const problems = Object.fromEntries(issues.filter(i => attempted || left.has(i.field)).map(i => [i.field, i.message]))
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const set = patch => setDraft(d => ({ ...d, ...patch }))
  const setObjective = objective => patch => setDraft(d => ({ ...d, [objective]: { ...d[objective], ...patch } }))
  const leave = field => setLeft(s => (s.has(field) ? s : new Set(s).add(field)))

  const close = () => (dirty ? setAsking('discard') : onClose())
  const remove = () => {
    const undo = actions.removeSlo(slo.id)
    onClose()
    if (undo) onSaved(`Removed the own targets of ${endpoint}.`, undo)
  }
  const save = () => {
    setAttempted(true)
    if (issues.length) { focusFirstIssue(issues, {}); return }
    if (!dirty) { onClose(); return }
    const next = sloOf(draft)
    // Everything inherited and nobody to tell: an endpoint without an SLO.
    if (!next) { if (slo) remove(); else onClose(); return }
    const { undo } = actions.saveSlo(next)
    onClose()
    onSaved(`Saved the SLO for ${endpoint}.`, undo)
  }

  const { inherited } = initial
  const fromService = inherited.error.from === 'service' || inherited.latency.from === 'service'
  const footer = (
    <>
      {slo && <button type="button" className="hbtn cfg-delete" onClick={() => setAsking('remove')}><Trash2 aria-hidden="true" />Remove own targets</button>}
      <span className="cfg-foot-note" role="status">{attempted && issues.length ? `${issues.length} to finish` : ''}</span>
      <button type="button" className="hbtn" onClick={close}>Cancel</button>
      <button type="button" className="hbtn primary" aria-disabled={issues.length > 0 || undefined} onClick={save}>Save SLO</button>
    </>
  )

  return (
    <>
      <ConfigDrawer title={`SLO for ${endpoint}`} onClose={close} footer={footer} className="slo-drawer">
        <div className="slo-lead">
          <p className="slo-lead-service mono">{service}</p>
          <p className="ae-hint">How many requests may fail or be slow over a rolling 28 days. Changing a target re-counts the history with it.</p>
        </div>
        {['error', 'latency'].map(o => (
          <Objective key={o} objective={o} draft={draft} entry={entry} problems={problems} onChange={setObjective(o)} onLeave={leave} />
        ))}
        <section className="slo-block" aria-label="Burn-rate alerts">
          <div className="slo-block-head">
            <h3 className="slo-block-title">Burn-rate alerts</h3>
            <label className="tw-toggle">
              <input id="ae-field-alerts" type="checkbox" aria-label="Burn-rate alerts" checked={draft.alertsEnabled} onChange={e => set({ alertsEnabled: e.target.checked })} />
              <span className="tw-toggle-track" aria-hidden="true"><span className="tw-toggle-knob" /></span>
              <span aria-hidden="true">{draft.alertsEnabled ? 'On' : 'Off'}</span>
            </label>
          </div>
          <p className="ae-hint">
            They fire on how fast the budget is being spent, so one bad minute wakes nobody.{' '}
            <a className="alr-link slo-learn" href={WORKBOOK} target="_blank" rel="noreferrer">How burn-rate alerts work<ExternalLink aria-hidden="true" /></a>
          </p>
          {/* Said as soon as it is so, not on Save: it is about what is chosen
              above, which is still on screen. */}
          {draft.alertsEnabled && issues.filter(i => i.field === 'alerts').map(i => <span key={i.field} className="ae-field-problem" role="status">{i.message}</span>)}
          {draft.alertsEnabled && BURNS.map(b => (
            <div key={b.speed} className="slo-receivers" role="group" aria-label={SPEEDS[b.speed].title}>
              <h4 className="slo-receivers-title">{SPEEDS[b.speed].title}</h4>
              <p className="ae-hint">{SPEEDS[b.speed].when.replace('{factor}', b.factor)}</p>
              {cannotFire(draft, b).map(text => <p key={text} className="ae-hint warn">{text}</p>)}
              <NotifySection
                draft={draft[b.speed]}
                onDraft={next => set({ [b.speed]: next })}
                receiverGroups={receiverGroups}
                lookups={lookups}
                problems={problems}
                scope={`${b.speed}-`}
                grouping={false}
              />
            </div>
          ))}
        </section>
      </ConfigDrawer>
      {asking && (
        <div className="cfg-dialog-layer">
          {asking === 'discard' ? (
            <LeaveDialog title="Discard the changes to this SLO?" body="Nothing you changed here has been saved." onStay={() => setAsking(null)} onLeave={onClose} />
          ) : (
            <LeaveDialog
              title={`Remove the SLO for ${endpoint}?`}
              body={`It goes back to ${fromService ? `${service}'s default` : 'the default for all services'}: ${bothTargetsText(inherited)}.${slo.alertsEnabled ? ' Its burn-rate alerts stop.' : ''}`}
              stay="Keep it"
              go="Remove"
              onStay={() => setAsking(null)}
              onLeave={remove}
            />
          )}
        </div>
      )}
    </>
  )
}
