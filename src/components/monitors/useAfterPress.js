import { useCallback, useEffect, useRef } from 'react'

/**
 * `afterPress(fn)` runs `fn` now, or, while a pointer is down, once it is up.
 *
 * Leaving a field can put a line under it saying what is wrong. Leaving it by
 * pressing a button would move that button out from under the pointer before
 * it is released, and the press would do nothing.
 */
export function useAfterPress() {
  const down = useRef(false)
  const waiting = useRef([])
  useEffect(() => {
    let timer = null
    const press = () => { down.current = true }
    // A tick later: the click itself follows the release.
    const release = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        down.current = false
        waiting.current.splice(0).forEach(fn => fn())
      })
    }
    document.addEventListener('pointerdown', press, true)
    document.addEventListener('pointerup', release, true)
    document.addEventListener('pointercancel', release, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerdown', press, true)
      document.removeEventListener('pointerup', release, true)
      document.removeEventListener('pointercancel', release, true)
    }
  }, [])
  return useCallback((fn) => {
    if (down.current) waiting.current.push(fn)
    else fn()
  }, [])
}
