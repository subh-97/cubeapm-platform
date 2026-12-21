import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, X, AlertTriangle, GripVertical } from 'lucide-react'
import { trapTab } from '@/utils/focusTrap'
import { substituteVariables, queryText, panelTypeLabel } from '@/utils/dashboards/model'
import { usePanelData } from './usePanelData'
import { queryName, tableModel, tableCsv } from './panelSeries'
import PanelMenu from './PanelMenu'
import LinePanel from './panels/LinePanel'
import ScorecardPanel from './panels/ScorecardPanel'
import TablePanel from './panels/TablePanel'
import LogsPanel from './panels/LogsPanel'
import { BarPanel, PiePanel, TreemapPanel } from './panels/CategoryPanels'
import { renderMarkdown } from './markdown'

function downloadText(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/** The box's content height, kept current as the grid resizes the panel. */
function useBoxHeight() {
  const ref = useRef(null)
  const [h, setH] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const read = () => setH(Math.floor(el.clientHeight))
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, h]
}

/** What a panel's ⋮ offers (study §6): edit actions, then each query's handoffs. */
export function panelMenuItems(panel, { editing }) {
  const items = []
  if (editing) {
    items.push({ id: 'edit', label: 'Edit', icon: 'edit' }, { id: 'clone', label: 'Clone', icon: 'clone' }, { id: 'delete', label: 'Delete', icon: 'delete', danger: true })
  }
  const queries = (panel.config?.queries ?? []).map((q, i) => ({ q, i })).filter(({ q }) => !q.hidden && queryText(q).trim())
  if (queries.length) {
    if (items.length) items.push({ sep: true })
    for (const { q, i } of queries) {
      const suffix = queries.length > 1 ? ` - ${queryName(q, i)}` : ''
      items.push({ id: `alert:${i}`, label: `Create Alert${suffix}`, icon: 'alert', queryIndex: i })
      items.push({ id: `explore:${i}`, label: `Explore${suffix}`, icon: 'explore', queryIndex: i })
    }
    if (panel.type === 'table') items.push({ id: 'csv', label: 'Download CSV', icon: 'csv' })
  }
  return items
}

/** The body a panel type draws. */
export function PanelBody({ panel, data, height, onZoom, onOpenLink }) {
  if (panel.type === 'markdown') {
    const md = panel.config?.markdown ?? {}
    return (
      <div className="dbp-md" style={{ fontSize: `${Number(md.fontSize) || 14}px` }}>
        {String(md.text ?? '').trim() ? renderMarkdown(md.text) : <p className="dbp-muted">Nothing written yet.</p>}
      </div>
    )
  }
  if (!data.results.length) {
    // Idle is "nothing to run" (every query hidden or empty), not a wait.
    if (data.status === 'loading') return <div className="dbp-loading" role="status"><span className="dbp-spin" aria-hidden="true" />Loading</div>
    return <div className="dbp-empty">{data.status === 'idle' ? 'Nothing to show: every query is empty or hidden' : 'No data for this window'}</div>
  }
  const failed = data.results.filter(r => r.error)
  if (failed.length === data.results.length) {
    return (
      <div className="dbp-error" role="alert">
        <AlertTriangle aria-hidden="true" />
        <span>{failed[0].error}</span>
      </div>
    )
  }
  // A result carries the query it was fetched for; titles, units and colours
  // are read from the panel as it is NOW, so editing them needs no new fetch.
  const queries = panel.config?.queries ?? []
  const ok = { ...data, results: data.results.filter(r => !r.error).map(r => ({ ...r, query: { ...r.query, ...(queries[r.index] ?? {}) } })) }
  const props = { panel, data: ok, height, onZoom, onOpenLink }
  switch (panel.type) {
    case 'linechart': return <LinePanel {...props} />
    case 'scorecard': return <ScorecardPanel {...props} />
    // Keyed on its default sort, which seeds the table's sort state: changing
    // it in the editor redraws the preview in the new order.
    case 'table': return <TablePanel key={panel.config?.defaultSortCol ?? 0} {...props} />
    case 'logs': return <LogsPanel {...props} />
    case 'bar_horizontal': return <BarPanel {...props} />
    case 'pie': return <PiePanel {...props} />
    case 'treemap': return <TreemapPanel {...props} />
    default: return <div className="dbp-empty">{panelTypeLabel(panel.type)} panels are not supported</div>
  }
}

/** A panel body in a box it measures, so each chart is drawn at its real height. */
function MeasuredBody({ className, ...props }) {
  const [ref, h] = useBoxHeight()
  return <div ref={ref} className={className}>{h > 0 && <PanelBody {...props} height={h} />}</div>
}

