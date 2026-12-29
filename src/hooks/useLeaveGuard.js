import { createElement, useCallback, useEffect, useRef, useState } from 'react'
import LeaveDialog from '@/components/alerts/shared/LeaveDialog'
import { formHistory, requestLeave, setLeaveGuard } from '@/utils/leaveGuard'

/**
 * A form that asks before unsaved work is lost, whichever way it is left:
 *
 *   const { leave, finish, finished, dialog } = useLeaveGuard({ dirty, title, body, home })
 *
 * While `dirty`, App's ways out (the sidebar, a handoff) ask through
 * utils/leaveGuard.js, closing the tab asks in the browser's own words, and the
 * browser's Back button is caught here. The form sends its own ways out, its
 * crumbs and Cancel, through `leave(go)`, goes on through `finish(go)` once it
 * has saved, and draws `dialog` (null until something asks).
 *
 * Both take `{ back: true }` for a form that returns to the page it was opened
 * from: they go back to that page's entry in the history rather than on to a
 * second one, and call `go` only when no page of the app is behind the form.
 *
 * A form on its way out stays on screen until the history has moved, and still
 * hears a press: `finished()` says it is, so a second Save is not a second item.
 *
 * `home` is where Back goes, once it has asked, from a form that is the first
 * thing its tab ever showed (a link opened in a new tab). Without it the form
 * stays.
 */
export function useLeaveGuard({ dirty, title, body, home }) {
  // What is waiting for an answer: `{ go }`, or `{ back: true }` for Back.
  const [ask, setAsk] = useState(null)
  const done = useRef(false)
  const place = useRef(null)
  // On first use, which is after the page is up: there is no history to read
  // where a page is only rendered.
  const form = useCallback(() => (place.current ??= formHistory()), [])

  const finish = useCallback((go, options) => {
    done.current = true
    form().leave(go, options)
  }, [form])
  const finished = useCallback(() => done.current, [])

  useEffect(() => {
    if (done.current) return undefined
    if (dirty) form().cover()
    // A form changed back to what it was has nothing to ask, but is still on
    // its copy, which App's ways out have to take off too.
    const remove = form().covered
      ? setLeaveGuard(proceed => (dirty ? setAsk({ go: proceed }) : finish(proceed)))
      : null
    // Not once the dialog has been answered: leaving can unload the page, to an
    // address opened before this app was, and would be asked about twice.
    const onBeforeUnload = (e) => {
      if (done.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    // Heard for as long as the form is up, changed or not: a Back pressed while
    // there was nothing to lose has used the copy up.
    const onPop = (e) => {
      if (!form().landed(e) || done.current || !dirty) return
      form().cover()
      setAsk({ back: true })
    }
    if (dirty) window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('popstate', onPop)
    return () => {
      remove?.()
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('popstate', onPop)
    }
  }, [dirty, form, finish])

  const leave = useCallback((go, options) => requestLeave(() => finish(go, options)), [finish])
  const onLeave = () => {
    setAsk(null)
    if (!ask.back) finish(ask.go)
    // On from the form's own entry, to whatever was open before it.
    else if (!form().alone) finish(() => window.history.back())
    else if (home) finish(home)
  }
  // Over whatever the form has open: a drawer is drawn above a page's dialogs.
  const dialog = ask && createElement('div', { className: 'cfg-dialog-layer' },
    createElement(LeaveDialog, { title, body, onStay: () => setAsk(null), onLeave }))
  return { leave, finish, finished, dialog }
}
