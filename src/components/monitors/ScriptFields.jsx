import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { SCRIPT_EVERY } from '@/data/monitors'
import { ACTIONS, everyText } from '@/utils/monitors/script'
import { draftStep, looksSecret, movedStep } from '@/utils/monitors/form'
import { radioGroupKeyDown } from '@/components/alerts/shared/alertShared'

// A step's row is found again by its key once React has drawn it where it went.
const focusIn = (key, selector) => requestAnimationFrame(() => {
  const row = document.querySelector(`[data-step="${key}"]`)
  const wanted = [...(row?.querySelectorAll(selector) ?? [])].find(el => !el.disabled)
  wanted?.focus()
})

/**
 * A script, as rows a person can read back: what to do, to what, and with which
 * text. The first step always opens the page, so it cannot be moved or
 * removed. A row is `{ key, action, target, value, secret }` (form.js);
 * `problems` is keyed by the row's place, as `validateMonitor` names them, and
 * `onLeave(key)` says focus has left a whole row.
 */
export default function ScriptFields({ steps, every, problems, onChange, onEvery, onLeave }) {
  const patch = (key, change) => onChange(steps.map(s => (s.key === key ? { ...s, ...change } : s)))
  // A password's field is the one whose text should not be on screen, so it
  // starts hidden; whoever wants to read it can untick the box.
  const retarget = (s, target) => patch(s.key, { target, ...(s.action === 'type' && looksSecret(target) && !looksSecret(s.target) ? { secret: true } : null) })
  const add = () => {
    const step = draftStep()
    onChange([...steps, step])
    focusIn(step.key, 'select')
  }
  const move = (i, by) => {
    onChange(movedStep(steps, i, by))
    // The same arrow, or the other one at an end of the list.
    focusIn(steps[i].key, by < 0 ? '[data-move="up"], [data-move="down"]' : '[data-move="down"], [data-move="up"]')
  }
  const remove = (i) => {
    onChange(steps.filter((_, k) => k !== i))
    requestAnimationFrame(() => document.getElementById('mon-add-step')?.focus())
  }

  return (
    <>
      <div className="ae-field">
        <span className="ae-label" id="mon-steps-label">Steps</span>
        <p className="ae-hint" id="mon-steps-hint">A real browser does these in order. The run stops at the first step that fails.</p>
        <ol className="mon-edit-steps" aria-labelledby="mon-steps-label" aria-describedby="mon-steps-hint">
          {steps.map((s, i) => {
            const { target, value, example } = ACTIONS[s.action]
            const problem = problems[`step-${i}`]
            const problemId = `mon-step-${s.key}-problem`
            const said = { 'aria-invalid': problem ? true : undefined, 'aria-describedby': problem ? problemId : undefined }
            const n = i + 1
            return (
              <li
                key={s.key}
                id={`ae-field-step-${i}`}
                data-step={s.key}
                className="mon-edit-step"
                onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onLeave(s.key) }}
              >
                <span className="mon-edit-n" aria-hidden="true">{n}</span>
                <div className="mon-edit-fields">
                  <div className="ae-tag-row">
                    <select
                      className="ae-input mon-edit-action"
                      aria-label={`Step ${n}, what to do`}
                      value={s.action}
                      disabled={i === 0}
                      title={i === 0 ? 'A script starts by opening a page' : undefined}
                      onChange={e => patch(s.key, { action: e.target.value })}
                    >
                      {Object.entries(ACTIONS).map(([id, a]) => <option key={id} value={id}>{a.label}</option>)}
                    </select>
                    <input
                      className={`ae-input mon-edit-target${problem ? ' invalid' : ''}`}
                      aria-label={`Step ${n}, ${target.toLowerCase()}`}
                      placeholder={`${target}, such as ${example}`}
                      value={s.target}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={e => retarget(s, e.target.value)}
                      {...said}
                    />
                    {value && (
                      <>
                        <input
                          className={`ae-input mon-edit-value${problem ? ' invalid' : ''}`}
                          type={s.secret ? 'password' : 'text'}
                          aria-label={`Step ${n}, ${value.toLowerCase()} to type`}
                          placeholder={value}
                          value={s.value}
                          spellCheck={false}
                          autoComplete="off"
                          onChange={e => patch(s.key, { value: e.target.value })}
                          {...said}
                        />
                        <label className="ae-check" title="Keep this text off the monitor's own page">
                          <input type="checkbox" checked={s.secret} onChange={e => patch(s.key, { secret: e.target.checked })} />Hide text
                        </label>
                      </>
                    )}
                  </div>
                  {problem && <span id={problemId} className="ae-field-problem">{problem}</span>}
                </div>
                {i > 0 && (
                  <span className="mon-edit-tools">
                    <button type="button" className="hbtn small icon-only" data-move="up" disabled={i === 1} title="Move up" aria-label={`Move step ${n} up`} onClick={() => move(i, -1)}><ArrowUp aria-hidden="true" /></button>
                    <button type="button" className="hbtn small icon-only" data-move="down" disabled={i === steps.length - 1} title="Move down" aria-label={`Move step ${n} down`} onClick={() => move(i, 1)}><ArrowDown aria-hidden="true" /></button>
                    <button type="button" className="hbtn small icon-only" title="Remove" aria-label={`Remove step ${n}`} onClick={() => remove(i)}><X aria-hidden="true" /></button>
                  </span>
                )}
              </li>
            )
          })}
        </ol>
        <button type="button" className="ae-link" id="mon-add-step" onClick={add}><Plus aria-hidden="true" />Add step</button>
      </div>
      <div className="ae-field">
        <span className="ae-label" id="mon-every-label">Run it</span>
        <div className="seg-toggle mon-seg" role="radiogroup" aria-labelledby="mon-every-label" onKeyDown={radioGroupKeyDown}>
          {SCRIPT_EVERY.map(sec => (
            <button
              key={sec} type="button" role="radio" aria-checked={every === sec} tabIndex={every === sec ? 0 : -1}
              className={`seg${every === sec ? ' active' : ''}`} onClick={() => onEvery(sec)}
            >
              {everyText(sec).replace(/^e/, 'E')}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
