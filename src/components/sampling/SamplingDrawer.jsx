import { useMemo, useState } from 'react'
import ConfigDrawer from '@/components/alerts/config/ConfigDrawer'
import { focusFirstIssue } from '@/components/alerts/config/focusIssue'
import LeaveDialog from '@/components/alerts/shared/LeaveDialog'
import NumberBox from '@/components/slo/NumberBox'
import SloSegments from '@/components/slo/SloSegments'
import { samplingForWindow } from '@/data/sampling'
import { countProblem, formOf, settingsOf } from './samplingForm'
import { count, share } from './samplingText'
import '@/components/alerts/config/alerts-config.css'

const FIELD = 'sampling-count'
const KEEP = [{ value: 'dynamic', label: 'Dynamic' }, { value: 'fixed', label: 'Fixed number' }]

/**
 * Production's two sampling settings, which there are the collector's
 * configuration. Under them, what the choice would have kept of the range the
 * page is on, for every service: the setting is one for all of them.
 *
 *   onSave(settings) → its undo, or null when nothing changed
 */
export default function SamplingDrawer({ settings, win, rangeText, onSave, onSaved, onClose }) {
  const [initial] = useState(() => formOf(settings))
  const [form, setForm] = useState(initial)
  const [attempted, setAttempted] = useState(false)
  const [left, setLeft] = useState(false)
  const [asking, setAsking] = useState(false)

  const problem = countProblem(form)
  const shown = problem && (attempted || left) ? problem : null
  const next = settingsOf(form, settings)
  const dirty = next.disabled !== settings.disabled || next.errorCount !== settings.errorCount || !!problem
  const set = patch => setForm(f => ({ ...f, ...patch }))

  const now = useMemo(() => samplingForWindow(win, { settings }), [win, settings])
  const then = problem ? null : samplingForWindow(win, { settings: next })
  const estimate = [
    { label: 'Traces kept', of: r => `${count(r.kept)} (${share(r.kept, r.seen) || 'none'})` },
    { label: 'Failed requests kept', of: r => `${count(r.errorsKept)} of ${count(r.errors)}` },
  ]

  const close = () => (dirty ? setAsking(true) : onClose())
  const save = () => {
    setAttempted(true)
    if (problem) { focusFirstIssue([{ field: FIELD }], {}); return }
    const undo = onSave(next)
    onClose()
    if (undo) onSaved('Saved the sampling settings.', undo)
  }

  const footer = (
    <>
      <span className="cfg-foot-note" />
      <button type="button" className="hbtn" onClick={close}>Cancel</button>
      <button type="button" className="hbtn primary" aria-disabled={problem ? true : undefined} onClick={save}>Save settings</button>
    </>
  )

  return (
    <>
      <ConfigDrawer title="Sampling settings" onClose={close} footer={footer} className="smp-drawer">
        <div className="ae-field">
          <label className="tw-toggle smp-switch">
            <input type="checkbox" role="switch" checked={form.on} onChange={e => set({ on: e.target.checked })} aria-describedby="smp-on-hint" />
            <span className="tw-toggle-track" aria-hidden="true"><span className="tw-toggle-knob" /></span>
            Smart sampling
          </label>
          <p id="smp-on-hint" className="ae-hint">Off saves every trace. Rates, errors and latency are the same either way.</p>
          <code className="smp-key">collector.sampling.disable: {String(!form.on)}</code>
        </div>

        <fieldset className="ae-field smp-errors" disabled={!form.on} aria-label="Error traces kept per window">
          <span className="ae-label" aria-hidden="true">Error traces kept per window</span>
          <div className="smp-errors-row">
            <SloSegments label="How many are kept" options={KEEP} value={form.fixed ? 'fixed' : 'dynamic'} onChange={v => set({ fixed: v === 'fixed' })} />
            {form.fixed && (
              <NumberBox
                field={FIELD}
                label="Error traces of a type to keep every 5 minutes"
                unit="traces"
                value={form.count}
                onChange={v => set({ count: v })}
                onLeave={() => setLeft(true)}
                problem={shown}
                problemId={`${FIELD}-problem`}
                disabled={!form.on}
              />
            )}
          </div>
          {shown && <span id={`${FIELD}-problem`} className="ae-field-problem">{shown}</span>}
          <p className="ae-hint">
            {form.fixed
              ? 'Up to this many of each error type on an endpoint, every 5 minutes. The rest are dropped.'
              : 'All of them while there are few, fewer as they repeat, and never none. Counted for each error type on an endpoint, every 5 minutes.'}
          </p>
          <code className="smp-key">collector.sampling.error-count: {countProblem({ ...form, on: true }) ? '…' : form.fixed ? form.count.trim() : 0}</code>
        </fieldset>

        <section className="smp-estimate" aria-labelledby="smp-estimate-title">
          <h3 id="smp-estimate-title" className="smp-estimate-title">What it keeps</h3>
          <table>
            <thead>
              <tr><th scope="col">{rangeText}, all services</th><th scope="col">Now</th>{dirty && <th scope="col">With this</th>}</tr>
            </thead>
            <tbody>
              {estimate.map(row => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td>{row.of(now)}</td>
                  {dirty && <td className="smp-then">{then ? row.of(then) : '…'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="ae-hint">As if set all along. A change applies to new traces only.</p>
        </section>
      </ConfigDrawer>
      {asking && (
        <div className="cfg-dialog-layer">
          <LeaveDialog title="Discard the changes to the sampling settings?" body="Nothing you changed here has been saved." onStay={() => setAsking(false)} onLeave={onClose} />
        </div>
      )}
    </>
  )
}
