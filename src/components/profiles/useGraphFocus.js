import { useCallback, useRef } from 'react'

/**
 * Puts the focus on the graph inside an element: for a button that goes away
 * when it is pressed (Reset zoom), or that acts on the graph from below it.
 * → [ref for the element, focusGraph()]
 */
export function useGraphFocus() {
  const around = useRef(null)
  // Two frames on: the first may still draw what was there before the press.
  const focusGraph = useCallback(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      around.current?.querySelector('[role="treeitem"][tabindex="0"]')?.focus()
    }))
  }, [])
  return [around, focusGraph]
}
