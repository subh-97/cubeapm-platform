import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Drag across a strip of time blocks to pick that span: the same gesture the
 * charts get from `useTimeFocus`, for a strip that is not a chart (Home's
 * health history, a monitor's checks).
 *
 *   count      how many blocks the strip has
 *   spanAt(i)  block i's own `{ from, to }`, in ms. Asked rather than worked
 *              out from `count`, because blocks need not be equal: the last one
 *              of a monitor's strip may be short
 *   onFocus({ from, to })
 *              the span from the first block's start to the last one's end, as
 *              the blocks have it. Snapping, floors and "not after now" are the
 *              caller's (`zoomRange`). Left out, there is no gesture
 *
 * It needs none of `useTimeFocus`'s machinery, because there is no chart to
 * read coordinates off: a block already IS an exact instant range. The gesture
 * is a pair of block indices and nothing has to be measured.
 *
 * Desktop mouse only, like the charts: nothing in this product supports touch,
 * and a half-started drag that can never be released is worse than no gesture.
 *
 * Returns `sel`, the blocks covered so far as `{ from, to }` indices, inclusive
 * (null while there is no drag), and `blockProps(i)`, the handlers for block i.
 * Several strips over the same instants may share one: a drag that strays into
 * another row still means the same span, so a diagonal drag behaves rather than
 * dying the moment the pointer drifts off its row.
 */
export function useStripFocus({ count, spanAt, onFocus }) {
  const [sel, setSel] = useState(null)
  const anchor = useRef(null) // the block the press landed on
  const active = typeof onFocus === 'function'

  const onBlockDown = useCallback((i, e) => {
    // Left button only. A middle-click paste or a context menu must not start a
    // selection, since neither ends in the `mouseup` that commits one.
    if (e.button !== 0) return
    // Without this the drag also text-selects every name it crosses.
    e.preventDefault()
    anchor.current = i
    setSel(null)
  }, [])

  // Entering a block extends the selection, which is also what keeps a press
  // with no movement a click: a drag that never leaves its own block never sets
  // a selection, and the release below has nothing to commit.
  const onBlockEnter = useCallback((i, e) => {
    const a = anchor.current
    if (a == null) return
    // A release outside the browser never reaches the document `mouseup` that
    // commits, so the anchor can outlive its own drag. The next hover is where
    // that surfaces: the button is no longer down, so this is a stale gesture
    // rather than a live one, and it is dropped instead of extended. Without
    // this a plain hover grows a band nobody is dragging.
    if ((e.buttons & 1) === 0) { anchor.current = null; setSel(null); return }
    const from = Math.min(a, i)
    const to = Math.max(a, i)
    setSel(cur => (cur && cur.from === from && cur.to === to ? cur : { from, to }))
  }, [])

  // Release commits, wherever the pointer happens to be. Listening on the
  // document rather than on the strip is what lets a drag finish past the last
  // block, which is how a reader selects "from here to the end".
  useEffect(() => {
    if (!active) return undefined
    const onUp = () => {
      // The anchor is read as well as the selection, and both are required.
      // `sel` is state, so a cancel that clears it is only visible here once
      // React has re-rendered; the anchor is a ref and clears synchronously.
      // Escape, or a gesture abandoned outside the window, must not be beaten
      // by a release that lands before the re-render: the same guard as
      // `useTimeFocus`, which checks its own anchor for this reason.
      const a = anchor.current
      const s = sel
      anchor.current = null
      setSel(null)
      if (a == null || !s) return
      // The blocks can have changed under a drag that was still going (a new
      // minute arrived), so a selection never reaches past the last one.
      const last = Math.min(s.to, count - 1)
      if (s.from > last) return
      // The last block contributes its whole span: a drag that ends on a block
      // means "including that block", not "up to where it starts".
      onFocus({ from: spanAt(s.from).from, to: spanAt(last).to })
    }
    document.addEventListener('mouseup', onUp)
    return () => document.removeEventListener('mouseup', onUp)
  }, [active, sel, count, spanAt, onFocus])

  // Escape abandons the drag in progress, so the release that follows commits
  // nothing. Guarded on the anchor rather than on a selection, because a press
  // that has not moved yet is a drag too.
  //
  // Losing the window abandons it for the same reason: a button released over
  // another application never delivers the `mouseup` that would have committed
  // or cleared this, and a selection left hanging would be applied by whatever
  // the reader clicked on next.
  useEffect(() => {
    if (!active) return undefined
    const cancel = () => {
      if (anchor.current == null) return
      anchor.current = null
      setSel(null)
    }
    const onKey = e => { if (e.key === 'Escape') cancel() }
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', cancel)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', cancel)
    }
  }, [active])

  const blockProps = useCallback(i => (active
    ? { onMouseDown: e => onBlockDown(i, e), onMouseEnter: e => onBlockEnter(i, e) }
    : null), [active, onBlockDown, onBlockEnter])

  return { sel, blockProps }
}
