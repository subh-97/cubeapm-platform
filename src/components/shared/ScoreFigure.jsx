import { useCallback, useLayoutEffect, useRef, useState } from 'react'

// A figure too long for its card shrinks down to this size and no further;
// past it, the card cuts it off.
const MIN_PX = 12

/**
 * Every scorecard's figure, as the dashboard scorecard draws it (the user's
 * call, 2 Dec 2026): the app's sans at 30px, weight 600, on one line, its
 * unit at 13px in secondary text. The Service page's KPI cards, the alert
 * rule page's, the Browser summaries, the Logs and Traces single-stat result,
 * the Kubernetes stat cards, the Alerts Insights strip and the dashboard
 * scorecard all draw their number with it.
 *
 * When the figure is too long for the room its card gives it, it shrinks to
 * fit (down to 12px) instead of wrapping or being cut off: the CSS sizes it
 * times `--fit`, and this measures the text against its box. The box is a
 * block that takes the room it is given (in a flex row, the rest of the row).
 * It is always in primary text (the user's call, the same day): a card says a
 * severity with its chip, label or hover text, never its number's colour.
 * `className` adds the card's own class, `title` its hover text. The rules
 * are `.score-fig` in index.css.
 */
export default function ScoreFigure({ value, unit, className = '', style, title, as: Tag = 'div' }) {
  const box = useRef(null)
  const text = useRef(null)
  const [fit, setFit] = useState(1)

  const measure = useCallback(() => {
    const b = box.current
    const t = text.current
    if (!b || !t) return
    const width = t.getBoundingClientRect().width
    const room = b.getBoundingClientRect().width
    if (!width || !room) return
    // What is drawn now, which a pending render may not have changed yet.
    const drawn = Number(b.style.getPropertyValue('--fit')) || 1
    const fullSize = parseFloat(getComputedStyle(b).fontSize) / drawn
    const next = Math.min(1, Math.max(room / (width / drawn), MIN_PX / fullSize))
    // Shrink to the exact fit; grow only past a small step, so sub-pixel
    // rounding never sets two sizes against each other.
    setFit(f => (next < f || next - f > 0.002 ? next : f))
  }, [])

  // Again after the fit changes, to settle the unit's pixel floor.
  useLayoutEffect(measure, [measure, value, unit, fit])
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined
    // The box resizes with its card; the text when its font arrives.
    const ro = new ResizeObserver(measure)
    for (const el of [box.current, text.current]) if (el) ro.observe(el)
    return () => ro.disconnect()
  }, [measure])

  return (
    <Tag ref={box} className={`score-fig${className ? ` ${className}` : ''}`} style={{ ...style, '--fit': fit }} title={title}>
      <span ref={text} className="score-fig-text">
        {value}
        {unit ? <span className="score-unit">{unit}</span> : null}
      </span>
    </Tag>
  )
}
