import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Lock, Save, Variable, X } from 'lucide-react'
import PageBar from '@/components/layout/PageBar'
import UndoMessage from '@/components/alerts/shared/UndoMessage'
import ConfirmDialog from '@/components/dashboards/ConfirmDialog'
import DashboardGrid from '@/components/dashboards/DashboardGrid'
import PanelCard from '@/components/dashboards/PanelCard'
import PanelEditor from '@/components/dashboards/PanelEditor'
import PanelPalette, { PanelTray, PANEL_DRAG_TYPE } from '@/components/dashboards/PanelPalette'
import AccessDrawer, { accessSummary } from '@/components/dashboards/AccessDrawer'
import { VariableBar, VariablesDrawer } from '@/components/dashboards/Variables'
import { usePanelHandoff } from '@/components/dashboards/usePanelHandoff'
import { useDashboards } from '@/hooks/useDashboards'
import {
  dashboardProblem, firstFreeSlot, newPanel, newPanelId, panelType, panelTypeLabel,
} from '@/utils/dashboards/model'
import { compactLayout, describeLayout, nudgeLayout, withPanelAt } from '@/utils/dashboards/layout'
import { zoomRange } from '@/utils/timeRange'
import { readVarValues } from '@/utils/dashboards/url'
import { dashboardUrl, DASHBOARDS_URL } from '@/utils/route'
import { requestLeave, setLeaveGuard } from '@/utils/leaveGuard'
import '@/components/dashboards/dashboards.css'

const isPlain = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
const DRAFT_KEY = id => `cubeapm.dashboards.draft:${id ?? 'new'}`
const blankDashboard = () => ({ id: null, title: '', config: {}, permissions: [], variables: [], panels: [] })

// The grid's layouts for the panels, carrying each type's minimum size, and
// back: a layout change touches only x, y, w and h.
const toLayouts = panels => panels.map(p => ({
  i: String(p.id), ...p.layout, minW: panelType(p.type)?.min?.w, minH: panelType(p.type)?.min?.h,
}))
const withLayouts = (panels, layouts) => {
  const by = new Map(layouts.map(l => [l.i, l]))
  return panels.map(p => {
    const l = by.get(String(p.id))
    return l ? { ...p, layout: { x: l.x, y: l.y, w: l.w, h: l.h } } : p
  })
}
const intParam = v => (v != null && /^\d{1,3}$/.test(v) ? Number(v) : null)

function readDraft(id) {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY(id))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
function writeDraft(id, value) {
  try {
    if (value) sessionStorage.setItem(DRAFT_KEY(id), JSON.stringify(value))
    else sessionStorage.removeItem(DRAFT_KEY(id))
  } catch {
    // The draft lives for this page view only.
  }
}

/**
 * The dashboard builder (study §3), new and edit. Pinned at the top: the
 * dashboard's name beside Save, and a toolbar with the add-panel
 * tray, Variables and Access. Below: the variable pickers as viewers will see
 * them, then the grid to arrange. Production keeps the name and Save at the
 * very bottom, under its palette and permissions, so adding a panel or saving
 * a long dashboard meant scrolling past every panel first.
 *
 * Adding: click a type in the tray (the panel goes in the first free space) or
 * drag it onto the grid (a placeholder of its size shows where it will land).
 * Arranging: drag a panel by its header, resize it from its corner, or focus
 * its grip and use the arrow keys (Shift to resize); every change is compacted
 * exactly as the grid draws it (utils/dashboards/layout.js), so what is saved
 * is what was on screen.
 *
 * The panel editor replaces the grid in place, as production's does, but under
 * its own URL (`?panel=new&type=scorecard`, `?panel=<id>`), and the unsaved
 * dashboard is kept in sessionStorage: a reload or Back no longer loses it
 * (study D16). Leaving with unsaved changes asks first. Saving opens the
 * dashboard (production lands on the list, D2).
 */
