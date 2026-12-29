import { Fragment, useEffect, useMemo, useState } from 'react'
import ConfigDrawer from '@/components/alerts/config/ConfigDrawer'
import { focusFirstIssue } from '@/components/alerts/config/focusIssue'
import LeaveDialog from '@/components/alerts/shared/LeaveDialog'
import ExSelect from '@/components/explore/ExSelect'
import { endpointsOf } from '@/data/endpoints'
import { services } from '@/data/services'
import { ownTargetsText } from '@/utils/slo/sloFormat'
import { rowSide, rowsDiffer, targetIssues, targetRowsOf, targetsOf, tickSide } from '@/utils/slo/targetDrafts'
import { GLOBAL_TARGET, targetFor } from '@/utils/slo/targets'
import NumberBox from './NumberBox'
import '@/components/alerts/config/alerts-config.css'
import './slo.css'

const SERVICE_IDS = services.map(s => s.id)
const DOWNTIME = `${GLOBAL_TARGET}-downtimeBudget`
const nameOf = id => (id === GLOBAL_TARGET ? 'All services' : id)

// The three boxes of a row, and the tick each answers to.
const BOXES = [
  { key: 'errorBudget', counted: 'errorCounted', unit: '%', label: 'error budget' },
  { key: 'slowThreshold', counted: 'slowCounted', unit: 'ms', label: 'latency, slower than' },
  { key: 'slowBudget', counted: 'slowCounted', unit: '%', label: 'latency budget' },
]
// What a side says of a service that has nothing left to inherit, until its
// boxes say it for themselves.
const ORPHANED = [
  { objective: 'error', counted: 'errorCounted', text: 'Errors: not counted, from All services. Enter a budget to count them for this service.' },
  { objective: 'latency', counted: 'slowCounted', text: 'Latency: not counted, from All services. Enter both numbers to count it for this service.' },
]

/**
 * The Default targets drawer (docs/slo/DESIGN.md 3.4): what an endpoint without
 * a target of its own is held to, for all services and for each. Production has
 * a Save on each of four cards and says nothing of what a blank inherits; here
 * the form is one, saved and undone at once, and an empty box shows the figure
 * it stands for.
 *
 * `focusOn` is the box to open on (`payment-service-errorBudget`). `onSave`
 * takes the whole list, and the list the form opened with, so that a target
 * nobody touched here keeps what another tab made of it; it gives back its undo,
 * or null when nothing changed.
 * An endpoint's own target opens in its own drawer, through `onEndpoint`.
 */
