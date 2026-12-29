import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { DeleteRuleDialog, UndoMessage, undoNote } from '@/components/alerts/shared'
import { services as SERVICES } from '@/data/services'
import { copyText } from '@/utils/clipboard'
import { usePinnedRules } from '@/hooks/usePinnedRules'
import { pinStore } from '@/utils/alerts/pins'
import { useOpenRule } from './useOpenRule'
import { rulePath, ruleEditPath, NEW_RULE_PATH, TEMPLATES_PATH, displayName } from './adapters'
import { suggestedRules } from './rulesQuery'
import { toggleExpanded, withUrlRule, ruleKey, isPaused, isPlainClick } from './rulesList'
import { historyHref } from './ruleDisplay'
import { changeRule } from './ruleActions'
import FiringNow from './FiringNow'
import CreateRuleBanners from './CreateRuleBanners'
import RulesTable from './RulesTable'
import './alerts-list.css'

const NO_RULES = []
const NO_TIMELINE = []

// SLO burn-rate rules are configured and shown on their SLO, not here (D18);
// the Rules tab leaves them out of the list and the firing band.
const isSloRule = r => r?.managedBy?.kind === 'slo'
const NO_RULE = () => null
const NO_SERIES = () => []

// A keyboard shortcut is the page's only when focus is not somewhere that
// types: a search box, a field in a dialog. A row's select box types nothing.
const typing = el => !!el && (el.isContentEditable || ['TEXTAREA', 'SELECT'].includes(el.tagName)
  || (el.tagName === 'INPUT' && !['checkbox', 'radio'].includes(el.type)))

/**
 * The Rules tab (docs/alerts/PLAN.md, P2; DESIGN D2, D3, D10, D16–D18): what is
 * firing now and every rule in severity order (the range's timeline is
 * Insights' since 2026-12-17, the user's call), the
 * viewer's pins first, filtered and searched the way the explorer pages are,
 * each expanding in place.
 *
 * Everything comes in through props, so the page shell owns the data and the
 * URL: `alerts` is `useAlerts(win)` (rule views worst first, `byId`,
 * `seriesFor`, the timeline, `actions`), `url` is
 * `parseAlertsSearch(location.search)`, and `onUrlChange(patch)` merges a patch
 * into it and writes it with replace. `setTimeRange`, `loading`, `stale`
 * ({ since }) and `onRetry` are optional: without them there is no zoom, and
 * no stale line. "Updated …" is the page bar's (AlertsView).
 *
 * Every change says so in a toast, offering the store's own undo (D16);
 * production confirms none of them.
 */
