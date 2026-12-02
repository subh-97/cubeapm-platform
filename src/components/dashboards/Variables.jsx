import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import ExSelect from '@/components/explore/ExSelect'
import { metricLabelNames, metricLabelValues, logFieldNames, logFieldValues } from '@/utils/explore/api'
import { resolveRange } from '@/utils/timeRange'
import { initialValues } from '@/utils/dashboards/model'
import DashDrawer from './DashDrawer'

// Production's four sources (study §16). A variable's options are fetched for
// the window on screen, so a service that stopped reporting drops out.
export const VARIABLE_SOURCES = [
  { value: 'static', label: 'Static list' },
  { value: 'metric_label', label: 'Values of metric label' },
  { value: 'logs_field', label: 'Values of logs field' },
  { value: 'traces_field', label: 'Values of trace spans field' },
]

const valueText = v => (typeof v === 'string' ? v : String(v?.value ?? ''))

/** A variable's options for a window: a list of strings. */
export async function fetchVariableOptions(variable, range) {
  const source = variable?.source ?? 'metric_label'
  if (source === 'static') {
    return String(variable.staticOptions ?? (variable.options ?? []).join(',')).split(',').map(s => s.trim()).filter(Boolean)
  }
  const { start, end } = resolveRange(range)
  if (!variable.label) return []
  if (source === 'metric_label') {
    const match = variable.query?.trim() ? [variable.query.trim()] : []
    return (await metricLabelValues({ label: variable.label, match, start, end })).map(valueText).filter(Boolean)
  }
  const datasource = source === 'traces_field' ? 'traces' : 'vlogs'
  const rows = await logFieldValues({ datasource, field: variable.label, query: variable.query?.trim() || '*', start, end })
  return rows.map(valueText).filter(Boolean)
}

