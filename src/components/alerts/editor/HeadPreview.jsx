import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle, ChartLine, Eye, EyeOff, Lightbulb } from 'lucide-react'
import Sparkline from '@/components/charts/Sparkline'
import PreviewPanel from '@/components/alerts/editor/PreviewPanel'
import { previewSentence, previewVerdict, spokenAnswer } from '@/components/alerts/editor/previewVerdict'
import { browserColor } from '@/utils/chartPalette'
import { statusForAlertState } from '@/utils/status'

/**
 * The preview, folded into the head (docs/alerts/DESIGN.md D6 as revised
 * 2026-12-16, the user's call): at the row's right, where Cancel and Save
 * stood, one box that says what the preview found — the first series drawn
 * small in its chart colour, the verdict ("Would have fired twice · 13m"), and
 * when they hold, that the rule would be firing now (a dot in the tier's
 * severity, and the tier in words) and that a better threshold is on offer —
 * and an eye, struck through while open (a chevron until 2026-12-17). Its name, "Preview", is said to a screen reader only, before
 * the verdict (since 2026-12-17, the user's call): to the eye, the line and
 * the verdict say what it is. The box opens the preview itself (PreviewPanel)
 * in a layer under it, over the steps, and folds it again; it arrives folded.
 *
 * Open, the layer folds on the box pressed again, on Esc (focus back on the box when it
 * was in the layer), on a press anywhere else, and when focus moves to
 * something else. A press or focus inside what it opened counts as inside:
 * the Expand modal is portalled to the body, so "inside" is the React tree's,
 * not the DOM's. Focus falling back to the page the box sits in is not a move:
 * it is where a press on something that takes no focus leaves it (Safari's
 * and macOS Firefox's on any button, every browser's on the time panel's title
 * or a dialog's backdrop), and that press was judged on its way down. Two
 * things count as on top of the layer rather than elsewhere: the page's time
 * picker (the range is the preview's own, and picking another is one way of
 * reading it) and a dialog over the page, such as the leave guard, which hands
 * focus back into the layer when it closes. While either is up, Esc is
 * theirs, wherever focus is. Folded, nothing of the chart is mounted; it is
 * drawn afresh at the layer's width each time.
 *
 * The box and the layer speak for one answer at a time, read with the
 * thresholds and range it was worked out for (`spokenAnswer`): while a newer
 * one is on its way the last one stays, dimmed, and the verdict is said aloud
 * once per answer, from here (the layer's sentence is not live, so it is not
 * said twice).
 */
