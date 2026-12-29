import { useEffect, useRef } from 'react'

/**
 * Where focus goes once a press has been answered. `pressed` had it as the
 * press began; when the answer took that control away and nothing else has
 * taken focus since, it goes to `fallback`: a ref, or a function that finds the
 * element. Otherwise focus is where it should be and stays there.
 */
export function keepFocus(pressed, fallback) {
  if (!pressed || pressed.isConnected) return
  const at = document.activeElement
  if (at && at !== document.body) return
  const to = typeof fallback === 'function' ? fallback() : fallback?.current
  to?.focus({ preventScroll: true })
}

/**
 * Keeps the keyboard's place on a page whose controls can remove themselves: a
 * strip's Clear, a name that opens another view. Focus falls to <body> with
 * such a control, and the next Tab would start over at the first link of the
 * app; it is put on `fallback` instead, without scrolling.
 *
 *   fallback  what is sure to be there afterwards, the open tab say: a ref, or
 *             a function that finds the element
 *
 * Called once a page, wherever in it the press changes state. A press with a
 * better place to send focus (Clear search, to its search box) sends it there
 * itself, and that stands. A control that goes away with no press, a refresh,
 * is not followed, and neither is a new page, which MainRegion looks after.
 */
export function useKeepFocus(fallback) {
  const latest = useRef(fallback)
  useEffect(() => { latest.current = fallback })
  useEffect(() => {
    let here = true
    // What was pressed is what has focus as the press begins, whatever inside
    // it the pointer hit. By the next task React has drawn the answer.
    const onPress = () => {
      const pressed = document.activeElement
      setTimeout(() => { if (here) keepFocus(pressed, latest.current) })
    }
    // A keydown too, for a control that answers its own keys without a click.
    document.addEventListener('click', onPress, true)
    document.addEventListener('keydown', onPress, true)
    return () => {
      here = false
      document.removeEventListener('click', onPress, true)
      document.removeEventListener('keydown', onPress, true)
    }
  }, [])
}
