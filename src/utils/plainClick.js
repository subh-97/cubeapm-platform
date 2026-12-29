// A link the app follows itself: a real address, so it can be opened in a new
// tab and copied, whose plain click stays in the page.

/**
 * A click the page handles itself: the main button with no modifier. Anything
 * else (⌘ or Ctrl for a new tab, Shift for a window, the middle button) is the
 * browser's, which can open the link's href on its own.
 */
export function isPlainClick(e) {
  return !!e && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
}

/**
 * That link's onClick: a plain click goes through `open`, any other is left to
 * the browser. The click stops here either way, for a link in a table row that
 * opens something of its own.
 */
export const openInPlace = open => (e) => {
  e.stopPropagation()
  if (!isPlainClick(e)) return
  e.preventDefault()
  open()
}
