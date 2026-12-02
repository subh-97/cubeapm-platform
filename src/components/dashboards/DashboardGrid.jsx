import { useCallback, useMemo, useState } from 'react'
import GridLayout, { WidthProvider } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import 'react-resizable/css/styles.css'
import { GRID, panelType } from '@/utils/dashboards/model'

const Grid = WidthProvider(GridLayout)

// Room under the last row while editing: somewhere to drop a panel type that
// should go at the bottom, which the grid could not otherwise receive (it is
// only as tall as its panels).
const DROP_ROOM = 120
const DROPPING_ID = '__dropping-elem__'

/**
 * The dashboard's grid: production's react-grid-layout with production's
 * props (study §4) — 12 columns, 32px rows, 8px gaps, vertical compaction, a
 * panel dragged by its header and resized from its bottom-right corner. Locked
 * in view mode. A panel's buttons sit in `.dbp-nodrag`, so pressing one never
 * starts a drag.
 *
 * While editing it also:
 *   - shows the 12 columns as guides whenever something is being dragged,
 *     resized or dropped, so where a panel will land is never a guess;
 *   - tells the panel being resized its size as it changes (`state.resizing`
 *     handed to `renderPanel`), for the card's "6 of 12 · 8 rows" readout;
 *   - receives a panel type dragged in from the add-panel tray: `receiving`
 *     names the type's label while such a drag is on, `dropSize(e)` gives its
 *     size (or false for anything else being dragged — a file, a link), and
 *     `onDropPanel({ x, y, w, h }, others)` gets where it was let go and where
 *     every other panel stood at that moment.
 *
 * `onLayout` receives { [panelId]: { x, y, w, h } } after a drag or resize
 * ends; the compaction a mount does on its own is not reported.
 */
export default function DashboardGrid({ panels, editing = false, onLayout, renderPanel, receiving = null, dropSize, onDropPanel }) {
  const [interacting, setInteracting] = useState(false)
  const [resizing, setResizing] = useState(null)

  const layout = useMemo(() => panels.map(p => {
    const t = panelType(p.type)
    return { i: String(p.id), ...p.layout, minW: t?.min?.w ?? 1, minH: t?.min?.h ?? 2 }
  }), [panels])

  const report = useCallback(next => {
    setInteracting(false)
    setResizing(null)
    if (!onLayout) return
    const out = {}
    for (const l of next) if (l.i !== DROPPING_ID) out[l.i] = { x: l.x, y: l.y, w: l.w, h: l.h }
    onLayout(out)
  }, [onLayout])

  // The layout the grid was showing as the type was let go — the spot, and
  // any panel it nudged down to make room — handed over whole, so the panel
  // the editor adds lands exactly where its placeholder was.
  const onDrop = useCallback((dropped, item) => {
    setInteracting(false)
    if (!item || !onDropPanel) return
    const others = {}
    for (const l of dropped ?? []) if (l.i !== DROPPING_ID) others[l.i] = { x: l.x, y: l.y, w: l.w, h: l.h }
    onDropPanel({ x: item.x, y: item.y, w: item.w, h: item.h }, others)
  }, [onDropPanel])

  const guides = editing && (interacting || !!receiving)
  return (
    <Grid
      className={`dbd-grid${editing ? ' editing' : ''}${guides ? ' guides' : ''}${receiving ? ' receiving' : ''}`}
      style={editing ? { boxSizing: 'content-box', paddingBottom: DROP_ROOM, '--drop-label': JSON.stringify(receiving ? `Drop to add ${receiving}` : '') } : undefined}
      layout={layout}
      cols={GRID.cols}
      rowHeight={GRID.rowHeight}
      margin={GRID.margin}
      containerPadding={GRID.containerPadding}
      compactType={GRID.compactType}
      isDraggable={editing}
      isResizable={editing}
      isDroppable={editing && !!onDropPanel}
      onDropDragOver={e => dropSize?.(e) ?? false}
      onDrop={onDrop}
      draggableHandle=".dbp-drag"
      draggableCancel=".dbp-nodrag"
      resizeHandles={GRID.resizeHandles}
      useCSSTransforms
      onDragStart={(_l, old) => { if (old?.i !== DROPPING_ID) setInteracting(true) }}
      onResizeStart={(_l, old) => { setInteracting(true); setResizing({ i: old.i, w: old.w, h: old.h }) }}
      onResize={(_l, _old, next) => setResizing(r => (r && r.w === next.w && r.h === next.h ? r : { i: next.i, w: next.w, h: next.h }))}
      onDragStop={report}
      onResizeStop={report}
    >
      {panels.map(p => (
        <div key={String(p.id)}>
          {renderPanel(p, { resizing: resizing && resizing.i === String(p.id) ? resizing : null })}
        </div>
      ))}
    </Grid>
  )
}
