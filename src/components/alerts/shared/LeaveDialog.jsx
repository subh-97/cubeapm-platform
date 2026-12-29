import { useRef } from 'react'
import AlertDialog from './AlertDialog'

/**
 * Asking before something is lost: unsaved changes on the way out of a form
 * (hooks/useLeaveGuard.js), unless told otherwise. `title` asks about the thing
 * being edited, by name of its kind; `stay` and `go` are the two answers. Focus
 * starts on the one that keeps things as they are, so an Enter pressed out of
 * habit loses nothing.
 */
export default function LeaveDialog({
  title = 'Discard changes?', body = 'Nothing you changed here has been saved. Leaving now loses it.',
  stay = 'Keep editing', go = 'Discard changes', onStay, onLeave,
}) {
  const stayRef = useRef(null)
  return (
    <AlertDialog
      title={title}
      onCancel={onStay}
      initialFocus={stayRef}
      footer={(
        <>
          <button ref={stayRef} type="button" className="hbtn" onClick={onStay}>{stay}</button>
          <button type="button" className="hbtn alr-btn-danger" onClick={onLeave}>{go}</button>
        </>
      )}
    >
      <p className="alr-dialog-text">{body}</p>
    </AlertDialog>
  )
}
