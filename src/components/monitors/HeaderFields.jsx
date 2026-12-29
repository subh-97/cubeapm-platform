import { useState } from 'react'
import { Eye, EyeOff, Plus, X } from 'lucide-react'

/**
 * The headers a check sends, one row each (docs/monitors/DESIGN.md 3.3). A
 * value is often a key, so it is typed as a password is, with Show beside it,
 * and is drawn nowhere else in the app; production prints it on the list.
 *
 * A row is `{ id, key, value }`, the id the form's own, so a row keeps its
 * place in the page when one above it goes. `problems` is keyed by the row's
 * place, as `validateMonitor` names them; `onLeave(id)` says focus has left a
 * whole row, not one half of it.
 */
export default function HeaderFields({ rows, problems, onChange, onAdd, onRemove, onLeave }) {
  const [shown, setShown] = useState(() => new Set())
  const flip = id => setShown((s) => {
    const next = new Set(s)
    if (!next.delete(id)) next.add(id)
    return next
  })
  return (
    <div className="ae-field">
      <span className="ae-label" id="mon-headers-label">Headers</span>
      <div role="group" aria-labelledby="mon-headers-label" className="mon-headers">
        {rows.map((h, i) => {
          const problem = problems[`header-${i}`]
          const problemId = `mon-header-${h.id}-problem`
          const said = { 'aria-invalid': problem ? true : undefined, 'aria-describedby': problem ? problemId : undefined }
          const visible = shown.has(h.id)
          const name = h.key.trim() || `header ${i + 1}`
          return (
            <div
              key={h.id}
              id={`ae-field-header-${i}`}
              className="ae-tag-row mon-header-row"
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onLeave(h.id) }}
            >
              <input
                className={`ae-input mono${problem ? ' invalid' : ''}`}
                placeholder="Name"
                aria-label={`Header ${i + 1} name`}
                value={h.key}
                spellCheck={false}
                autoComplete="off"
                onChange={e => onChange(h.id, { key: e.target.value })}
                {...said}
              />
              <input
                className={`ae-input mono mon-header-value${problem ? ' invalid' : ''}`}
                type={visible ? 'text' : 'password'}
                placeholder="Value"
                aria-label={`Header ${i + 1} value`}
                value={h.value}
                spellCheck={false}
                autoComplete="off"
                onChange={e => onChange(h.id, { value: e.target.value })}
                {...said}
              />
              <button type="button" className="hbtn small" aria-label={`${visible ? 'Hide' : 'Show'} the value of ${name}`} onClick={() => flip(h.id)}>
                {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{visible ? 'Hide' : 'Show'}
              </button>
              <button type="button" className="hbtn small" aria-label={`Remove ${name}`} onClick={() => onRemove(h.id)}>
                <X aria-hidden="true" />Remove
              </button>
              {problem && <span id={problemId} className="ae-field-problem mon-header-problem">{problem}</span>}
            </div>
          )
        })}
        <button type="button" className="ae-link" id="mon-add-header" onClick={onAdd}><Plus aria-hidden="true" />Add header</button>
      </div>
    </div>
  )
}
