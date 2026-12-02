import { GripVertical, Plus } from 'lucide-react'
import { PANEL_TYPES } from '@/utils/dashboards/model'

// A small picture of what each type draws, in the chart palette's blues and
// neutrals (production's tiles are a red "22" and a green pie, study §3 —
// severity hues on things that are not severities, rule 2).
const PICTURES = {
  linechart: <polyline points="4,30 14,18 22,24 32,10 40,16 52,6" fill="none" strokeWidth="2.2" className="ln" />,
  scorecard: <text x="28" y="27" textAnchor="middle" className="num">42</text>,
  table: <g className="grid"><rect x="6" y="6" width="44" height="26" rx="2" fill="none" /><path d="M6 13h44M6 20h44M6 27h44M24 6v26" /></g>,
  logs: <g className="logs"><path d="M6 9h4M14 9h30M6 16h4M14 16h24M6 23h4M14 23h32M6 30h4M14 30h20" /></g>,
  markdown: <text x="28" y="27" textAnchor="middle" className="md">Md</text>,
  bar_horizontal: <g className="bars"><rect x="6" y="6" width="40" height="5" rx="1" /><rect x="6" y="15" width="28" height="5" rx="1" /><rect x="6" y="24" width="16" height="5" rx="1" /></g>,
  pie: <g className="pie"><circle cx="28" cy="19" r="13" /><path d="M28 19V6a13 13 0 0 1 12.4 9z" className="slice" /></g>,
  treemap: <g className="tiles"><rect x="6" y="6" width="24" height="26" rx="1" /><rect x="32" y="6" width="18" height="14" rx="1" /><rect x="32" y="22" width="8" height="10" rx="1" /><rect x="42" y="22" width="8" height="10" rx="1" /></g>,
}

const Picture = ({ type }) => <svg className="dbd-pic" viewBox="0 0 56 38" aria-hidden="true">{PICTURES[type]}</svg>

/** The MIME type a panel type travels under while dragged from the tray. */
export const PANEL_DRAG_TYPE = 'application/x-cubeapm-panel-type'

/**
 * An empty dashboard's main content: the eight panel types as large tiles,
 * each opening the panel editor for it (study §3).
 */
export default function PanelPalette({ onAdd }) {
  return (
    <section className="dbd-palette empty" aria-labelledby="dbd-palette-h">
      <h2 id="dbd-palette-h">Add your first panel</h2>
      <p className="dbd-hint">Pick what the panel shows. You choose its query next, and see it drawn before you add it.</p>
      <div className="dbd-palette-grid">
        {PANEL_TYPES.map(t => (
          <button key={t.type} type="button" className="dbd-tile" onClick={() => onAdd(t.type)}>
            <Picture type={t.type} />
            <span><Plus aria-hidden="true" />{t.label}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/**
 * The add-panel tray, pinned under the builder's title bar once the dashboard
 * has panels, so adding one never means scrolling past all the others to the
 * bottom (where production keeps its palette, study §3).
 *
 * Each type is a button and a drag source at once. Clicked (or pressed from
 * the keyboard), it opens the panel editor and the panel goes into the first
 * free space. Dragged onto the grid, a placeholder of the type's size shows
 * where it will land, and letting go opens the editor for a panel in that
 * spot. `onDragState(label | null)` tells the grid a drag has started or ended.
 */
export function PanelTray({ onAdd, onDragState, dragTypeRef }) {
  return (
    <div className="dbd-tray" role="group" aria-labelledby="dbd-tray-h">
      <span id="dbd-tray-h" className="dbd-tray-h">Add panel</span>
      <div className="dbd-tray-items">
        {PANEL_TYPES.map(t => (
          <button
            key={t.type}
            type="button"
            className="dbd-chip-btn"
            draggable
            title={`${t.label}: click to add it in the first free space, or drag it to where it should go`}
            onClick={() => onAdd(t.type)}
            onDragStart={e => {
              e.dataTransfer.setData(PANEL_DRAG_TYPE, t.type)
              e.dataTransfer.setData('text/plain', t.label)
              e.dataTransfer.effectAllowed = 'copy'
              if (dragTypeRef) dragTypeRef.current = t.type
              onDragState?.(t.label)
            }}
            onDragEnd={() => {
              if (dragTypeRef) dragTypeRef.current = null
              onDragState?.(null)
            }}
          >
            <GripVertical className="dbd-chip-grip" aria-hidden="true" />
            <Picture type={t.type} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
