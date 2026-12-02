import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, Compass, Copy, Download, Pencil, Trash2 } from 'lucide-react'

const ICONS = { edit: Pencil, clone: Copy, delete: Trash2, alert: Bell, explore: Compass, csv: Download }

/**
 * A panel's ⋮ (study §6), on the card menu's look and keyboard (CardMenu):
 * Edit, Clone and Delete while the dashboard is being edited, then Create Alert
 * and Explore — once per query where a panel has several — and Download CSV on
 * a table. `items` is [{ id, label, icon, danger? } | { sep: true }].
 */
export default function PanelMenu({ title, items, onAction }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const [hl, setHl] = useState(-1)
  const btnRef = useRef(null)
  const menuRef = useRef(null)
  const options = items.filter(i => !i.sep)

  const close = useCallback(({ refocus } = {}) => {
    setOpen(false)
    setHl(-1)
    if (refocus) btnRef.current?.focus()
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const h = menuRef.current?.offsetHeight ?? 0
    const below = window.innerHeight - r.bottom - 8
    setPos({
      right: Math.max(8, window.innerWidth - r.right),
      ...(h > below && r.top > h ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    })
  }, [open, items.length])

  useEffect(() => { if (open) menuRef.current?.focus() }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onDown = e => {
      if (menuRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return
      close()
    }
    const onScroll = () => close()
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open, close])

  const choose = item => { close({ refocus: true }); onAction?.(item) }
  const onKeyDown = e => {
    if (e.key === 'Escape') { e.preventDefault(); close({ refocus: true }) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHl(i => Math.min(i + 1, options.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHl(i => Math.max(i - 1, 0)) }
    else if ((e.key === 'Enter' || e.key === ' ') && hl >= 0) { e.preventDefault(); choose(options[hl]) }
    else if (e.key === 'Tab') close()
  }

  const name = title ? `${title} options` : 'Panel options'
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`card-menu-btn${open ? ' open' : ''}`}
        title={name}
        aria-label={name}
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={e => e.stopPropagation()}
        onClick={e => { e.stopPropagation(); setOpen(o => !o); setHl(-1) }}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHl(0) } }}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" />
        </svg>
      </button>
      {/* Portaled: the grid moves panels with CSS transforms, and a fixed
          element inside a transformed one is fixed to IT, not to the screen. */}
      {open && createPortal(
        <div
          ref={menuRef}
          className="card-menu-panel"
          role="menu"
          aria-label={name}
          tabIndex={-1}
          style={{ position: 'fixed', zIndex: 500, ...(pos ?? { top: -9999, right: 0 }) }}
          onKeyDown={onKeyDown}
          onMouseDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
        >
          {items.map((item, i) => {
            if (item.sep) return <div key={`sep-${i}`} className="card-menu-sep" />
            const Icon = ICONS[item.icon] ?? Compass
            const idx = options.indexOf(item)
            return (
              <div
                key={item.id}
                role="menuitem"
                tabIndex={-1}
                className={`card-menu-item${idx === hl ? ' hl' : ''}${item.danger ? ' danger' : ''}`}
                onMouseEnter={() => setHl(idx)}
                onClick={() => choose(item)}
              >
                <Icon aria-hidden="true" strokeWidth={1.8} />
                {item.label}
              </div>
            )
          })}
        </div>,
        document.body,
      )}
    </>
  )
}
