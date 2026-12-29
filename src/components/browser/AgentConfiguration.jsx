import { useEffect, useId, useRef, useState } from 'react'
import { REPLAY_LOG_LEVELS, REPLAY_STORAGE, replayConfigFor } from '@/data/replayConfig'
import { RETENTION_LIMITS, draftOf, isChanged, problemsOf, recordedText, settingsOf } from './agentConfig'
import './agent-configuration.css'

const LEVEL_LABEL = { debug: 'Debug and up', info: 'Info and up', warn: 'Warnings and errors', error: 'Errors only' }

/**
 * The Browser settings drawer's third tab: what the browser agent collects,
 * records and hides.
 *
 *   appId           the app the page is showing; apps, all of them ({ id, name,
 *                   origin })
 *   agentConfig     what has been saved, by app id: { [appId]: settings }, {}
 *                   until something is. `settings` is data/replayConfig.js's
 *                   shape, whole. App keeps it, because the drawer is unmounted
 *                   as it closes, and hands Session Replay its own app's
 *   setAgentConfig  its setter (a value or an updater)
 *   setToast(message)
 *   onUnsaved(is)   told whether the form holds changes nobody has saved, for the
 *                   drawer, which asks before a way out loses them
 *
 * An agent reads its settings as a session starts, so saving changes what new
 * sessions record and nothing that was recorded already. The tab says so, and
 * the player's Privacy tab goes on saying what its own session was made under.
 */
export default function AgentConfiguration({ appId, ...rest }) {
  // Another app is another form.
  return <AgentForm key={appId} appId={appId} {...rest} />
}

