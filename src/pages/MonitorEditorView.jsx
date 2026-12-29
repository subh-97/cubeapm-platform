import { useCallback, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import PageBar from '@/components/layout/PageBar'
import { UndoMessage, undoNote } from '@/components/alerts/shared'
import { useLastKnown } from '@/components/alerts/shared/useLastKnown'
import { focusFirstIssue } from '@/components/alerts/config/focusIssue'
import AppLink from '@/components/shared/AppLink'
import { radioGroupKeyDown } from '@/components/alerts/shared/alertShared'
import HeaderFields from '@/components/monitors/HeaderFields'
import LocationFields from '@/components/monitors/LocationFields'
import MonitorNotFound from '@/components/monitors/MonitorNotFound'
import ScriptFields from '@/components/monitors/ScriptFields'
import { useAfterPress } from '@/components/monitors/useAfterPress'
import { useMonitorsAddress } from '@/components/monitors/useMonitorsAddress'
import { useAlerts } from '@/hooks/useAlerts'
import { useLeaveGuard } from '@/hooks/useLeaveGuard'
import { CHECK_SEC, sameDefinition } from '@/data/monitors'
import {
  acceptsText, blankDraft, draftFromMonitor, isDirty, monitorFromDraft, validateMonitor,
} from '@/utils/monitors/form'
import { monitorEditorSearch, parseMonitorEditorSearch } from '@/utils/monitorsUrl'
import { MONITORS_URL, MONITOR_NEW_URL, monitorEditUrl, monitorUrl } from '@/utils/route'
import '@/components/alerts/editor/alert-editor.css'
import '@/components/alerts/rule/alert-rule.css'
import '@/components/monitors/monitors.css'

const NAME_ID = 'mon-name'
const KINDS = [['address', 'One address'], ['script', 'A browser script']]

/**
 * The form that makes, copies or edits a monitor (docs/monitors/DESIGN.md 3.3).
 * What it copies is in the address (`?clone=20`), so a reload keeps the filled
 * form; an id that names nothing says so, where production opens an empty form
 * that would save a new monitor. Only on arrival: a form already open stays when
 * its monitor is deleted in another tab.
 */
export default function MonitorEditorView(props) {
  const { monitorId, goHome, setTimeRange } = props
  const location = useLocation()
  const navigate = useNavigate()
  const { cloneOf } = useMemo(() => parseMonitorEditorSearch(monitorId == null ? location.search : ''), [monitorId, location.search])
  useMonitorsAddress({
    path: monitorId == null ? MONITOR_NEW_URL : monitorEditUrl(monitorId),
    canonical: monitorEditorSearch({ cloneOf }),
    setTimeRange,
  })
  const { monitors, actions } = useAlerts()
  const asked = monitorId ?? (cloneOf || null)
  const source = useLastKnown(asked == null ? null : monitors.find(m => String(m.id) === String(asked)), asked)

  if (asked != null && !source) {
    return (
      <div className="mon-form-page">
        <PageBar showTime={false} showRefresh={false}>
          <AppLink href="/" onOpen={goHome}>CubeAPM</AppLink>
          <span className="sep">/</span>
          <AppLink href={MONITORS_URL} onOpen={() => navigate(MONITORS_URL)}>Monitors</AppLink>
          <span className="sep">/</span>
          <span className="current">Not found</span>
        </PageBar>
        <div className="svc-main"><MonitorNotFound id={asked} onBack={() => navigate(MONITORS_URL)} /></div>
      </div>
    )
  }
  // Keyed on what is copied: another `?clone=` is another form.
  return <MonitorForm key={cloneOf} {...props} source={source} clone={!!cloneOf} monitors={monitors} actions={actions} />
}

function MonitorForm({ goHome, setToast, source, clone, monitors, actions }) {
  const location = useLocation()
  const navigate = useNavigate()
  const before = clone ? null : source

  const rowId = useRef(0)
  const [first] = useState(() => {
    const d = source ? draftFromMonitor(source, { clone }) : blankDraft()
    return { ...d, headers: d.headers.map(h => ({ ...h, id: rowId.current++ })) }
  })
  const [draft, setDraft] = useState(first)
  const set = useCallback(patch => setDraft(d => ({ ...d, ...patch })), [])
  const groups = useMemo(() => [...new Set(monitors.map(m => m.group_name))].sort((a, b) => a.localeCompare(b)), [monitors])

  // ---- what is wrong, and when to say so ----

  // A field says what is wrong with it once it has been left with something in
  // it; pressing Save says all of it. An empty form does not open in red.
  const issues = useMemo(() => validateMonitor(draft), [draft])
  const [left, setLeft] = useState(() => new Set())
  const [tried, setTried] = useState(false)
  const afterPress = useAfterPress()
  const leftField = field => afterPress(() => setLeft(s => new Set(s).add(field)))
  const leaving = (field, value) => () => { if (String(value).trim()) leftField(field) }
  const problems = useMemo(() => {
    const spoken = (field) => {
      const [, list, at] = /^(header|step)-(\d+)$/.exec(field) ?? []
      return tried || left.has(list ? `row-${list === 'step' ? draft.steps[at]?.key : draft.headers[at]?.id}` : field)
    }
    return Object.fromEntries(issues.filter(p => spoken(p.field)).map(p => [p.field, p.message]))
  }, [issues, tried, left, draft.headers, draft.steps])

  // ---- leaving ----

  // The page the form was opened from is the one behind it in the history, so
  // it is gone back to, not gone on to. A form opened by its address has none,
  // and goes to the monitor it is about.
  const opener = location.state?.from ?? null
  const goBack = () => navigate(opener ?? (source ? monitorUrl(source.id) : MONITORS_URL), { replace: true })
  const dirty = useMemo(() => isDirty(draft, first), [draft, first])
  const { leave, finish, finished, dialog } = useLeaveGuard({
    dirty,
    title: 'Discard changes to this monitor?',
    body: 'Nothing you changed here has been saved. Leaving now loses it.',
    home: goBack,
  })
  const cancel = () => leave(goBack, { back: opener != null })

  const save = (e) => {
    e.preventDefault()
    if (finished()) return
    if (issues.length) {
      setTried(true)
      focusFirstIssue(issues, { nameId: NAME_ID })
      return
    }
    const done = actions.saveMonitor(monitorFromDraft(draft, before))
    if (!done) { setToast?.(`${before.name} was not saved. It has been deleted.`); return }
    const { monitor, undo } = done
    if (!before) setToast?.(`Created ${monitor.name}.`)
    else {
      const judged = !sameDefinition(before, monitor)
      setToast?.(
        <UndoMessage
          text={`Saved ${monitor.name}.${judged ? ' Checks from now on use the new settings.' : ''}`}
          onUndo={() => setToast?.(undoNote(undo()))}
        />,
      )
    }
    // On to the monitor in the form's place: Back from it should not reopen a
    // finished form. It takes over what is behind the form, for its own Back.
    const to = monitorUrl(monitor.id)
    finish(() => navigate(to, { replace: true, state: opener && { from: opener } }), { back: opener === to })
  }

  // ---- headers ----

  const patchHeader = (id, patch) => set({ headers: draft.headers.map(h => (h.id === id ? { ...h, ...patch } : h)) })
  const addHeader = () => {
    const at = draft.headers.length
    set({ headers: [...draft.headers, { id: rowId.current++, key: '', value: '' }] })
    requestAnimationFrame(() => document.querySelector(`#ae-field-header-${at} input`)?.focus())
  }
  const removeHeader = (id) => {
    set({ headers: draft.headers.filter(h => h.id !== id) })
    // The pressed button goes with its row; the way to add one stays.
    requestAnimationFrame(() => document.getElementById('mon-add-header')?.focus())
  }

  const title = !source ? 'New monitor' : `${clone ? 'Clone' : 'Edit'} ${source.name}`
  const accepts = acceptsText(draft.codes)
  const script = draft.kind === 'script'
  const field = (name, extra) => ({
    'aria-invalid': problems[name] ? true : undefined,
    'aria-describedby': [extra, problems[name] && `mon-${name}-problem`].filter(Boolean).join(' ') || undefined,
  })
  const problem = name => problems[name] && <span id={`mon-${name}-problem`} className="ae-field-problem">{problems[name]}</span>

  return (
    <div className="mon-form-page">
      <PageBar showTime={false} showRefresh={false}>
        <AppLink href="/" onOpen={() => leave(goHome)}>CubeAPM</AppLink>
        <span className="sep">/</span>
        <AppLink href={MONITORS_URL} onOpen={() => leave(() => navigate(MONITORS_URL))}>Monitors</AppLink>
        <span className="sep">/</span>
        {before && (
          <>
            <AppLink href={monitorUrl(before.id)} onOpen={() => leave(() => navigate(monitorUrl(before.id)), { back: opener === monitorUrl(before.id) })}>{before.name}</AppLink>
            <span className="sep">/</span>
          </>
        )}
        <span className="current">{before ? 'Edit' : title}</span>
      </PageBar>
      <div className="svc-main">
        <div className="alr-head mon-form-head">
          <h1 className="alr-head-name" title={title}>{title}</h1>
          <p className="alr-head-sentence">
            {script
              ? 'A real browser goes through the steps as a customer does, and the monitor is up while all of them pass.'
              : `The address is requested with GET every ${CHECK_SEC} seconds and judged on its status code.`}
          </p>
        </div>
        <form className="panel mon-form" onSubmit={save} noValidate>
          <div className="mon-form-fields">
            <div className="ae-field" id="ae-field-name">
              <label className="ae-label" htmlFor={NAME_ID}>Name</label>
              <input
                id={NAME_ID}
                className={`ae-input wide${problems.name ? ' invalid' : ''}`}
                value={draft.name}
                placeholder="Checkout page"
                autoComplete="off"
                autoFocus={!before}
                onChange={e => set({ name: e.target.value })}
                onBlur={leaving('name', draft.name)}
                {...field('name')}
              />
              {problem('name')}
            </div>
            <div className="ae-field" id="ae-field-group">
              <label className="ae-label" htmlFor="mon-group">Group</label>
              <input
                id="mon-group"
                className="ae-input wide"
                list="mon-groups"
                value={draft.group}
                placeholder="Default Group"
                autoComplete="off"
                aria-describedby="mon-group-hint"
                onChange={e => set({ group: e.target.value })}
              />
              <datalist id="mon-groups">{groups.map(g => <option key={g} value={g} />)}</datalist>
              <p className="ae-hint" id="mon-group-hint">Monitors in one group are listed together. Pick a group or type a new name.</p>
            </div>
            <div className="ae-field">
              <span className="ae-label" id="mon-kind-label">What to check</span>
              <div className="seg-toggle mon-seg" role="radiogroup" aria-labelledby="mon-kind-label" onKeyDown={radioGroupKeyDown}>
                {KINDS.map(([kind, label]) => (
                  <button
                    key={kind} type="button" role="radio" aria-checked={draft.kind === kind} tabIndex={draft.kind === kind ? 0 : -1}
                    className={`seg${draft.kind === kind ? ' active' : ''}`} onClick={() => set({ kind })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {script ? (
              <ScriptFields
                steps={draft.steps}
                every={draft.every}
                problems={problems}
                onChange={steps => set({ steps })}
                onEvery={every => set({ every })}
                onLeave={key => leftField(`row-${key}`)}
              />
            ) : (
              <>
                <div className="ae-field" id="ae-field-url">
                  <label className="ae-label" htmlFor="mon-url">Address</label>
                  <input
                    id="mon-url"
                    className={`ae-input wide mono${problems.url ? ' invalid' : ''}`}
                    type="url"
                    value={draft.url}
                    placeholder="https://shop.example.com/health"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={e => set({ url: e.target.value })}
                    onBlur={leaving('url', draft.url)}
                    {...field('url')}
                  />
                  {problem('url')}
                </div>
                <HeaderFields
                  rows={draft.headers}
                  problems={problems}
                  onChange={patchHeader}
                  onAdd={addHeader}
                  onRemove={removeHeader}
                  onLeave={id => leftField(`row-${id}`)}
                />
                <div className="ae-field" id="ae-field-codes">
                  <label className="ae-label" htmlFor="mon-codes">Success codes</label>
                  <input
                    id="mon-codes"
                    className={`ae-input mono${problems.codes ? ' invalid' : ''}`}
                    value={draft.codes}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={e => set({ codes: e.target.value })}
                    onBlur={leaving('codes', draft.codes)}
                    {...field('codes', 'mon-codes-hint mon-codes-accepts')}
                  />
                  <p className="ae-hint" id="mon-codes-hint">
                    A regular expression for the whole status code, such as <code>2..</code> or <code>200|201</code>.
                  </p>
                  {problem('codes')}
                  {accepts && <p className="ae-hint mon-accepts" id="mon-codes-accepts">{accepts}</p>}
                </div>
              </>
            )}
            <LocationFields chosen={draft.locations} script={script} problem={problems.locations} onChange={(locations) => { set({ locations }); leftField('locations') }} />
          </div>
          <div className="mon-form-foot">
            <button type="button" className="hbtn" onClick={cancel}>Cancel</button>
            <button type="submit" className="hbtn primary">{before ? 'Save changes' : 'Create monitor'}</button>
          </div>
        </form>
      </div>
      {dialog}
    </div>
  )
}