export default function RulesTab({
  win, alerts, url, onUrlChange, onOpenLink, setToast,
  setTimeRange, loading = false, stale, onRetry,
}) {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const from = pathname + search
  const byId = alerts?.byId ?? NO_RULE
  const seriesFor = alerts?.seriesFor ?? NO_SERIES
  const rules = useMemo(() => (alerts?.rules ?? NO_RULES).filter(r => !isSloRule(r)), [alerts])
  const timeline = useMemo(() => (alerts?.timeline ?? NO_TIMELINE).filter(e => !isSloRule(byId(e.ruleId))), [alerts, byId])
  const actions = alerts?.actions
  const nowSec = win.nowSec
  const page = url ?? {}
  const ruleId = page.ruleId ?? null

  // ---- what is open ----

  // Several rows can be open at once; the one a link names (`rule_id`) opens
  // with the page, and again if a later link names another.
  const [expanded, setExpanded] = useState(() => withUrlRule(new Set(), ruleId))
  useEffect(() => {
    if (ruleId) setExpanded(cur => withUrlRule(cur, ruleId))
  }, [ruleId])
  const onToggleRow = useCallback(id => setExpanded(cur => toggleExpanded(cur, id)), [])

  // ---- toasts ----

  const say = useCallback(({ text, undo }) => {
    if (!setToast || !text) return
    setToast(undo
      ? <UndoMessage text={text} onUndo={() => setToast(undoNote(undo()))} />
      : text)
  }, [setToast])

  // ---- ways out ----

  // A rule's page. (The timeline, whose bars also focus the range, is
  // Insights' since 2026-12-17.)
  const onOpenRule = useOpenRule(setTimeRange, nowSec)
  const onHistory = useCallback(id => navigate(historyHref(id)), [navigate])
  const onNewRule = useCallback(() => navigate(NEW_RULE_PATH), [navigate])
  // The editor (P4) reads these from router state, as production's Clone does.
  const onSuggest = useCallback(s => navigate(NEW_RULE_PATH, { state: { suggestion: s.spec } }), [navigate])
  const openLink = useCallback(link => { if (link) onOpenLink?.(link) }, [onOpenLink])

  // ---- changes ----

  const [deleting, setDeleting] = useState(null)

  // A pin is the viewer's, not the rule's (utils/alerts/pins.js), but it moves
  // the row, so it says where the row went and offers to put it back. Paused
  // rules sort last, so an unpinned one is back among them, folded or not.
  const { pinned, togglePin } = usePinnedRules()
  const onTogglePin = useCallback((view) => {
    const name = displayName(view)
    const was = pinned.has(ruleKey(view.id))
    const undo = togglePin(view.id)
    let text = `Pinned ${name} to the top.`
    if (was) text = isPaused(view) ? `Unpinned ${name}. It's back with the paused rules at the end.` : `Unpinned ${name}. It's back in its place by severity.`
    say({ text, undo })
  }, [pinned, togglePin, say])

  const onSnooze = useCallback((view, spec) => {
    say(changeRule(actions, view, { kind: 'snooze', spec }, nowSec))
  }, [actions, nowSec, say])
  const onUnsnooze = useCallback((view, snooze) => {
    say(changeRule(actions, view, { kind: 'unsnooze', snooze }, nowSec))
  }, [actions, nowSec, say])

  const onAction = useCallback((view, id) => {
    switch (id) {
      case 'pause':
      case 'resume':
        say(changeRule(actions, view, { kind: id }, nowSec))
        break
      case 'edit':
        navigate(ruleEditPath(view.id), { state: { from } })
        break
      case 'clone':
        navigate(NEW_RULE_PATH, { state: { cloneOf: view.id, from } })
        break
      case 'history':
        onHistory(view.id)
        break
      case 'copyLink':
        copyText(`${window.location.origin}${rulePath(view.id)}`).then(ok => say({
          text: ok ? `Copied the link to ${displayName(view)}.` : 'The browser blocked the clipboard, so nothing was copied.',
        }))
        break
      case 'delete':
        setDeleting(view)
        break
      default:
        break
    }
  }, [actions, from, navigate, nowSec, onHistory, say])

  const confirmDelete = useCallback(() => {
    const view = deleting
    setDeleting(null)
    if (!view) return
    const outcome = changeRule(actions, view, { kind: 'remove' }, nowSec)
    if (!outcome.undo) { say(outcome); return }
    setExpanded(cur => { const next = new Set(cur); next.delete(ruleKey(view.id)); return next })
    // A deleted rule takes its pin with it, and its Undo brings both back.
    const repin = pinStore().drop(view.id)
    say({ ...outcome, undo: () => { const undone = outcome.undo(); if (undone !== false) repin?.(); return undone } })
  }, [deleting, actions, nowSec, say])

  const goTo = useCallback(href => (e) => {
    if (!isPlainClick(e)) return
    e.preventDefault()
    navigate(href)
  }, [navigate])

  const handlers = useMemo(() => ({
    onOpenRule, onOpenLink: openLink, onHistory, onSnooze, onUnsnooze, onAction, onTogglePin, goTo,
  }), [onOpenRule, openLink, onHistory, onSnooze, onUnsnooze, onAction, onTogglePin, goTo])

  // ---- keys: / searches, n starts a new rule (D17) ----

  const rootRef = useRef(null)
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(document.activeElement)) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      if (e.key === '/') {
        const input = rootRef.current?.querySelector('.rtab-toolbar input')
        if (!input) return
        e.preventDefault()
        input.focus()
      } else if (e.key === 'n' && !e.shiftKey) {
        e.preventDefault()
        onNewRule()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onNewRule])

  const suggestions = useMemo(() => (rules.length ? [] : suggestedRules(SERVICES, rules)), [rules])

  return (
    <div className="rtab" ref={rootRef}>
      <CreateRuleBanners onBrowse={() => navigate(TEMPLATES_PATH)} onScratch={onNewRule} />
      {!loading && (
        <FiringNow
          rules={rules}
          timeline={timeline}
          win={win}
          stale={stale ?? alerts?.stale ?? null}
          onRetry={onRetry ?? alerts?.refresh}
        />
      )}
      <RulesTable
        rules={rules}
        url={{ ...page, facets: page.facets ?? {}, q: page.q ?? '' }}
        onUrlChange={patch => onUrlChange?.(patch)}
        loading={loading}
        expanded={expanded}
        onToggleRow={onToggleRow}
        pinned={pinned}
        nowSec={nowSec}
        seriesFor={seriesFor}
        handlers={handlers}
        suggestions={suggestions}
        onNewRule={onNewRule}
        onSuggest={onSuggest}
      />
      {deleting && (
        <DeleteRuleDialog ruleName={displayName(deleting)} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
      )}
    </div>
  )
}