function AgentForm({ appId, apps = [], agentConfig, setAgentConfig, setToast, onUnsaved }) {
  const id = useId()
  const form = useRef(null)
  const saved = agentConfig?.[appId] ?? replayConfigFor(appId)
  const [draft, setDraft] = useState(() => draftOf(saved))
  const [attempted, setAttempted] = useState(false)
  // Fields that have been left: a half-typed number is not a mistake yet.
  const [left, setLeft] = useState(() => new Set())

  const unsaved = isChanged(draft, saved)
  useEffect(() => {
    onUnsaved?.(unsaved)
    return () => onUnsaved?.(false)
  }, [unsaved, onUnsaved])

  const problems = problemsOf(draft)
  const problemOf = key => ((attempted || left.has(key)) && problems[key]) || ''
  const set = (key, value) => setDraft(d => ({ ...d, [key]: value }))
  const leave = key => () => setLeft(s => (s.has(key) ? s : new Set(s).add(key)))
  const appName = apps.find(a => a.id === appId)?.name ?? appId

  // Never greyed out: pressed too early it says what is wrong and goes there, as
  // the other tabs' forms do.
  const save = (e) => {
    e.preventDefault()
    setAttempted(true)
    if (Object.keys(problems).length) {
      const first = [...form.current.elements].find(el => problems[el.name])
      first?.focus()
      return
    }
    setAgentConfig(all => ({ ...all, [appId]: settingsOf(draft) }))
    setAttempted(false)
    setLeft(new Set())
    setToast?.('Agent configuration saved')
  }

  const field = (key, help) => ({
    id: `${id}-${key}`,
    name: key,
    value: draft[key],
    onChange: e => set(key, e.target.value),
    onBlur: leave(key),
    'aria-invalid': problemOf(key) ? true : undefined,
    'aria-describedby': [help && `${id}-${key}-help`, problemOf(key) && `${id}-${key}-problem`].filter(Boolean).join(' ') || undefined,
  })
  const number = (key, label, unit, help) => (
    <Field id={`${id}-${key}`} label={label} help={help} problem={problemOf(key)}>
      <div className="drawer-input-wrap agc-number">
        {/* Text, not type="number": a browser drops what it cannot read, and the
            form wants to say what is wrong with it. */}
        <input {...field(key, help)} inputMode="decimal" autoComplete="off" />
        <span className="drawer-suffix">{unit}</span>
      </div>
    </Field>
  )
  const toggle = (key, label, help) => (
    <div className="drawer-section">
      <label className="tw-toggle agc-toggle">
        <input
          type="checkbox"
          role="switch"
          name={key}
          checked={draft[key]}
          onChange={e => set(key, e.target.checked)}
          aria-describedby={`${id}-${key}-help`}
        />
        <span className="tw-toggle-track"><span className="tw-toggle-knob" /></span>
        {label}
      </label>
      <p className="drawer-description brw-set-help" id={`${id}-${key}-help`}>{help}</p>
    </div>
  )
  const selectors = (key, label, help) => (
    <Field id={`${id}-${key}`} label={label} help={help} problem={problemOf(key)}>
      <textarea {...field(key, help)} className="agc-selectors" rows={2} spellCheck={false} autoComplete="off" />
    </Field>
  )

  const rates = recordedText(draft)
  return (
    <form ref={form} className="agc" aria-label={`Agent configuration of ${appName}`} noValidate onSubmit={save}>
      <p className="drawer-description">
        What the browser agent collects from <span className="mono">{appName}</span>, and what it hides before anything
        leaves the browser. Changes apply to new sessions. Recordings already made stay as they are.
      </p>

      <Group title="Sessions">
        {number('sessionSampleRate', 'Session sample rate', '%', 'Percent of sessions to collect. 0 is off, 100 is every session.')}
        {number('replaySampleRate', 'Replay sample rate', '%', 'Percent of collected sessions to record as replays. 0 is off, 100 is every session.')}
        {number('errorReplaySampleRate', 'Replay sample rate for sessions with errors', '%', 'Percent of the other sessions to record from their first error on.')}
        <p className="agc-sum" role="status">{rates}</p>
        {toggle('logs', 'Logs', 'Keep the browser console’s output with the session.')}
        {draft.logs && (
          <Field id={`${id}-logLevel`} label="Log level">
            <select id={`${id}-logLevel`} name="logLevel" className="drawer-select" value={draft.logLevel} onChange={e => set('logLevel', e.target.value)}>
              {REPLAY_LOG_LEVELS.map(l => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
            </select>
          </Field>
        )}
      </Group>

      <Group title="Privacy">
        {toggle('maskFields', 'Mask form fields', 'What is typed into a field is replaced by bullets. Search boxes are kept.')}
        {toggle('maskAllText', 'Mask all text', 'Every text on the page is replaced as well, not only what is typed.')}
        {selectors('maskSelectors', 'Selectors to mask', 'Text in these parts is always hidden. One CSS selector to a line.')}
        {selectors('blockSelectors', 'Selectors to block', 'These parts are not recorded at all. Only an empty box shows where they were.')}
      </Group>

      <Group title="Storage">
        <div className="drawer-section">
          <div className="drawer-section-label">Where recordings are kept</div>
          <div className="agc-storage">
            <span className="mono">{REPLAY_STORAGE.location}</span>
            <span>{REPLAY_STORAGE.account}, {REPLAY_STORAGE.region}. The same storage as the rest of this CubeAPM.</span>
          </div>
        </div>
        {number('retentionDays', 'Keep recordings for', 'days', `From ${RETENTION_LIMITS.min} to ${RETENTION_LIMITS.max}. After that a recording is deleted.`)}
      </Group>

      <div className="agc-foot">
        <button type="submit" className="hbtn primary">Save</button>
      </div>
    </form>
  )
}

function Group({ title, children }) {
  const id = useId()
  return (
    <section className="agc-group" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {children}
    </section>
  )
}

function Field({ id, label, help, problem, children }) {
  return (
    <div className="drawer-section agc-field">
      <label className="drawer-section-label" htmlFor={id}>{label}</label>
      {children}
      {help && <p className="drawer-description brw-set-help" id={`${id}-help`}>{help}</p>}
      <p className="brw-set-error" id={`${id}-problem`} aria-live="polite">{problem}</p>
    </div>
  )
}
