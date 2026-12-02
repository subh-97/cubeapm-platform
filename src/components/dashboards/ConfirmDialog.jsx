import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { trapTab } from '@/utils/focusTrap'

/**
 * A yes/no question over the page: delete a dashboard, discard an edit. Cancel
 * takes focus first, so an Enter pressed out of habit does not destroy
 * anything; Escape and the backdrop cancel; focus returns to the opener.
 */
export default function ConfirmDialog({ title, children, confirmLabel, cancelLabel = 'Cancel', danger = false, onConfirm, onCancel }) {
  const cancelRef = useRef(null)
  const titleId = useId()
  useEffect(() => {
    const opener = document.activeElement
    cancelRef.current?.focus()
    return () => opener?.focus?.()
  }, [])
  return createPortal(
    <div className="tw-modal-overlay" onClick={onCancel}>
      <div
        className="tw-modal dbd-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); onCancel() } else trapTab(e) }}
      >
        <h2 id={titleId}>{title}</h2>
        <div className="dbd-dialog-body">{children}</div>
        <div className="dbd-dialog-foot">
          <button ref={cancelRef} type="button" className="hbtn" onClick={onCancel}>{cancelLabel}</button>
          <button type="button" className={`hbtn ${danger ? 'danger-solid' : 'primary'}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
