import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, FileQuestion, Lock } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import EmptyState from '@/components/shared/EmptyState'
import AlertDialog from '@/components/alerts/shared/AlertDialog'
import UndoMessage from '@/components/alerts/shared/UndoMessage'
import EditorHead from '@/components/alerts/editor/EditorHead'
import EditorStepper from '@/components/alerts/editor/EditorStepper'
import TemplateBanner from '@/components/alerts/editor/TemplateBanner'
import QuerySection from '@/components/alerts/editor/QuerySection'
import DetailsSection from '@/components/alerts/editor/DetailsSection'
import NotifySection from '@/components/alerts/editor/NotifySection'
import MutesAccessSection from '@/components/alerts/editor/MutesAccessSection'
import HeadPreview from '@/components/alerts/editor/HeadPreview'
import { useRulePreview } from '@/components/alerts/editor/useRulePreview'
import { useAlerts } from '@/hooks/useAlerts'
import { resolveWindow } from '@/data/timeWindow'
import { ALERTS_NOW } from '@/data/alerts'
import { ruleView } from '@/utils/alerts/model'
import { displayName } from '@/utils/alerts/describe'
import { RECEIVER_TYPES } from '@/utils/alerts/catalog'
import {
  blankDraft, draftFromRule, draftFromPayload, draftFromSuggestion, ruleFromDraft, validateDraft, isDirty, setTier,
} from '@/utils/alerts/editorDraft'
import { groupForService } from '@/utils/alerts/editorPayloads'
import { templateOfDraft, templateDrift, restoreTemplate } from '@/utils/alerts/templateDrift'
import { alertRuleUrl, routeUrl } from '@/utils/route'
import { requestLeave, setLeaveGuard } from '@/utils/leaveGuard'
import './alerts-view.css'
import '@/components/alerts/editor/alert-editor.css'

const ALERTS_PATH = routeUrl({ view: 'alerts' })
const TEMPLATES_PATH = routeUrl({ view: 'alertTemplates' })

// Which step a field belongs to, for the "N to finish" in the bar and for
// going to a field from the sentence or the list of what is missing.
const SECTION_OF = field => (/^(query|kind|tiers|tier-)/.test(field) ? 1
  : /^(name|group|tag-|forSec|intervalSec|repeatSec)/.test(field) ? 2
    : /^(notify|destination-)/.test(field) ? 3 : 4)
const STEPS = 4
// What shows inline before the first Save: only what was typed wrong. What is
// missing waits until someone tries to save, or leaves the step it is in, so
// a new rule does not open red.
const EARLY = field => /^(query|tier-|tag-)/.test(field)

const isPlain = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)

/**
 * /alerts/new and /alerts/:id/edit (docs/alerts/DESIGN.md D6): one page for
 * New, Edit and Clone. Production's four stages are a stepper in one panel,
 * a bar of the four across its top (each its mark, its title and what is
 * left in it) and one step showing under it (EditorStepper; across since
 * 2026-12-16). Above them, a row
 * with the rule's name and the preview folded at its right (HeadPreview, since
 * 2026-12-16 where Cancel and Save stood): what the rule would have done
 * before it is saved, in words, opening the chart over the steps. Under the row, the rule as a sentence and, for a rule
 * started from a template, how it stands against that template. The way out
 * is the crumbs and Back, guarded; the one Save ends the last step.
 *
 * Where the draft comes from, in order: the rule being edited; a rule being
 * cloned (`state.cloneOf`, from the Rules tab and the rule page); a service
 * the empty Rules tab suggested (`state.suggestion`); a payload another page
 * handed App (`incoming`, from a card's or a query bar's Create Alert); or a
 * blank rule. All of it arrives as router or App state, never in the URL,
 * as production's entry points do.
 */
