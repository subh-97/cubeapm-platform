import { Plus, Trash2 } from 'lucide-react'
import ExSelect from '@/components/explore/ExSelect'
import { statusColor } from '@/utils/status'
import { SEVERITIES, sortedSteps } from '@/utils/dashboards/model'
import DashDrawer from './DashDrawer'

const severityOptions = SEVERITIES.map(s => ({ value: s.value, label: s.label }))

function SeveritySelect({ value, onChange, label, allowNone = false }) {
  const options = allowNone ? [{ value: '', label: 'No colour' }, ...severityOptions] : severityOptions
  return (
    <span className="dbd-sev">
      <span className="dbd-sev-dot" style={{ background: value ? statusColor(value) : 'transparent' }} aria-hidden="true" />
      <ExSelect value={value ?? ''} options={options} onChange={onChange} ariaLabel={label} width={120} />
    </span>
  )
}

/**
 * Thresholds (study §15): the value takes the colour of the highest threshold
 * it reaches. A threshold is a number and a SEVERITY, which status.js turns
 * into the platform's one red, amber, green or blue (CLAUDE.md rule 1) —
 * production lets it be any hex. Rows keep the order they were typed in while
 * the drawer is open and are read high to low; the base row, below them all,
 * is the theme's text colour.
 */
export function ThresholdsDrawer({ title, thresholds, unitHint, onChange, onClose }) {
  const steps = thresholds?.steps ?? []
  const set = next => onChange(next.length ? { steps: next } : null)
  const add = () => {
    const top = sortedSteps(steps)[0]
    set([{ value: top ? Number((top.value * 1.5 || 1).toPrecision(3)) : 1, status: top ? 'critical' : 'warning' }, ...steps])
  }
  return (
    <DashDrawer
      title={`Thresholds${title ? ` · ${title}` : ''}`}
      description={`The value shows in the colour of the highest threshold it reaches${unitHint ? ` (${unitHint})` : ''}. Colours are the platform's severities, so a red here means what red means everywhere else.`}
      onClose={onClose}
      onClear={steps.length ? () => set([]) : undefined}
    >
      <button type="button" className="hbtn primary small" onClick={add} data-autofocus=""><Plus aria-hidden="true" />Add threshold</button>
      <ul className="dbd-steps">
        {steps.map((s, i) => (
          <li key={i}>
            <SeveritySelect value={s.status} label={`Threshold ${i + 1} severity`} onChange={status => set(steps.map((x, j) => (j === i ? { ...x, status } : x)))} />
            <span className="dbd-steps-op" aria-hidden="true">≥</span>
            <input
              type="number"
              step="any"
              className="dbp-input num"
              aria-label={`Threshold ${i + 1} value`}
              value={s.value}
              onChange={e => set(steps.map((x, j) => (j === i ? { ...x, value: e.target.value === '' ? '' : Number(e.target.value) } : x)))}
            />
            <button type="button" className="dbp-icon-btn danger" aria-label={`Remove threshold ${i + 1}`} title="Remove" onClick={() => set(steps.filter((_, j) => j !== i))}><Trash2 aria-hidden="true" /></button>
          </li>
        ))}
        <li className="base">
          <span className="dbd-sev"><span className="dbd-sev-dot base" aria-hidden="true" />Base</span>
          <span className="dbp-muted">Below every threshold: no colour</span>
        </li>
      </ul>
    </DashDrawer>
  )
}

/**
 * Value Mappings (study §15): show a matching value as text and/or in a
 * severity. The first match wins and its severity beats the thresholds; a
 * range includes both ends, and an empty end is unbounded.
 */
export function MappingsDrawer({ title, mappings, onChange, onClose }) {
  const list = mappings ?? []
  const set = next => onChange(next.length ? next : null)
  const patch = (i, p) => set(list.map((m, j) => (j === i ? { ...m, ...p } : m)))
  return (
    <DashDrawer
      title={`Value mappings${title ? ` · ${title}` : ''}`}
      description="Show matching values as text and/or in a colour. The first matching mapping is used, and its colour overrides thresholds. A range includes both ends; leave an end empty to leave it open."
      onClose={onClose}
      onClear={list.length ? () => set([]) : undefined}
      width={620}
    >
      <button type="button" className="hbtn primary small" data-autofocus="" onClick={() => set([...list, { kind: 'value', value: '', from: '', to: '', text: '', status: '' }])}><Plus aria-hidden="true" />Add mapping</button>
      <ul className="dbd-maps">
        {list.map((m, i) => (
          <li key={i}>
            <ExSelect value={m.kind} options={[{ value: 'value', label: 'Value' }, { value: 'range', label: 'Range' }]} onChange={kind => patch(i, { kind })} ariaLabel={`Mapping ${i + 1} kind`} width={92} />
            {m.kind === 'range' ? (
              <>
                <input className="dbp-input num" type="number" step="any" placeholder="From" aria-label={`Mapping ${i + 1} from`} value={m.from} onChange={e => patch(i, { from: e.target.value })} />
                <input className="dbp-input num" type="number" step="any" placeholder="To" aria-label={`Mapping ${i + 1} to`} value={m.to} onChange={e => patch(i, { to: e.target.value })} />
              </>
            ) : (
              <input className="dbp-input num" type="number" step="any" placeholder="Value" aria-label={`Mapping ${i + 1} value`} value={m.value} onChange={e => patch(i, { value: e.target.value })} />
            )}
            <input className="dbp-input" placeholder="Show as text" aria-label={`Mapping ${i + 1} text`} value={m.text} onChange={e => patch(i, { text: e.target.value })} />
            <SeveritySelect allowNone value={m.status} label={`Mapping ${i + 1} colour`} onChange={status => patch(i, { status })} />
            <button type="button" className="dbp-icon-btn danger" aria-label={`Remove mapping ${i + 1}`} title="Remove" onClick={() => set(list.filter((_, j) => j !== i))}><Trash2 aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
    </DashDrawer>
  )
}
