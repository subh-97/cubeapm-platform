// One page with unsaved work, and everything that would leave it asking first.
//
// The app runs on a plain BrowserRouter, which has no blocker: react-router's
// `useBlocker` needs a data router. So the page that holds a draft registers a
// guard here, and App's own ways out — the sidebar, the crumbs, a handoff —
// go through `requestLeave`, which either leaves at once or lets the guard ask
// and call `proceed` if the answer is yes. The page covers what App cannot
// see itself: the browser's Back button and closing the tab.

let guard = null

/**
 * Register the guard: `(proceed) => void`, called instead of leaving. Returns
 * the function that removes it, which removes only this guard.
 */
export function setLeaveGuard(fn) {
  guard = fn
  return () => {
    if (guard === fn) guard = null
  }
}

/** Leave now, or let the registered guard decide. */
export function requestLeave(proceed) {
  if (guard) guard(proceed)
  else proceed()
}

/** Whether something would ask first. */
export const hasLeaveGuard = () => guard != null

// ---- The browser's own Back ----

const COPY = 'formCopy'

/**
 * Whether a page of the app was open before this one in this tab, so that Back
 * stays in the app. The router numbers its entries from the first it saw.
 */
export const hasPageBefore = (win = window) => (win.history.state?.idx ?? 0) > 0

// Whether this load of the app opened on a form's copy: a reload of it. The
// first form drawn then has its own entry behind the one it stands on.
let openedOnCopy = typeof window !== 'undefined' && Boolean(window.history.state?.[COPY])
const takeOpened = () => {
  const opened = openedOnCopy
  openedOnCopy = false
  return opened
}

/**
 * A form's place in the browser's history. Back cannot be refused, only
 * noticed once it has happened, so a changed form stands on a second copy of
 * its own entry: Back lands on the first, the form is still there, and it can
 * ask. The rest is knowing at every moment whether the copy is still under us.
 * A form that is changed, changed back and then stepped back from has used it
 * up, and stepping off it once more would leave the page, or the app.
 *
 * Made once per form, while it is showing: its address is how it tells a step
 * within the form from one that has already left.
 *
 * `reloaded` is whether a mark already there is this form's own, from before a
 * reload. Any other form that finds one got here by Forward: a form that was
 * saved left its copy ahead of the page it went on to, with no entry of a form
 * behind it. That one becomes this form's own entry, so a change stands on a new
 * copy and Back can ask.
 */
export function formHistory(win = window, { reloaded = takeOpened() } = {}) {
  const { history, location } = win
  const path = location.pathname
  let onCopy = Boolean(history.state?.[COPY])
  if (onCopy && !reloaded) {
    const { [COPY]: _, ...state } = history.state
    history.replaceState(state, '', location.href)
    onCopy = false
  }
  let waiting = false

  return {
    /** Whether the entry showing is the copy. */
    get covered() { return onCopy },
    /** Stand on a copy, unless already on one. */
    cover() {
      if (onCopy) return
      history.pushState({ ...history.state, [COPY]: true }, '', location.href)
      onCopy = true
    },
    /**
     * Hear a popstate, every one while the form is up: which entry is showing
     * is only ever learnt from these. True when the reader's own Back or
     * Forward landed on the form; false for a step taken here, or one that has
     * already left.
     */
    landed(e) {
      onCopy = Boolean(e.state?.[COPY])
      return !waiting && location.pathname === path
    },
    /** Nothing was open in this tab before the form, so Back has nowhere to go. Asked on the copy, the newest entry there is. */
    get alone() { return history.length <= 2 },
    /**
     * Leave the form: off the copy, or Back from the next page would land on it
     * and show the form again, and then `go`.
     *
     * `back` is for a form that returns to the page it was opened from. It goes
     * back to that page's own entry, so the page is not in the history twice
     * with a Back that seems to do nothing; `go` is then only for a form that
     * was opened by its address, with no page of the app behind it.
     */
    leave(go, { back = false } = {}) {
      // Pressed twice: the first is on its way.
      if (waiting) return
      const returning = back && hasPageBefore(win)
      const steps = (onCopy ? 1 : 0) + (returning ? 1 : 0)
      onCopy = false
      if (!steps) { go(); return }
      waiting = true
      win.addEventListener('popstate', () => {
        waiting = false
        if (!returning) go()
      }, { once: true })
      history.go(-steps)
    },
  }
}
