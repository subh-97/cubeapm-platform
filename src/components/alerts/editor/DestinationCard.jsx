import { useEffect, useId, useRef, useState } from 'react'
import { Eye, EyeOff, RotateCw } from 'lucide-react'
import ExSelect from '@/components/explore/ExSelect'
import { RECEIVER_TYPES } from '@/utils/alerts/catalog'
import { destSummary, destinationProblem, newDestination } from '@/utils/alerts/editorDraft'
import './alert-editor.css'

const LABEL = Object.fromEntries(RECEIVER_TYPES.map(t => [t.type, t.label]))
// A header that carries a credential is masked, with Reveal, as the PagerDuty
// key is (R35): production shows them in clear text.
const SECRET_HEADER = /authorization|token|secret|api[-_]?key|password/i
const DOCS = slug => `https://docs.cubeapm.com/configure/alerting/${slug}?utm_source=cubeapm&utm_medium=in-app&utm_campaign=alerting-receiver`
const Docs = ({ slug }) => <a href={DOCS(slug)} target="_blank" rel="noreferrer">documentation</a>

// Production's "Refresh … list" links re-ask Slack or Jira for what changed.
// The prototype's lists are fixed, so the link re-reads them and says so.
function RefreshLink({ what, count, onRefreshed, disabled }) {
  return (
    <button type="button" className="ae-link" disabled={disabled} onClick={() => onRefreshed(`Up to date: ${count} ${what}.`)}>
      <RotateCw aria-hidden="true" />Refresh {what} list
    </button>
  )
}

// Production's non-blocking webhook warnings (reference §7.2): a URL that
// belongs to an integration with its own type here, said once and not blocking.
// PagerDuty's and Slack's carry production's "Connect with …" documentation link.
function webhookWarning(url) {
  if (/events\.pagerduty\.com/.test(url)) return { text: 'PagerDuty webhooks are not supported here. Please use PagerDuty from Receiver Type above.', link: ['Connect with PagerDuty', 'connect-with-pagerduty'] }
  if (/hooks\.slack\.com/.test(url)) return { text: 'Slack webhooks are not supported here. Please use Slack from Receiver Type above.', link: ['Connect with Slack', 'connect-with-slack'] }
  if (/chat\.googleapis\.com/.test(url)) return { text: 'Google Chat webhooks are not supported here. Please use Google Chat from Receiver Type above.' }
  return null
}

/**
 * One receiver (docs/alerts/DESIGN.md D9, in production's words since
 * 2026-12-17, the user's call): production's channel card (reference §7), its
 * "Receiver Type" select first (a change empties the card, as production's
 * does), then the type's fields with production's labels and help, its
 * checkboxes, and "Test" and "Delete". `readOnly` draws a Receiver Group's
 * receiver, as production shows a chosen group's: nothing editable, Test and
 * Delete off. What production gets wrong is put right where it costs nothing:
 * email addresses are checked, the PagerDuty key and secret headers are
 * masked with Reveal (R35). "Test" is simulated in the prototype and answers
 * on the card, in production's toast's words.
 *
 * Which card is which (the user's call, 2026-12-18): a rule's own card is
 * titled "Receiver 2 · Webhook · hooks.slack.com" ("Not set" until it has a
 * target), its group named by that title; a Receiver Group's read-only card
 * is named for its group (`groupName`), "Payments on-call receiver 1", to a
 * screen reader, the group's row above saying it to the eye.
 *
 * `anchor` is the card's field name, which a link to it finds (`ae-field-…`).
 */
