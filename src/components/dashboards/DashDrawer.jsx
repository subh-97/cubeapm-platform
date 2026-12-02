import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { trapTab } from '@/utils/focusTrap'

/**
 * The right-hand drawer every dashboard setting opens in: Variables,
 * Thresholds, Value Mappings. It closes the three ways a drawer should — ✕,
 * Escape, and Done — where production's offer only Done, and its Clear does
 * not close (study D5). A click outside does NOT close it: these drawers hold
 * half-typed rows, and losing them to a stray click is what production does to
 * a variable mid-edit. Focus moves in on open and back to the opener on close.
 *
 *   title, description   the head and the help line under it
 *   onClose              ✕, Escape and Done all call it; edits apply live
 *   onClear              optional: a Clear that empties the drawer's list
 */
export default function DashDrawer({ title, description, onClose, onClear, clearLabel = 'Clear', children, width = 520 }) {
  const ref = useRef(null)
  const opener = useRef(typeof document === 'undefined' ? null : document.activeElement)
  useEffect(() => {
    // The first control marked for it, else the drawer itself. (Not
    // `a?.focus() ?? b.focus()`: focus() returns undefined, so that always
    // ran the second and took focus straight back to the drawer.)
    const target = ref.current?.querySelector('[data-autofocus]')
    ;(target ?? ref.current)?.focus()
    const back = opener.current
    return () => back?.focus?.()
  }, [])

  return createPortal(
    <div className="dbd-drawer-layer">
      <div className="dbd-drawer-backdrop" aria-hidden="true" />
      <aside
        ref={ref}
        className="dbd-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        style={{ width }}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } else trapTab(e) }}
      >
        <div className="dbd-drawer-head">
          <button type="button" className="dbp-icon-btn" aria-label={`Close ${title}`} title="Close" onClick={onClose}><X aria-hidden="true" /></button>
          <h2>{title}</h2>
          <span className="dbd-drawer-head-actions">
            {onClear && <button type="button" className="hbtn small" onClick={onClear}>{clearLabel}</button>}
            <button type="button" className="hbtn primary small" onClick={onClose}>Done</button>
          </span>
        </div>
        <div className="dbd-drawer-body">
          {description && <p className="dbd-drawer-desc">{description}</p>}
          {children}
        </div>
      </aside>
    </div>,
    document.body,
  )
}