export default function HeadPreview({ result, stale, rule, view, win, nowSec, onFocus, onUseThreshold, destinationsText }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const panelId = `${id}-preview`
  const rootRef = useRef(null)
  const btnRef = useRef(null)
  const panelRef = useRef(null)
  const press = useRef(null)
  const focusMark = useRef(null)

  // The last answer that was fresh, kept while a newer one is worked out.
  const [held, setHeld] = useState(null)
  const said = spokenAnswer({ result, stale, view, win }, held)
  if (said.result && (held?.result !== said.result || held?.view !== said.view || held?.win !== said.win)) setHeld(said)

  const verdict = previewVerdict(said.result, said.view, said.win)
  const sentence = previewSentence(said.result, said.view, said.win)
  const points = said.result && !said.result.error ? (said.result.series[0]?.points ?? []).filter(p => p.value != null) : []
  const tone = verdict.firingNow ? statusForAlertState('firing', verdict.severity) : null
  const dim = stale && !!said.result

  // While open, the document says when to fold: a press or focus outside
  // (one inside was marked on its way down, so the document can tell), and
  // Esc wherever focus is, unless something on top of the layer takes it.
  useEffect(() => {
    if (!open) return undefined
    const onDown = e => {
      if (press.current === e || onTop(e.target)) return
      setOpen(false)
    }
    const onFocusIn = e => {
      if (focusMark.current === e || onTop(e.target)) return
      // Fallen back to the page behind a press that took no focus: not a move.
      if (isEl(e.target) && e.target.contains(rootRef.current)) return
      setOpen(false)
    }
    const onKey = e => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // One press, one thing: a dialog over the page, the time picker's panel
      // and a tip open in the layer each close first, wherever focus is (it
      // can fall to the body inside a dialog, when what held it goes).
      if (inDialog(e.target) || inTimePanel(e.target) || document.querySelector(UP_ON_TOP)) return
      if (panelRef.current?.querySelector('[role="tooltip"]')) return
      e.preventDefault()
      const active = document.activeElement
      const wasIn = !active || active === document.body || rootRef.current?.contains(active)
      setOpen(false)
      if (wasIn) btnRef.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Opened, focus moves in, so Tab walks the preview and Esc folds it.
  useEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true })
  }, [open])

  return (
    <div
      ref={rootRef}
      className="ae-hp alr-tones"
      onPointerDownCapture={e => { press.current = e.nativeEvent }}
      onFocusCapture={e => { focusMark.current = e.nativeEvent }}
    >
      <button
        ref={btnRef}
        type="button"
        className={`hbtn ae-hp-btn${open ? ' open' : ''}${dim ? ' stale' : ''}${verdict.kind === 'error' ? ' error' : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        title={sentence}
        onClick={() => setOpen(o => !o)}
      >
        <span className="ae-hp-glyph" aria-hidden="true">
          {verdict.kind === 'error'
            ? <AlertTriangle />
            : points.length > 1 ? <Sparkline data={points} color={browserColor(0)} height={14} /> : <ChartLine />}
        </span>
        {/* Its name, for a screen reader only: the line and the verdict say it to the eye. */}
        <span className="sr-only">Preview: </span>
        <span className="ae-hp-verdict">{verdict.text}</span>
        {verdict.firingNow && (
          <span className={`ae-hp-now tone-${tone}`}>
            <span className="ae-hp-dot" aria-hidden="true" />firing now · {verdict.severity}
          </span>
        )}
        {verdict.suggestion && (
          <span className="ae-hp-tip">
            <Lightbulb aria-hidden="true" /><span className="ae-hp-tip-text">Suggests {verdict.suggestion}</span>
          </span>
        )}
        {/* An eye for what a press does: show the preview, or, struck through
            while it is open, hide it, as step 3's Reveal and Hide pair them
            (the user's calls, 2026-12-17; a chevron until then, which turned
            while open). */}
        {open ? <EyeOff className="ae-hp-eye" aria-hidden="true" /> : <Eye className="ae-hp-eye" aria-hidden="true" />}
      </button>
      <span className="sr-only" aria-live="polite">{said.result ? sentence : ''}</span>
      {open && (
        <PreviewLayer id={panelId} layerRef={panelRef}>
          <PreviewPanel
            result={said.result}
            stale={stale}
            rule={rule}
            view={said.view}
            win={said.win}
            nowSec={nowSec}
            onFocus={onFocus}
            destinationsText={destinationsText}
            // Applying the suggestion takes its button away once the new
            // answer comes; focus waits on the layer instead of falling out.
            onUseThreshold={t => { panelRef.current?.focus({ preventScroll: true }); onUseThreshold(t) }}
          />
        </PreviewLayer>
      )}
    </div>
  )
}

const isEl = el => el instanceof Element
// The page bar's time picker, its button or its panel: the preview's range.
const inTimePanel = el => isEl(el) && !!el.closest('.time-portal')
// A modal dialog over the page (the leave guard, the Expand modal): on top of
// the layer, not somewhere else, and it hands focus back when it closes.
const inDialog = el => isEl(el) && !!el.closest('[aria-modal="true"], .tw-modal-overlay')
const onTop = el => inDialog(el) || inTimePanel(el) || (isEl(el) && !!el.closest('.time-btn'))
// Any of those up over the page, wherever focus is.
const UP_ON_TOP = '[aria-modal="true"], .tw-modal-overlay, .time-portal'

// The layer under the box: as tall as the page's scrolling area and the
// window leave room for under the held row, scrolling inside itself past
// that. It is not portalled, unlike the dropdowns: it hangs from the held row,
// and fitting itself is what keeps it on screen. Mounted only while open, so
// the server render never meets its layout effect.
function PreviewLayer({ id, layerRef, children }) {
  useLayoutEffect(() => {
    const el = layerRef.current
    if (!el) return undefined
    const fit = e => {
      if (e?.type === 'scroll' && isEl(e.target) && el.contains(e.target)) return
      const area = el.closest('.svc-main')?.getBoundingClientRect().bottom ?? Infinity
      const bottom = Math.min(area, window.innerHeight)
      el.style.maxHeight = `${Math.max(240, bottom - el.getBoundingClientRect().top - 12)}px`
    }
    fit()
    window.addEventListener('resize', fit)
    window.addEventListener('scroll', fit, true)
    return () => {
      window.removeEventListener('resize', fit)
      window.removeEventListener('scroll', fit, true)
    }
  }, [layerRef])
  return (
    <div ref={layerRef} id={id} className="ae-hp-layer" role="dialog" aria-label="Preview" tabIndex={-1}>
      {children}
    </div>
  )
}