export default function DestinationCard({ index, anchor = `destination-${index}`, dest, onChange, onRemove, lookups, problem, autoFocus = false, readOnly = false, groupName = null, titled = false, fill = false }) {
  // In the rule editor's step 3 every field takes the card's width (the user's
  // call, 2026-12-22); the receiver group drawer keeps its fixed widths.
  const w = px => (fill ? undefined : px)
  const id = useId()
  // A card just added takes focus at its first field: the button that added
  // it sits below the cards, so otherwise the keyboard is left past the very
  // fields it needs (7c).
  const rootRef = useRef(null)
  useEffect(() => {
    if (!autoFocus) return
    const root = rootRef.current
    const field = [...(root?.querySelectorAll('input, textarea, button, [tabindex="0"]') ?? [])]
      .find(el => !el.closest('.ae-dest-head') && !el.disabled && el.getAttribute('aria-disabled') !== 'true')
    ;(field ?? root)?.focus({ preventScroll: false })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [test, setTest] = useState(null)
  const [reveal, setReveal] = useState(false)
  const [shownHeaders, setShownHeaders] = useState(() => new Set())
  const [refreshed, setRefreshed] = useState(null)
  const set = patch => { if (readOnly) return; setTest(null); onChange({ ...dest, ...patch }) }
  // Connecting PagerDuty swaps the button pressed for the service it chose
  // (and back), so focus follows to the new state instead of falling to the
  // page from inside a drawer (7c).
  const pdFocus = useRef(null)
  const revealRef = useRef(null)
  const connectRef = useRef(null)
  useEffect(() => {
    if (!pdFocus.current) return
    ;(pdFocus.current === 'connected' ? revealRef : connectRef).current?.focus()
    pdFocus.current = null
  })
  const label = LABEL[dest.type] ?? 'Receiver'
  const who = groupName ? `${groupName} receiver ${index + 1}` : `receiver ${index + 1}`
  // Titled in the rule editor's step 3 only; the receiver group drawer's
  // integrations keep their own frame (on review).
  const summary = titled && !readOnly ? destSummary(dest, lookups) : null
  const issue = destinationProblem(dest)
  const sendTest = () => {
    setTest(issue ? { ok: false, text: `Failed to send test notification: ${issue}` } : { ok: true, text: 'Test notification sent successfully! (simulated in this prototype)' })
  }
  const jira = (lookups.jiraProjects ?? []).find(p => p.key === dest.project)

  let fields = null
  if (dest.type === 'email') {
    fields = (
      <div className="ae-field">
        <label className="ae-label" htmlFor={`${id}-to`}>Addresses</label>
        <span className="ae-hint">You can enter multiple email addresses separated by commas</span>
        <textarea id={`${id}-to`} className="ae-input wide" rows={2} value={dest.to} readOnly={readOnly} onChange={e => set({ to: e.target.value })} />
      </div>
    )
  } else if (dest.type === 'slack') {
    fields = (
      <div className="ae-field">
        <span className="ae-label">Recipient</span>
        <span className="ae-hint">Select channel to receive alerts. Private channels will only show up where CubeAPM is a member of the channel.</span>
        <ExSelect
          value={dest.channel || null}
          searchable
          options={(lookups.slackChannels ?? []).map(c => ({ value: c.id, label: `#${c.name}`, description: c.is_private ? 'Private channel' : undefined }))}
          onChange={v => set({ channel: v })}
          disabled={readOnly}
          ariaLabel="Recipient"
          width={w(260)}
        />
        <RefreshLink what="channels" count={(lookups.slackChannels ?? []).length} onRefreshed={setRefreshed} disabled={readOnly} />
      </div>
    )
  } else if (dest.type === 'pagerduty') {
    fields = dest.serviceName ? (
      <div className="ae-field">
        <span className="ae-label">Service Name</span>
        <span className="ae-readonly">{dest.serviceName}</span>
        <span className="ae-label">Integration Key</span>
        <span className="ae-readonly mono">
          {reveal ? dest.routingKey : `${'•'.repeat(12)}${dest.routingKey.slice(-4)}`}
          <button ref={revealRef} type="button" className="ae-link" onClick={() => setReveal(r => !r)} aria-pressed={reveal}>
            {reveal ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{reveal ? 'Hide' : 'Reveal'}
          </button>
        </span>
      </div>
    ) : (
      <div className="ae-field">
        <button ref={connectRef} type="button" className="hbtn primary" disabled={readOnly} onClick={() => { pdFocus.current = 'connected'; set({ serviceName: 'Payments (PagerDuty)', routingKey: 'R02PDDEMO7c1e93b0f6a54e' }) }}>
          Connect with Pagerduty Service
        </button>
        <span className="ae-hint">The connect flow will open in a new browser tab so that you can simply close that tab if you want to cancel.</span>
      </div>
    )
  } else if (dest.type === 'jira') {
    fields = (
      <>
        <div className="ae-field">
          <span className="ae-label">Project</span>
          <span className="ae-hint">Select project</span>
          <ExSelect
            value={dest.project || null}
            searchable
            options={(lookups.jiraProjects ?? []).map(p => ({ value: p.key, label: `${p.name} (${p.key})` }))}
            onChange={v => set({ project: v, issueType: '' })}
            disabled={readOnly}
            ariaLabel="Project"
            width={w(260)}
          />
          <RefreshLink what="projects" count={(lookups.jiraProjects ?? []).length} onRefreshed={setRefreshed} disabled={readOnly} />
        </div>
        <div className="ae-field">
          <span className="ae-label">Issue Type</span>
          <span className="ae-hint">Select issue type</span>
          <ExSelect
            value={dest.issueType || null}
            searchable
            options={(jira?.issueTypes ?? []).map(t => ({ value: t, label: t }))}
            onChange={v => set({ issueType: v })}
            disabled={readOnly || !jira}
            ariaLabel="Issue Type"
            width={w(260)}
          />
          <RefreshLink what="issue types" count={jira?.issueTypes.length ?? 0} onRefreshed={setRefreshed} disabled={readOnly || !jira} />
        </div>
      </>
    )
  } else if (dest.type === 'opsgenie') {
    fields = (
      <div className="ae-field">
        <span className="ae-label">Team</span>
        <ExSelect
          value={dest.apiKey || null}
          options={(lookups.opsgenieTeams ?? []).map(t => ({ value: t.api_key, label: t.team }))}
          onChange={v => set({ apiKey: v })}
          searchable
          disabled={readOnly}
          ariaLabel="Team"
          width={w(260)}
        />
      </div>
    )
  } else if (dest.type === 'googlechat' || dest.type === 'msTeamsV2' || dest.type === 'webhook') {
    const key = dest.type === 'msTeamsV2' ? 'webhookUrl' : 'url'
    const warning = dest.type === 'webhook' ? webhookWarning(dest.url) : null
    const help = dest.type === 'googlechat'
      ? <>Enter Webhook URL of the Space to receive alerts (<Docs slug="connect-with-google-chat" />)</>
      : dest.type === 'msTeamsV2'
        ? <>Enter Microsoft Teams incoming webhook URL. <Docs slug="connect-with-microsoft-teams" /></>
        : <>Enter Webhook URL to receive alerts (<Docs slug="webhook" />)</>
    fields = (
      <>
        <div className="ae-field">
          <label className="ae-label" htmlFor={`${id}-url`}>Webhook URL</label>
          <span className="ae-hint">{help}</span>
          <textarea id={`${id}-url`} className="ae-input wide" rows={2} value={dest[key]} readOnly={readOnly} onChange={e => set({ [key]: e.target.value })} />
          {dest.type === 'googlechat' && typeof window !== 'undefined' && window.location?.protocol === 'http:' && (
            <span className="ae-field-problem">Google chat translates http links to https, hence links to CubeAPM in alert notifications will be broken, as CubeAPM is running on http (and not https).</span>
          )}
          {warning && (
            <span className="ae-field-problem">
              {warning.text}
              {warning.link && <>{' '}<a href={DOCS(warning.link[1])} target="_blank" rel="noreferrer">{warning.link[0]}</a></>}
            </span>
          )}
        </div>
        {dest.type === 'webhook' && (
          <>
            <div className="ae-field">
              <span className="ae-label">Headers</span>
              {dest.headers.map((h, i) => (
                <div key={i} className="ae-tag-row">
                  <input className="ae-input" placeholder="name" aria-label={`Header ${i + 1} name`} value={h.name} readOnly={readOnly} onChange={e => set({ headers: dest.headers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                  <input
                    className="ae-input"
                    placeholder="value"
                    aria-label={`Header ${i + 1} value`}
                    type={SECRET_HEADER.test(h.name) && !shownHeaders.has(i) ? 'password' : 'text'}
                    value={h.value}
                    readOnly={readOnly}
                    onChange={e => set({ headers: dest.headers.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })}
                  />
                  {SECRET_HEADER.test(h.name) && (
                    <button
                      type="button"
                      className="ae-link"
                      aria-pressed={shownHeaders.has(i)}
                      onClick={() => setShownHeaders((prev) => { const next = new Set(prev); if (next.has(i)) next.delete(i); else next.add(i); return next })}
                    >
                      {shownHeaders.has(i) ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{shownHeaders.has(i) ? 'Hide' : 'Reveal'}
                    </button>
                  )}
                  {!readOnly && (
                    <button type="button" className="hbtn danger" aria-label={`Remove header ${h.name || i + 1}`} onClick={() => set({ headers: dest.headers.filter((_, j) => j !== i) })}>
                      Remove
                    </button>
                  )}
                </div>
              ))}
              {!readOnly && (
                <div>
                  <button type="button" className="hbtn primary" aria-label="Add a header" onClick={() => set({ headers: [...dest.headers, { name: '', value: '' }] })}>Add</button>
                </div>
              )}
            </div>
            <div className="ae-field">
              <label className="ae-label" htmlFor={`${id}-body`}>Payload</label>
              <textarea id={`${id}-body`} className="ae-input wide mono" rows={10} value={dest.body} readOnly={readOnly} onChange={e => set({ body: e.target.value })} />
            </div>
          </>
        )}
      </>
    )
  }

  const checks = [
    ...(['slack', 'googlechat', 'msTeamsV2'].includes(dest.type) ? [['showQuery', 'Show query in notification']] : []),
    ...(['slack', 'googlechat'].includes(dest.type) ? [['showSampleLog', 'Show sample log in notification']] : []),
    ['sendResolved', 'Send notifications for resolved alerts'],
  ]

  return (
    <div
      ref={rootRef}
      className={`ae-dest${problem ? ' invalid' : ''}${readOnly ? ' is-readonly' : ''}${fill ? ' is-fill' : ''}`}
      id={readOnly ? undefined : `ae-field-${anchor}`}
      tabIndex={-1}
      role={summary || readOnly ? 'group' : undefined}
      aria-labelledby={summary ? `${id}-title` : undefined}
      aria-label={readOnly ? who.charAt(0).toUpperCase() + who.slice(1) : undefined}
    >
      {summary && (
        <p id={`${id}-title`} className="ae-dest-title">
          Receiver {index + 1}
          <span className="ae-dest-title-meta">
            {' · '}{summary.label}{' · '}
            {summary.target
              ? <span className="ae-dest-title-target" title={summary.full || undefined}>{summary.target}</span>
              : <span className="ae-dest-title-unset">Not set</span>}
          </span>
        </p>
      )}
      <div className="ae-dest-head">
        <div className="ae-field">
          <span className="ae-label">Receiver Type</span>
          <ExSelect
            value={dest.type}
            options={RECEIVER_TYPES.filter(t => t.enabled !== false).map(t => ({ value: t.type, label: t.label }))}
            onChange={type => { if (type !== dest.type) set(newDestination(type)) }}
            disabled={readOnly}
            ariaLabel={`Receiver Type, ${who}`}
            width={w(256)}
          />
        </div>
        {/* Test is off while the card can't send, as production's is; its
            hover title says what the card still needs. */}
        <button
          type="button"
          className="hbtn"
          disabled={readOnly || !!issue}
          title={!readOnly && issue ? `Test needs a complete receiver: ${issue}` : undefined}
          aria-label={`Test ${who}, ${label}`}
          onClick={sendTest}
        >
          Test
        </button>
        <button type="button" className="hbtn danger" disabled={readOnly} aria-label={`Delete ${who}, ${label}`} onClick={onRemove}>Delete</button>
      </div>
      {fields}
      <div className="ae-checks">
        {checks.map(([key, text]) => (
          <label key={key} className="ae-check">
            <input type="checkbox" checked={!!dest[key]} disabled={readOnly} onChange={e => set({ [key]: e.target.checked })} />
            {text}
          </label>
        ))}
      </div>
      {dest.type === 'pagerduty' && (
        <span className="ae-hint">Enabling resolved alerts notifications will also auto-resolve the corresponding incidents on PagerDuty.</span>
      )}
      {problem && <span className="ae-field-problem">{problem}</span>}
      {refreshed && <p className="ae-hint" role="status">{refreshed}</p>}
      {test && <p className={`ae-test ${test.ok ? 'ok' : 'bad'}`} role="status">{test.text}</p>}
    </div>
  )
}