function ExpandModal({ title, onClose, children }) {
  const closeRef = useRef(null)
  const back = useRef(typeof document === 'undefined' ? null : document.activeElement)
  useEffect(() => {
    closeRef.current?.focus()
    const opener = back.current
    return () => opener?.focus?.()
  }, [])
  return createPortal(
    <div className="dbp-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div
        className="dbp-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } else trapTab(e) }}
      >
        <div className="dbp-modal-head">
          <h2>{title}</h2>
          <button ref={closeRef} type="button" className="dbp-icon-btn" aria-label="Close" title="Close" onClick={onClose}><X aria-hidden="true" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/**
 * One panel on a dashboard: a header in one style for every type (production
 * has three, study D7) holding the title, Expand and the ⋮; then the body,
 * sized to whatever the grid gives it. While the dashboard is edited the header
 * is the drag handle (a grip says so), and its buttons are kept out of the drag.
 *
 *   mode      'view' | 'edit' | 'preview' (the panel editor: no menu, no drag)
 *   onAction  (item, panel) for the ⋮
 *   data      a result already fetched (usePanelData), for the editor's preview
 *   onNudge   (panel, action) — editing: the grip is a button, and from the
 *             keyboard the arrows move the panel and Shift+arrows resize it
 *             (utils/dashboards/layout.js nudgeLayout's actions)
 *   resizing  { w, h } while the grid is resizing this panel: the readout
 */
const NUDGE_KEYS = {
  ArrowLeft: ['left', 'narrower'],
  ArrowRight: ['right', 'wider'],
  ArrowUp: ['up', 'shorter'],
  ArrowDown: ['down', 'taller'],
}

export default function PanelCard({ panel, mode = 'view', range, variables, varValues, runId, onZoom, onAction, onOpenLink, data: given, onNudge, resizing }) {
  // The panel editor fetches once for its preview and its Labels options, and
  // hands the result in; anywhere else the card fetches its own.
  const own = usePanelData(panel, range, { variables, varValues, runId, enabled: !given })
  const data = given ?? own
  const [expanded, setExpanded] = useState(false)
  const title = substituteVariables(panel.title || '', variables, varValues)
  const editing = mode === 'edit'
  const items = mode === 'preview' ? [] : panelMenuItems(panel, { editing })
  const onItem = useCallback(item => {
    // A table's CSV is what the card is showing, so the card writes it.
    if (item.id === 'csv') {
      downloadText(`${(title || 'table').replace(/[^\w.-]+/g, '_')}.csv`, tableCsv(tableModel(data.results.filter(r => !r.error), { formula: panel.config?.legend?.formula ?? 'avg', labelKey: panel.config?.legend?.label?.[0] ?? '' })))
      return
    }
    onAction?.(item, panel)
  }, [onAction, panel, data.results, title])
  const loadingOver = data.status === 'loading' && data.results.length > 0
  const isScore = panel.type === 'scorecard'

  return (
    <section
      className={`dbp-card type-${panel.type}${editing ? ' editing' : ''}`}
      aria-label={title || panelTypeLabel(panel.type)}
      // A text panel's title stands well over its text, whatever size the
      // text is set to (the user's call, 2026-12-22): see .type-markdown.
      style={panel.type === 'markdown' ? { '--dbp-md-size': `${Number(panel.config?.markdown?.fontSize) || 14}px` } : undefined}
    >
      <header className={`dbp-head${editing ? ' dbp-drag' : ''}`}>
        {editing && (
          <button
            type="button"
            className="dbp-grip"
            aria-label={`Move or resize ${title || 'panel'}`}
            aria-describedby="dbd-grip-help"
            title="Drag to move · focus and use the arrow keys to move, Shift+arrows to resize"
            onKeyDown={e => {
              const pair = NUDGE_KEYS[e.key]
              if (!pair || e.altKey || e.metaKey || e.ctrlKey) return
              e.preventDefault()
              onNudge?.(panel, pair[e.shiftKey ? 1 : 0])
            }}
          >
            <GripVertical aria-hidden="true" />
          </button>
        )}
        <h3 className="dbp-title" title={title}>{title || <span className="dbp-muted">Untitled {panelTypeLabel(panel.type).toLowerCase()}</span>}</h3>
        {loadingOver && <span className="dbp-spin small" role="status" aria-label="Refreshing" />}
        <span className="dbp-actions dbp-nodrag">
          {panel.type !== 'markdown' && (
            <button type="button" className="card-expand-btn" title={`Expand ${title || 'panel'}`} aria-label={`Expand ${title || 'panel'}`} aria-haspopup="dialog" onClick={() => setExpanded(true)}>
              <Maximize2 aria-hidden="true" />
            </button>
          )}
          {items.length > 0 && <PanelMenu title={title} items={items} onAction={onItem} />}
        </span>
      </header>
      <MeasuredBody className={`dbp-body${isScore ? ' score' : ''}${data.stale ? ' stale' : ''}`} panel={panel} data={data} onZoom={onZoom} onOpenLink={onOpenLink} />
      {resizing && (
        <span className="dbp-size" aria-hidden="true">{resizing.w} of 12 columns · {resizing.h} rows</span>
      )}
      {expanded && (
        <ExpandModal title={title || panelTypeLabel(panel.type)} onClose={() => setExpanded(false)}>
          <MeasuredBody className={`dbp-modal-body${isScore ? ' score' : ''}`} panel={panel} data={data} onZoom={onZoom} onOpenLink={onOpenLink} />
        </ExpandModal>
      )}
    </section>
  )
}