export default function AlertEditorView({ ruleId, goHome, timeRange, setTimeRange, setToast, incoming, onIncomingApplied }) {
  const navigate = useNavigate()
  const location = useLocation()
  const alerts = useAlerts()
  const win = useMemo(() => resolveWindow(timeRange), [timeRange])
  const ctx = useMemo(() => ({
    receiverGroups: alerts.receiverGroups, muteGroups: alerts.muteGroups, silences: alerts.silences,
    slos: alerts.slos, monitors: alerts.monitors, ...alerts.lookups,
  }), [alerts])

  const cloneOf = location.state?.cloneOf ?? null
  const mode = ruleId != null ? 'edit' : cloneOf != null ? 'clone' : 'new'
  const source = ruleId != null ? alerts.byId(ruleId) : cloneOf != null ? alerts.byId(cloneOf) : null
  const sloManaged = source?.managedBy?.kind === 'slo'

  const [initial] = useState(() => {
    if (ruleId != null) return source && !sloManaged ? draftFromRule(source.rule) : null
    if (cloneOf != null) return source && !sloManaged ? draftFromRule(source.rule, { clone: true }) : blankDraft()
    if (location.state?.suggestion) return draftFromSuggestion(location.state.suggestion)
    if (incoming) {
      const d = draftFromPayload(incoming)
      if (incoming.service && !incoming.group) d.group = groupForService(alerts.rules, incoming.service) ?? d.group
      return d
    }
    return blankDraft()
  })
  // Where a new rule came from, when that was the template catalogue: its
  // crumb leads back there. Held like the payload, for this visit.
  const [fromTemplates] = useState(() => mode === 'new' && !location.state?.suggestion && incoming?.from === 'templates')
  const [draft, setDraft] = useState(initial)
  const [attempted, setAttempted] = useState(false)
  // The stepper: the open step, the steps opened so far (a step is done once
  // it has been seen and holds nothing missing), and the steps left behind,
  // whose missing fields now say so. A stored rule has nothing left to see.
  const [current, setCurrent] = useState(1)
  const [visited, setVisited] = useState(() => new Set(mode === 'new' ? [1] : [1, 2, 3, 4]))
  const [left, setLeft] = useState(() => new Set())
  const [listAsk, setListAsk] = useState(0)
  const headFocus = useRef(false)
  const [leaveAsk, setLeaveAsk] = useState(null)
  const done = useRef(false)
  const armed = useRef(false)

  // An incoming payload is applied once, then handed back (as Explore's is).
  useEffect(() => {
    if (incoming) onIncomingApplied?.()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const rule = useMemo(() => (draft ? ruleFromDraft(draft) : null), [draft])
  const view = useMemo(() => (rule
    ? ruleView({ ...rule, id: rule.id ?? 'draft', state: 'inactive', health: 'ok', alerts: null, seriesCount: 1, lastEvaluation: null, lastError: '' }, { ...ctx, history: null, nowSec: ALERTS_NOW })
    : null), [rule, ctx])
  const { result, stale } = useRulePreview(rule, win, ctx)
  const issues = useMemo(() => (draft ? validateDraft(draft) : []), [draft])
  const problems = useMemo(() => {
    const out = {}
    for (const it of issues) if (!(it.field in out) && (attempted || EARLY(it.field) || left.has(SECTION_OF(it.field)))) out[it.field] = it.message
    return out
  }, [issues, attempted, left])
  const missingIn = n => issues.filter(it => SECTION_OF(it.field) === n).length
  const sectionIssues = n => (attempted || left.has(n) ? missingIn(n) : 0)
  // A rule started from scratch holds its sentence back until the first step
  // is complete (the user's call, 2026-12-16): before then the sentence could
  // only read back a query nobody chose and "anything at all". It comes in
  // once step 1 holds nothing missing and has been left, or Save was pressed,
  // and then stays. Stored rules, clones and every prefilled way in show it
  // from the start, unless moved off their template (the template block then
  // speaks instead).
  const [fromScratch] = useState(() => mode === 'new' && !location.state?.suggestion && !incoming)
  const queryDone = missingIn(1) === 0 && (current !== 1 || attempted)
  const [sentenceIn, setSentenceIn] = useState(false)
  useEffect(() => { if (queryDone) setSentenceIn(true) }, [queryDone])
  const showSentence = !fromScratch || sentenceIn || queryDone
  // The template the rule was started from, as it arrived: dropping the tag
  // later does not hide how the rule stands against it.
  const [template] = useState(() => templateOfDraft(initial))
  const drift = useMemo(() => (template && draft ? templateDrift(draft, template) : []), [template, draft])
  const dirty = draft ? isDirty(draft, initial) : false

  // ---- leaving with unsaved changes (R24) ----

  useEffect(() => {
    if (!dirty || done.current) return undefined
    const remove = setLeaveGuard(proceed => setLeaveAsk(() => proceed))
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = '' }
    // Back: a copy of this entry to step back onto, so the browser's own
    // button lands here first and can be asked about. Pushed once per page,
    // however often the form goes clean and dirty again.
    if (!armed.current) {
      armed.current = true
      window.history.pushState(window.history.state, '', window.location.href)
    }
    const onPop = () => {
      if (done.current) return
      // Back again past this entry and the copy it was re-armed with.
      setLeaveAsk(() => () => { done.current = true; window.history.go(-2) })
      window.history.pushState(window.history.state, '', window.location.href)
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('popstate', onPop)
    return () => {
      remove()
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('popstate', onPop)
    }
  }, [dirty])

  const leave = useCallback((go) => requestLeave(() => { done.current = true; go() }), [])
  const crumbHome = (e) => { if (!isPlain(e)) return; e.preventDefault(); leave(goHome) }
  const crumbTo = url => (e) => { if (!isPlain(e)) return; e.preventDefault(); leave(() => navigate(url)) }

  // ---- steps and fields ----

  // Showing a step leaves the one that showed; Back, Continue and the bar hand
  // focus to the new step in the bar, so it never falls to the page, and bring
  // the bar into view, whole, its top edge clear of the held head row (from
  // the foot of a long step, the new one starts at its top). The bar, not the
  // button: a button lands as high as the head's scroll padding allows, which
  // would leave the bar's top under the head.
  const goTo = (n, { focusHead = true } = {}) => {
    if (n === current) return
    setLeft(l => (l.has(current) ? l : new Set(l).add(current)))
    setVisited(v => (v.has(n) ? v : new Set(v).add(n)))
    headFocus.current = focusHead
    setCurrent(n)
  }
  useEffect(() => {
    if (!headFocus.current) return
    headFocus.current = false
    const head = document.getElementById(`ae-step-${current}`)
    head?.closest('.ae-stepper')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    head?.focus({ preventScroll: true })
  }, [current])

  const focusField = (field) => {
    goTo(SECTION_OF(field), { focusHead: false })
    requestAnimationFrame(() => {
      const el = document.getElementById(`ae-field-${field}`)
      if (!el) return
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      const target = el.matches('input, textarea, button') ? el : el.querySelector('input, textarea, button:not([aria-disabled="true"])') ?? el
      target.focus({ preventScroll: true })
    })
  }

  // Insights' Tune opens here on the thresholds (D11), where its preview is
  // already offering a better one for the same range (named in the head's
  // folded preview, "Suggests …", and one click into it).
  useEffect(() => {
    if (draft && location.state?.focus) focusField(location.state.focus)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    setAttempted(true)
    if (issues.length) {
      setListAsk(n => n + 1)
      return
    }
    const before = mode === 'edit' ? source.rule : null
    const { rule: saved } = alerts.actions.saveRule(rule)
    done.current = true
    const name = displayName(saved)
    setToast?.(before
      ? <UndoMessage text={`Saved ${name}.`} onUndo={() => { alerts.actions.saveRule(before); setToast?.(null) }} />
      : `Created ${name}.`)
    // Replace, not push: Back from the rule should not reopen a finished form.
    navigate(alertRuleUrl(saved.id), { replace: true })
  }

  // ---- states with no form ----

  const crumbs = (current) => (
    <PageBar timeRange={timeRange} setTimeRange={setTimeRange}>
      <a href="/" onClick={crumbHome}>CubeAPM</a>
      <span className="sep">/</span>
      <a href={ALERTS_PATH} onClick={crumbTo(ALERTS_PATH)}>Alerts</a>
      {mode === 'edit' && source && (
        <>
          <span className="sep">/</span>
          <a href={alertRuleUrl(source.id)} onClick={crumbTo(alertRuleUrl(source.id))}>{displayName(source)}</a>
        </>
      )}
      {fromTemplates && (
        <>
          <span className="sep">/</span>
          <a href={TEMPLATES_PATH} onClick={crumbTo(TEMPLATES_PATH)}>Browse Templates</a>
        </>
      )}
      <span className="sep">/</span>
      <span className="current">{current}</span>
    </PageBar>
  )

  if (mode === 'edit' && !source) {
    return (
      <>
        {crumbs('Edit rule')}
        <div className="svc-main alerts-reserved">
          <EmptyState
            icon={FileQuestion}
            title="Alert not found"
            description={`There is no rule ${ruleId} to edit. It may have been deleted.`}
            action={<a className="hbtn" href={ALERTS_PATH} onClick={crumbTo(ALERTS_PATH)}>Back to Alerts</a>}
          />
        </div>
      </>
    )
  }
  if (sloManaged && mode === 'edit') {
    return (
      <>
        {crumbs('Edit rule')}
        <div className="svc-main alerts-reserved">
          <EmptyState
            icon={Lock}
            title="This rule belongs to its SLO"
            description={`${displayName(source)} is generated by the SLO it watches, so its thresholds and receivers are set there. You can still snooze it from its page.`}
            action={<a className="hbtn" href={alertRuleUrl(source.id)} onClick={crumbTo(alertRuleUrl(source.id))}>Back to the rule</a>}
          />
        </div>
      </>
    )
  }

  // ---- the form ----

  const groups = [...new Set(alerts.rules.map(v => v.group).filter(Boolean))].sort()
  const chosen = alerts.receiverGroups.filter(g => draft.receiverGroupIds.includes(g.id)).map(g => g.name)
  const oneOff = draft.destinations.map(d => RECEIVER_TYPES.find(t => t.type === d.type)?.label).filter(Boolean)
  const destinationsText = [...chosen, ...oneOff].join(', ')
  const saveLabel = mode === 'edit' ? 'Save changes' : 'Save rule'
  // The open step's way on: Back to the one before, Continue to the next, and
  // on the last, Save. Continue never stops on what is missing; the step left
  // behind says what it still needs.
  const footer = n => (
    <>
      {n > 1 && (
        <button type="button" className="hbtn ae-step-back" onClick={() => goTo(n - 1)}>
          <ArrowLeft aria-hidden="true" />Back
        </button>
      )}
      {n < STEPS ? (
        <button type="button" className="hbtn primary ae-step-next" onClick={() => goTo(n + 1)}>
          Continue<ArrowRight aria-hidden="true" />
        </button>
      ) : (
        <button type="button" className="hbtn primary ae-step-next" onClick={save}>{saveLabel}</button>
      )}
    </>
  )
  // Complete: seen, with nothing missing in it. Done: complete and not
  // showing (its mark a check). The bar's line on from a step fills once it is
  // complete, so a step finished in place says so before it is left.
  const complete = n => visited.has(n) && missingIn(n) === 0
  const step = (n, title, body) => ({
    n,
    title,
    complete: complete(n),
    done: current !== n && complete(n),
    issues: sectionIssues(n),
    footer: footer(n),
    body,
  })
  const title = mode === 'edit' ? `Edit ${displayName(source)}` : mode === 'clone' ? draft.name || 'Copy' : 'New rule'

  return (
    <>
      {crumbs(mode === 'edit' ? 'Edit' : mode === 'clone' ? 'Clone' : 'New rule')}
      <div className="svc-main ae-page">
        <h1 className="sr-only">{title}</h1>
        <EditorHead
          view={view}
          status={draft.status}
          issues={issues}
          onFocusField={focusField}
          name={draft.name}
          onName={value => setDraft(d => ({ ...d, name: value }))}
          nameProblem={problems.name}
          template={template}
          // Moved off its template, the block below speaks for the rule; the
          // sentence box steps aside. From scratch, it waits for step 1.
          hideSummary={drift.length > 0 || !showSentence}
          listAsk={listAsk}
          preview={(
            <HeadPreview
              result={result}
              stale={stale}
              rule={rule}
              view={view}
              win={win}
              nowSec={ALERTS_NOW}
              onFocus={setTimeRange}
              destinationsText={destinationsText}
              onUseThreshold={(t) => {
                const name = draft.tiers[draft.kind].warning.value !== '' ? 'warning' : 'critical'
                setDraft(d => setTier(d, name, { value: String(t) }))
              }}
            />
          )}
        />
        {template && (
          <TemplateBanner
            drift={drift}
            onFocusField={focusField}
            onRestore={() => setDraft(d => restoreTemplate(d, template))}
          />
        )}
        {source?.managedBy?.kind === 'synthetic' && (
          <p className="ae-managed">
            Created from the monitor “{source.managedBy.monitorName ?? source.managedBy.monitorId}”. Changes apply to this rule only, not to the monitor.
          </p>
        )}
        <EditorStepper
          current={current}
          onOpen={n => goTo(n)}
          steps={[
            step(1, 'Query & condition', (
              <QuerySection draft={draft} onDraft={setDraft} view={view} range={timeRange} problems={problems} />
            )),
            step(2, 'Evaluation & details', (
              <DetailsSection draft={draft} onDraft={setDraft} series={result?.series} groups={groups} problems={problems} />
            )),
            step(3, 'Notifications', (
              <NotifySection draft={draft} onDraft={setDraft} receiverGroups={alerts.receiverGroups} lookups={alerts.lookups} problems={problems} />
            )),
            step(4, 'Mutes & access', (
              <MutesAccessSection draft={draft} onDraft={setDraft} muteGroups={alerts.muteGroups} lookups={alerts.lookups} problems={problems} nowSec={ALERTS_NOW} />
            )),
          ]}
        />
      </div>
      {leaveAsk && (
        <LeaveDialog
          onStay={() => setLeaveAsk(null)}
          onLeave={() => { const go = leaveAsk; setLeaveAsk(null); done.current = true; go() }}
        />
      )}
    </>
  )
}

function LeaveDialog({ onStay, onLeave }) {
  const stayRef = useRef(null)
  return (
    <AlertDialog
      title="Discard changes to this rule?"
      onCancel={onStay}
      initialFocus={stayRef}
      footer={(
        <>
          <button ref={stayRef} type="button" className="hbtn" onClick={onStay}>Keep editing</button>
          <button type="button" className="hbtn alr-btn-danger" onClick={onLeave}>Discard changes</button>
        </>
      )}
    >
      <p>Nothing you changed here has been saved. Leaving now loses it.</p>
    </AlertDialog>
  )
}