export default function DashboardEditorView({ dashboardId, goHome, timeRange, setTimeRange, setToast, onOpenLink }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { byId, actions } = useDashboards()
  const source = dashboardId == null ? null : byId(dashboardId)
  const cloneOf = location.state?.cloneOf

  const [initial] = useState(() => {
    if (source) return structuredClone(source)
    if (cloneOf != null) {
      const from = byId(cloneOf)
      if (from) return { ...structuredClone(from), id: null, title: `Copy of ${from.title}`, updatedAt: undefined }
    }
    return blankDashboard()
  })
  // A clone starts from the dashboard it copies, never from a leftover
  // unsaved "new" draft that happens to share its sessionStorage key.
  const [draft, setDraft] = useState(() => (cloneOf != null && !source ? initial : readDraft(dashboardId) ?? initial))
  const [varValues, setVarValues] = useState(() => readVarValues('', draft.variables))
  const [varsOpen, setVarsOpen] = useState(false)
  const [accessOpen, setAccessOpen] = useState(false)
  const [receiving, setReceiving] = useState(null)
  // { text, n }: n changes on every message, so the same sentence twice
  // (pressing an arrow at the grid's edge again) is announced twice.
  const [announce, setAnnounce] = useState({ text: '', n: 0 })
  const dragTypeRef = useRef(null)
  const [leaveAsk, setLeaveAsk] = useState(null)
  const [attempted, setAttempted] = useState(false)
  const done = useRef(false)
  const titleRef = useRef(null)

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(initial), [draft, initial])
  useEffect(() => { if (!done.current) writeDraft(dashboardId, dirty ? draft : null) }, [draft, dirty, dashboardId])

  useEffect(() => {
    if (!dirty || done.current) return undefined
    const remove = setLeaveGuard(proceed => setLeaveAsk(() => proceed))
    const onBeforeUnload = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => { remove(); window.removeEventListener('beforeunload', onBeforeUnload) }
  }, [dirty])

  // ?panel=new&type=… or ?panel=<id>: the panel editor.
  const params = new URLSearchParams(location.search)
  const panelParam = params.get('panel')
  const editing = useMemo(() => {
    if (!panelParam) return null
    if (panelParam === 'new') {
      const type = params.get('type')
      if (!panelType(type)) return null
      const panel = newPanel(type)
      // Dropped from the tray: the spot it was let go on rides in the URL.
      const x = intParam(params.get('x'))
      const y = intParam(params.get('y'))
      return x != null && y != null ? { ...panel, layout: { ...panel.layout, x, y, placed: true } } : panel
    }
    return draft.panels.find(p => String(p.id) === panelParam) ?? null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelParam, location.search])

  const set = patch => setDraft(d => ({ ...d, ...patch }))
  // Opening the editor pushes an entry, so Back returns to the grid; closing it
  // steps back over that entry rather than stacking a second copy of the grid.
  const openPanel = (param, type, at) => navigate({
    search: `?panel=${encodeURIComponent(param)}${type ? `&type=${type}` : ''}${at ? `&x=${at.x}&y=${at.y}` : ''}`,
  }, { state: { fromCanvas: true } })
  const closePanel = () => {
    pendingDrop.current = null
    return location.state?.fromCanvas ? navigate(-1) : navigate({ search: '' }, { replace: true })
  }

  // A panel added to the dashboard: where it was dropped, or else the first
  // free space, with everything compacted as the grid will draw it.
  const placed = (panels, panel, at) => {
    const { w, h } = panel.layout
    const spot = at ?? firstFreeSlot(panels.map(p => p.layout), w, h)
    const id = newPanelId()
    const t = panelType(panel.type)
    const layouts = withPanelAt(toLayouts(panels), { i: id, x: spot.x, y: spot.y, w, h, minW: t?.min?.w, minH: t?.min?.h })
    return withLayouts([...panels, { ...panel, id, layout: { x: spot.x, y: spot.y, w, h } }], layouts)
  }

  const savePanel = panel => {
    const drop = pendingDrop.current
    pendingDrop.current = null
    setDraft(d => {
      if (panel.id == null) {
        const { placed: dropped, ...layout } = panel.layout
        const spot = dropped ? { x: layout.x, y: layout.y } : null
        // The grid's own layout from the drop, when it is this drop's.
        const shown = spot && drop && drop.type === panel.type && drop.x === spot.x && drop.y === spot.y ? drop.others : null
        const base = shown ? d.panels.map(p => (shown[String(p.id)] ? { ...p, layout: shown[String(p.id)] } : p)) : d.panels
        return { ...d, panels: placed(base, { ...panel, layout }, spot) }
      }
      return { ...d, panels: d.panels.map(p => (p.id === panel.id ? panel : p)) }
    })
    closePanel()
  }

  const clonePanel = panel => setDraft(d => ({
    ...d, panels: placed(d.panels, { ...structuredClone(panel), title: `${panel.title} (copy)` }, null),
  }))
  const deletePanel = panel => {
    let before = null
    setDraft(d => {
      before = d.panels
      const rest = d.panels.filter(p => p.id !== panel.id)
      return { ...d, panels: withLayouts(rest, compactLayout(toLayouts(rest))) }
    })
    setToast?.(<UndoMessage text={`Removed "${panel.title}".`} onUndo={() => setDraft(d => ({ ...d, panels: before ?? d.panels }))} />)
  }

  // The keyboard's way to arrange (PanelCard's grip): one step, then a
  // sentence for a screen reader saying where the panel is now — or why it
  // could not go.
  const draftRef = useRef(draft)
  draftRef.current = draft
  const say = text => setAnnounce(a => ({ text, n: (a.n ?? 0) + 1 }))
  const onNudge = useCallback((panel, action) => {
    const name = panel.title || panelTypeLabel(panel.type)
    const out = nudgeLayout(toLayouts(draftRef.current.panels), String(panel.id), action)
    if (!out) {
      say(`${name} can't go ${{ left: 'further left', right: 'further right', up: 'higher', down: 'lower', wider: 'any wider', narrower: 'any narrower', taller: 'any taller', shorter: 'any shorter' }[action]}.`)
      return
    }
    say(`${name}: ${describeLayout(out.find(l => l.i === String(panel.id)))}.`)
    setDraft(d => ({ ...d, panels: withLayouts(d.panels, out) }))
  }, [])

  // A panel type dragged in from the tray: its size while it is over the grid
  // (anything else being dragged is refused), and the editor on drop.
  const dropSize = useCallback(e => {
    const type = dragTypeRef.current
    if (!type || !Array.from(e.dataTransfer?.types ?? []).includes(PANEL_DRAG_TYPE)) return false
    return { ...(panelType(type)?.size ?? { w: 6, h: 6 }) }
  }, [])
  // The grid as it stood at the drop, kept until the editor adds the panel (or
  // is cancelled): the new panel takes the placeholder's spot and the others
  // the places they had been nudged to, so the result is what was shown.
  const pendingDrop = useRef(null)
  const onDropPanel = useCallback((at, others) => {
    const type = dragTypeRef.current
    dragTypeRef.current = null
    setReceiving(null)
    if (!type) return
    pendingDrop.current = { type, x: at.x, y: at.y, others }
    openPanel('new', type, { x: at.x, y: at.y })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const onLayout = useCallback(map => {
    setDraft(d => {
      let changed = false
      const panels = d.panels.map(p => {
        const l = map[String(p.id)]
        if (!l || (l.x === p.layout.x && l.y === p.layout.y && l.w === p.layout.w && l.h === p.layout.h)) return p
        changed = true
        return { ...p, layout: l }
      })
      return changed ? { ...d, panels } : d
    })
  }, [])

  const handoff = usePanelHandoff({
    variables: draft.variables,
    varValues,
    onOpenLink: link => requestLeave(() => { done.current = true; onOpenLink?.(link) }),
    onEdit: p => openPanel(String(p.id)),
    onClone: clonePanel,
    onDelete: deletePanel,
  })
  const onZoom = useCallback((minMs, maxMs) => {
    const next = zoomRange(minMs, maxMs, { notAfterMs: Date.now() })
    if (next) setTimeRange(next)
  }, [setTimeRange])

  const problem = dashboardProblem(draft)
  const save = () => {
    setAttempted(true)
    if (problem) { if (!draft.title.trim()) titleRef.current?.focus(); return }
    const { dashboard } = actions.save({ ...draft, title: draft.title.trim() })
    done.current = true
    writeDraft(dashboardId, null)
    setToast?.(`Saved "${dashboard.title}".`)
    navigate(dashboardUrl(dashboard.id))
  }
  const leave = goFn => requestLeave(() => { done.current = true; writeDraft(dashboardId, null); goFn() })
  const cancel = () => leave(() => navigate(source ? dashboardUrl(source.id) : DASHBOARDS_URL))
  const crumb = url => e => { if (!isPlain(e)) return; e.preventDefault(); leave(() => navigate(url)) }
  const crumbHome = e => { if (!isPlain(e)) return; e.preventDefault(); leave(goHome) }

  const heading = source ? `Edit · ${source.title}` : cloneOf != null && initial.title ? initial.title : 'New dashboard'

  const crumbs = (
    <>
      <a href="/" onClick={crumbHome}>CubeAPM</a>
      <span className="sep">/</span>
      <a href={DASHBOARDS_URL} onClick={crumb(DASHBOARDS_URL)}>Dashboards</a>
      <span className="sep">/</span>
      {editing ? (
        <>
          <a href={location.pathname} onClick={e => { if (!isPlain(e)) return; e.preventDefault(); closePanel() }}>{draft.title || heading}</a>
          <span className="sep">/</span>
          <span className="current">{editing.id == null ? `Add ${panelTypeLabel(editing.type)}` : `Edit ${editing.title || panelTypeLabel(editing.type)}`}</span>
        </>
      ) : <span className="current">{heading}</span>}
    </>
  )

  return (
    <>
      <PageBar timeRange={timeRange} setTimeRange={setTimeRange}>{crumbs}</PageBar>
      {editing ? (
        <div className="dbd-page">
          <PanelEditor
            key={panelParam}
            initialPanel={editing}
            variables={draft.variables}
            varValues={varValues}
            range={timeRange}
            onSave={savePanel}
            onCancel={closePanel}
            onOpenLink={onOpenLink}
          />
        </div>
      ) : panelParam ? (
        <div className="dbd-page"><p className="dbd-list-none" role="status">That panel isn't on this dashboard. <button type="button" className="hbtn small" onClick={closePanel}>Back to the dashboard</button></p></div>
      ) : (
        <div className="dbd-page">
          <div className="dbd-builder-top">
            <div className="dbd-builder-head">
              <span className="dbd-field grow">
                <label htmlFor="dbd-title">Dashboard title</label>
                <input
                  id="dbd-title"
                  ref={titleRef}
                  className="dbp-input big"
                  value={draft.title}
                  placeholder="e.g. Payments pipeline monitor"
                  aria-invalid={attempted && !draft.title.trim()}
                  onChange={e => set({ title: e.target.value })}
                />
              </span>
              <span className="dbd-builder-actions">
                {attempted && problem && <span className="dbe-problem" role="alert">{problem}</span>}
                <button type="button" className="hbtn" onClick={cancel}><X aria-hidden="true" />Cancel</button>
                <button type="button" className="hbtn primary" onClick={save}><Save aria-hidden="true" />Save dashboard</button>
              </span>
            </div>
            <div className="dbd-toolbar">
              {draft.panels.length > 0
                ? <PanelTray onAdd={type => openPanel('new', type)} onDragState={setReceiving} dragTypeRef={dragTypeRef} />
                : <span className="dbd-hint">Start with a panel below; the add-panel tray stays here once there is one.</span>}
              <span className="dbd-toolbar-right">
                <button type="button" className={`hbtn small${draft.variables.length ? ' brand-lit' : ''}`} onClick={() => setVarsOpen(true)}>
                  <Variable aria-hidden="true" />Variables{draft.variables.length ? ` · ${draft.variables.length}` : ''}
                </button>
                <button type="button" className="hbtn small" onClick={() => setAccessOpen(true)}>
                  <Lock aria-hidden="true" />Access · {accessSummary(draft)}
                </button>
              </span>
            </div>
          </div>

          <VariableBar variables={draft.variables} values={varValues} onValues={setVarValues} range={timeRange} />

          {draft.panels.length > 0 ? (
            <>
              <p className="dbd-hint dbd-arrange-hint">
                Drag a panel by its header to move it and by its bottom-right corner to resize it.
                {' '}With the keyboard, focus a panel's grip and use <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> to move it, <kbd>Shift</kbd> + arrows to resize it.
              </p>
              <p id="dbd-grip-help" className="sr-only">
                Arrow keys move the panel a column left or right, or past the panel above or below it. Shift with an arrow key makes it narrower, wider, shorter or taller.
              </p>
              <div className="sr-only" role="status" aria-live="polite">{announce.text}{announce.n % 2 ? '\u200b' : ''}</div>
              <DashboardGrid
                panels={draft.panels}
                editing
                onLayout={onLayout}
                receiving={receiving}
                dropSize={dropSize}
                onDropPanel={onDropPanel}
                renderPanel={(p, state) => (
                  <PanelCard panel={p} mode="edit" range={timeRange} variables={draft.variables} varValues={varValues} onZoom={onZoom} onAction={handoff} onOpenLink={onOpenLink} onNudge={onNudge} resizing={state.resizing} />
                )}
              />
            </>
          ) : (
            <PanelPalette onAdd={type => openPanel('new', type)} />
          )}
        </div>
      )}

      {varsOpen && (
        <VariablesDrawer
          variables={draft.variables}
          range={timeRange}
          onChange={variables => { set({ variables }); setVarValues(v => ({ ...readVarValues('', variables), ...Object.fromEntries(Object.entries(v).filter(([k]) => variables.some(x => x.name === k))) })) }}
          onClose={() => setVarsOpen(false)}
        />
      )}
      {accessOpen && <AccessDrawer dashboard={draft} onChange={set} onClose={() => setAccessOpen(false)} />}
      {leaveAsk && (
        <ConfirmDialog
          title="Discard changes to this dashboard?"
          confirmLabel="Discard changes"
          cancelLabel="Keep editing"
          danger
          onConfirm={() => { const go = leaveAsk; setLeaveAsk(null); done.current = true; writeDraft(dashboardId, null); go() }}
          onCancel={() => setLeaveAsk(null)}
        >
          <p>Nothing you changed here has been saved. Leaving now loses it.</p>
        </ConfirmDialog>
      )}
    </>
  )
}