function useOptions(variable, range) {
  const [state, setState] = useState({ options: [], loading: false, error: null })
  const key = JSON.stringify([variable?.source, variable?.label, variable?.query, variable?.staticOptions, range])
  useEffect(() => {
    let live = true
    setState(s => ({ ...s, loading: true, error: null }))
    fetchVariableOptions(variable, range).then(
      options => { if (live) setState({ options, loading: false, error: null }) },
      err => { if (live) setState({ options: [], loading: false, error: String(err?.message ?? err) }) },
    )
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state
}

function VariablePicker({ variable, range, value, onChange }) {
  const { options, loading, error } = useOptions(variable, range)
  const id = `dbv-${variable.name}`
  return (
    <span className="dbd-var">
      <label htmlFor={id}>{variable.name}</label>
      <ExSelect
        id={id}
        value={variable.multi ? value : (value[0] ?? '')}
        options={options}
        multiple={!!variable.multi}
        searchable
        loading={loading}
        error={error}
        placeholder={variable.multi ? 'All' : 'Choose…'}
        onChange={v => onChange(variable.multi ? v : [v])}
        ariaLabel={`Variable ${variable.name}`}
        width={180}
      />
    </span>
  )
}

/**
 * The row of variable pickers above the grid, on the dashboard and in the
 * builder. `values` is { name: [selected] }; a variable never touched reads its
 * initial selection.
 */
export function VariableBar({ variables, values, onValues, range, children }) {
  if (!variables?.length && !children) return null
  return (
    <div className="dbd-vars" role="group" aria-label="Dashboard variables">
      {(variables ?? []).filter(v => v.name).map(v => (
        <VariablePicker
          key={v.name}
          variable={v}
          range={range}
          value={values[v.name] ?? initialValues(v)}
          onChange={next => onValues({ ...values, [v.name]: next })}
        />
      ))}
      {children}
    </div>
  )
}

const blankVariable = () => ({ name: '', label: '', source: 'metric_label', datasource: 'prometheus', query: '', staticOptions: '', multi: false, options: [], initialValue: { items: [], exclude: false } })

function LabelSelect({ variable, range, onChange }) {
  const [names, setNames] = useState({ list: [], loading: false })
  const source = variable.source
  const load = () => {
    const { start, end } = resolveRange(range)
    setNames(n => ({ ...n, loading: true }))
    const p = source === 'metric_label'
      ? metricLabelNames({ start, end })
      : logFieldNames({ datasource: source === 'traces_field' ? 'traces' : 'vlogs', start, end })
    p.then(list => setNames({ list: list.map(valueText).filter(n => n && n !== '__name__'), loading: false }), () => setNames({ list: [], loading: false }))
  }
  return (
    <ExSelect
      value={variable.label}
      options={names.list}
      onOpen={load}
      loading={names.loading}
      searchable
      placeholder={source === 'metric_label' ? 'Select label' : 'Select field'}
      onChange={label => onChange({ label })}
      ariaLabel={source === 'metric_label' ? 'Label' : 'Field'}
      width={220}
    />
  )
}

function VariableCard({ variable, index, range, onChange, onRemove, duplicate }) {
  const [checked, setChecked] = useState(null)
  const check = () => fetchVariableOptions(variable, range).then(setChecked, () => setChecked([]))
  const set = patch => { setChecked(null); onChange({ ...variable, ...patch }) }
  const nameId = `dbv-name-${index}`
  const bad = !/^[\w:.-]*$/.test(variable.name) ? 'Letters, digits, _ . : - only.' : duplicate ? 'Another variable has this name.' : null
  return (
    <fieldset className="dbd-var-card">
      <legend className="sr-only">Variable {index + 1}</legend>
      <div className="dbd-var-row">
        <span className="dbd-field">
          <label htmlFor={nameId}>Name</label>
          <input id={nameId} className="dbp-input" value={variable.name} placeholder="service" onChange={e => set({ name: e.target.value.trim() })} aria-invalid={!!bad} data-autofocus={index === 0 ? '' : undefined} />
          {bad && <span className="dbd-field-err">{bad}</span>}
        </span>
        <span className="dbd-field">
          <span className="dbd-field-lbl">Source of options</span>
          <ExSelect value={variable.source} options={VARIABLE_SOURCES} onChange={source => set({ source, label: '', datasource: source === 'metric_label' ? 'prometheus' : source === 'static' ? 'static' : source === 'traces_field' ? 'traces' : 'vlogs' })} ariaLabel="Source of options" width={220} />
        </span>
        <button type="button" className="hbtn small danger" onClick={onRemove}><Trash2 aria-hidden="true" />Remove</button>
      </div>
      {variable.source === 'static' ? (
        <span className="dbd-field">
          <label htmlFor={`${nameId}-opts`}>List of options</label>
          <textarea id={`${nameId}-opts`} className="dbp-input" rows={2} placeholder="Comma-separated values" value={variable.staticOptions ?? ''} onChange={e => set({ staticOptions: e.target.value })} />
        </span>
      ) : (
        <div className="dbd-var-row">
          <span className="dbd-field">
            <span className="dbd-field-lbl">{variable.source === 'metric_label' ? 'Label' : 'Field'}</span>
            <LabelSelect variable={variable} range={range} onChange={set} />
          </span>
          <span className="dbd-field grow">
            <label htmlFor={`${nameId}-q`}>Only values matching (optional)</label>
            <input id={`${nameId}-q`} className="dbp-input mono" value={variable.query ?? ''} placeholder={variable.source === 'metric_label' ? 'cube_apm_calls_total{env="UNSET"}' : 'service:payment'} onChange={e => set({ query: e.target.value })} />
          </span>
        </div>
      )}
      <div className="dbd-var-row">
        <button type="button" className="hbtn small" onClick={check} disabled={variable.source !== 'static' && !variable.label}>Check values</button>
        {checked && (
          <span className="dbd-chips" aria-live="polite">
            {checked.length ? checked.slice(0, 30).map(v => <span key={v} className="dbd-chip">{v}</span>) : <span className="dbp-muted">No values in this window</span>}
            {checked.length > 30 && <span className="dbp-muted">+{checked.length - 30} more</span>}
          </span>
        )}
      </div>
      <div className="dbd-var-row">
        <span className="dbd-field">
          <span className="dbd-field-lbl">Selection</span>
          <span className="seg-toggle" role="radiogroup" aria-label="Selection">
            {[[false, 'Single value'], [true, 'Multiple values']].map(([multi, label]) => (
              <button key={label} type="button" role="radio" aria-checked={!!variable.multi === multi} className={`seg${!!variable.multi === multi ? ' active' : ''}`} onClick={() => set({ multi })}>{label}</button>
            ))}
          </span>
        </span>
        <span className="dbd-field grow">
          <label htmlFor={`${nameId}-init`}>Initial selection</label>
          <input id={`${nameId}-init`} className="dbp-input" value={(variable.initialValue?.items ?? []).join(', ')} placeholder={variable.multi ? 'All' : 'The first option'} onChange={e => set({ initialValue: { items: e.target.value.split(',').map(s => s.trim()).filter(Boolean), exclude: false } })} />
        </span>
      </div>
      {variable.name && <p className="dbd-hint">Use <code>{`{{${variable.name}}}`}</code> in a query, or add it as a filter from a panel's editor.</p>}
    </fieldset>
  )
}

/** Manage Variables (study §16): a card per variable, edits applied live. */
export function VariablesDrawer({ variables, onChange, range, onClose }) {
  const list = variables.length ? variables : []
  const names = list.map(v => v.name)
  return (
    <DashDrawer
      title="Variables"
      description="Variables make one dashboard serve many cases. Write {{name}} in a query, or add it as a filter in a panel's editor, and whoever views the dashboard picks its value from the options here."
      onClose={onClose}
    >
      {list.map((v, i) => (
        <VariableCard
          key={i}
          index={i}
          variable={v}
          range={range}
          duplicate={!!v.name && names.indexOf(v.name) !== i}
          onChange={next => onChange(list.map((x, j) => (j === i ? next : x)))}
          onRemove={() => onChange(list.filter((_, j) => j !== i))}
        />
      ))}
      <button type="button" className="hbtn primary small" onClick={() => onChange([...list, blankVariable()])}><Plus aria-hidden="true" />Add variable</button>
    </DashDrawer>
  )
}