export default function SloTargetsDrawer({ config, focusOn, onSave, onSaved, onEndpoint, onClose }) {
  const [initial] = useState(() => targetRowsOf(config.sloTargets, SERVICE_IDS))
  const [rows, setRows] = useState(initial)
  const [attempted, setAttempted] = useState(false)
  // Boxes that have been left: a half-typed number is not a mistake yet.
  const [left, setLeft] = useState(() => new Set())
  const [asking, setAsking] = useState(null)

  // After ConfigDrawer has brought focus in, to the box that was asked for, or
  // to its row's tick when that side is not counted and the box is off.
  useEffect(() => {
    const box = document.getElementById(`ae-field-${focusOn ?? `${GLOBAL_TARGET}-errorBudget`}`)
    const target = box?.disabled ? box.closest('tr')?.querySelector('input:not(:disabled)') : box
    target?.focus()
    if (target === box) box?.select()
  }, [focusOn])

  const issues = targetIssues(rows)
  const problems = Object.fromEntries(issues.filter(i => attempted || left.has(i.field)).map(i => [i.field, i.message]))
  const dirty = rowsDiffer(rows, initial)
  const set = (id, patch) => setRows(all => all.map(r => (r.id === id ? { ...r, ...patch } : r)))
  const leave = field => () => setLeft(s => (s.has(field) ? s : new Set(s).add(field)))

  // Anything that would lose an edit asks first, and then does it.
  const guard = act => () => (dirty ? setAsking(() => act) : act())
  const close = guard(onClose)
  const save = () => {
    setAttempted(true)
    if (issues.length) { focusFirstIssue(issues, {}); return }
    const undo = onSave(targetsOf(rows), targetsOf(initial))
    onClose()
    if (undo) onSaved('Saved the default targets.', undo)
  }

  const [global] = rows
  const own = useMemo(() => config.slos.map(s => ({ slo: s, text: ownTargetsText(targetFor(s.service, s.endpoint, config)) })), [config])
  const pickable = useMemo(() => {
    const has = new Set(config.slos.map(s => `${s.service} ${s.endpoint}`))
    return SERVICE_IDS.flatMap(id => endpointsOf(id).map(e => ({ value: `${id} ${e.endpoint}`, label: e.endpoint, description: id }))).filter(o => !has.has(o.value))
  }, [config.slos])

  const box = (r, b) => {
    const field = `${r.id}-${b.key}`
    return (
      <NumberBox
        field={field}
        label={`${nameOf(r.id)}: ${b.label}`}
        unit={b.unit}
        value={r[b.key]}
        onChange={v => set(r.id, { [b.key]: v })}
        onLeave={leave(field)}
        disabled={b.counted ? !r[b.counted] : false}
        placeholder={r.id === GLOBAL_TARGET || (b.counted && !global[b.counted]) ? undefined : global[b.key]}
        problem={problems[field]}
        problemId={`${field}-problem`}
      />
    )
  }
  const orphanedOf = r => ORPHANED.filter(o => rowSide(rows, r, o.objective).orphaned
    && !BOXES.some(b => b.counted === o.counted && problems[`${r.id}-${b.key}`]))
  const counted = (r, objective, what) => {
    const { ticked } = rowSide(rows, r, objective)
    const said = orphanedOf(r).some(o => o.objective === objective)
    return (
      <input
        type="checkbox"
        className="slo-tick"
        aria-label={`Count ${nameOf(r.id)}'s ${what}`}
        aria-describedby={said ? `${r.id}-${objective}-orphaned` : undefined}
        checked={ticked}
        onChange={e => set(r.id, tickSide(rows, r, objective, e.target.checked))}
      />
    )
  }

  const footer = (
    <>
      <span className="cfg-foot-note" role="status">{attempted && issues.length ? `${issues.length} to finish` : ''}</span>
      <button type="button" className="hbtn" onClick={close}>Cancel</button>
      <button type="button" className="hbtn primary" aria-disabled={issues.length > 0 || undefined} onClick={save}>Save targets</button>
    </>
  )

  return (
    <>
      <ConfigDrawer title="Default targets" onClose={close} footer={footer} className="slo-targets-drawer">
        <p className="ae-hint">
          An endpoint uses its own target when it has one, then its service&apos;s, then the one for all services. Leave a field blank to inherit it. Changing a target re-counts the history with it.
        </p>
        <div className="slo-grid-scroll">
          <table className="slo-grid">
            <thead>
              <tr>
                <th rowSpan={2} scope="col">Applies to</th>
                <th colSpan={2} scope="colgroup">Errors</th>
                <th colSpan={3} scope="colgroup">Latency</th>
              </tr>
              <tr>
                <th scope="col">Counted</th><th scope="col">Budget</th>
                <th scope="col">Counted</th><th scope="col">Slower than</th><th scope="col">Budget</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const wrong = BOXES.map(b => `${r.id}-${b.key}`).filter(f => problems[f])
                const orphaned = orphanedOf(r)
                return (
                  <Fragment key={r.id}>
                    <tr className={wrong.length ? 'has-problem' : undefined}>
                      <th scope="row" className={r.id === GLOBAL_TARGET ? undefined : 'mono'}>{nameOf(r.id)}</th>
                      <td>{counted(r, 'error', 'errors')}</td>
                      <td>{box(r, BOXES[0])}</td>
                      <td>{counted(r, 'latency', 'latency')}</td>
                      <td>{box(r, BOXES[1])}</td>
                      <td>{box(r, BOXES[2])}</td>
                    </tr>
                    {orphaned.length > 0 && (
                      <tr className="slo-grid-under">
                        <td colSpan={6}>
                          {orphaned.map(o => <span key={o.objective} id={`${r.id}-${o.objective}-orphaned`} className="ae-hint">{o.text}</span>)}
                        </td>
                      </tr>
                    )}
                    {wrong.length > 0 && (
                      <tr className="slo-grid-under">
                        <td colSpan={6}>
                          {wrong.map(f => (
                            <span key={f} id={`${f}-problem`} className="ae-field-problem">
                              {wrong.length > 1 && `${BOXES.find(b => f.endsWith(b.key)).label.replace(/^./, c => c.toUpperCase())}: `}{problems[f]}
                            </span>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="ae-field slo-downtime">
          <label className="ae-label" htmlFor={`ae-field-${DOWNTIME}`}>CubeAPM&apos;s own downtime</label>
          <span className="slo-inline">
            {box(global, { key: 'downtimeBudget', unit: '%', label: "CubeAPM's own downtime" })}
            <span className="ae-hint">How much of the time CubeAPM itself may be down.</span>
          </span>
          {problems[DOWNTIME] && <span id={`${DOWNTIME}-problem`} className="ae-field-problem">{problems[DOWNTIME]}</span>}
        </div>

        <section className="slo-own" aria-labelledby="slo-own-title">
          <h3 id="slo-own-title" className="slo-block-title">Endpoints with their own target</h3>
          {own.length > 0 && (
            <ul className="slo-own-list">
              {own.map(({ slo, text }) => (
                <li key={slo.id}>
                  <span className="slo-own-name">
                    <span className="mono">{slo.endpoint}</span>
                    <span className="slo-note">{slo.service} · {text}</span>
                  </span>
                  <button type="button" className="hbtn small" aria-label={`Edit SLO for ${slo.endpoint} on ${slo.service}`} onClick={guard(() => onEndpoint(slo.service, slo.endpoint))}>Edit SLO</button>
                </li>
              ))}
            </ul>
          )}
          <div className="ae-field">
            <span className="ae-label" aria-hidden="true">Set a target</span>
            <ExSelect
              value={null}
              options={pickable}
              searchable
              placeholder="Choose an endpoint…"
              ariaLabel="Set a target on another endpoint"
              width={320}
              onChange={(value) => {
                const at = value.indexOf(' ')
                guard(() => onEndpoint(value.slice(0, at), value.slice(at + 1)))()
              }}
            />
          </div>
        </section>
      </ConfigDrawer>
      {asking && (
        <div className="cfg-dialog-layer">
          <LeaveDialog title="Discard the changes to the default targets?" body="Nothing you changed here has been saved." onStay={() => setAsking(null)} onLeave={asking} />
        </div>
      )}
    </>
  )
}
