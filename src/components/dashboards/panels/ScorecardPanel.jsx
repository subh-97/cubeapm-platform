import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { formatValue } from '@/utils/explore/format'
import { presentValue } from '@/utils/dashboards/model'
import { scorecardValues, splitUnit, queryName } from '../panelSeries'

// A figure too long for its row shrinks down to this size and no further;
// past it, the card cuts it off.
const MIN_VALUE_PX = 12

/** A reading as drawn: a mapping's text, or the number and its unit; and its severity colour. */
function figure(reading) {
  const q = reading.query ?? {}
  const shown = presentValue(reading.value, q)
  const [num, unit] = Number.isFinite(reading.value) ? splitUnit(formatValue(reading.value, q.unit)) : ['NA', '']
  return { text: shown.text, num, unit, color: shown.color }
}

/**
 * The share of its size the value keeps so that it fits its row: 1, or less
 * when the figure is too long for the card (beside the secondary, when there
 * is one). The CSS sizes the value to the card and multiplies that by
 * `--fit`, so a long figure shrinks instead of running out of the card.
 * A figure's width scales with its font, so one measurement finds the fit;
 * the effect runs again on the new fit to settle the unit's pixel floor.
 */
function useFitToRow(key) {
  const rowRef = useRef(null)
  const valueRef = useRef(null)
  const secondRef = useRef(null)
  const [fit, setFit] = useState(1)

  const measure = useCallback(() => {
    const row = rowRef.current
    const value = valueRef.current
    if (!row || !value) return
    const width = value.getBoundingClientRect().width
    if (!width) return
    // What is drawn now, which a pending render may not have changed yet.
    const drawn = Number(value.style.getPropertyValue('--fit')) || 1
    const second = secondRef.current
    const room = row.getBoundingClientRect().width - (second ?second.getBoundingClientRect().width + (parseFloat(getComputedStyle(row).columnGap) || 0) : 0)
    const fullSize = parseFloat(getComputedStyle(value).fontSize) / drawn
    const next = Math.min(1, Math.max(room / (width / drawn), MIN_VALUE_PX / fullSize))
    // Shrink to the exact fit; grow only past a small step, so sub-pixel
    // rounding never sets two sizes against each other.
    setFit(f => (next < f || next - f > 0.002 ? next : f))
  }, [])

  useLayoutEffect(measure, [measure, key, fit])
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined
    // The row resizes with the card; the value when its font arrives or a
    // height share changes it.
    const ro = new ResizeObserver(measure)
    for (const el of [rowRef.current, valueRef.current]) if (el) ro.observe(el)
    return () => ro.disconnect()
  }, [measure, key])

  return { fit, rowRef, valueRef, secondRef }
}

/**
 * A Scorecard panel: one large figure and an optional smaller second one.
 * There is no change-since-the-window-before line: it was removed at the
 * user's request (docs/decisions/dashboards.md), so a scorecard is its
 * figures alone.
 *
 * The figures size to the card, as production's do (study §8: 11.22cqw for the
 * value, 4.36 for its unit, 4.98 and 3.74 for the secondary) — but against
 * the card's HEIGHT as well as its width, so a tall narrow card gets a bigger
 * number instead of empty space above it, and a wide short one a smaller
 * number instead of a clipped one (D15). The value is 1.8× production's, at
 * the user's request, which is big enough to run out of a narrow card: so it
 * is never taller than the card's body, and shrinks to fit its row
 * (`useFitToRow`). The rules are in dashboards.css.
 *
 * The value's colour is its threshold's severity, resolved through status.js
 * (rule 1); a mapping's text and severity win over thresholds (study §15).
 */
export default function ScorecardPanel({ panel, data }) {
  const formula = panel.config?.legend?.formula ?? 'avg'
  const [primary, secondary] = scorecardValues(data.results, formula)
  const main = primary ? figure(primary) : null
  const second = secondary ? { title: secondary.query?.title || queryName(secondary.query ?? {}, secondary.index), ...figure(secondary) } : null
  const { fit, rowRef, valueRef, secondRef } = useFitToRow(
    main ? [main.text, main.num, main.unit, second?.title, second?.text, second?.num, second?.unit].join('|') : '',
  )
  if (!main) return <div className="dbp-empty">No data for this window</div>

  return (
    <div className="dbp-score">
      <div ref={rowRef} className="dbp-score-row">
        <span ref={valueRef} className="dbp-score-value" style={{ '--fit': fit, ...(main.color ? { color: main.color } : null) }}>
          {main.text ?? main.num}
          {!main.text && main.unit && <span className="dbp-score-unit">{main.unit}</span>}
        </span>
        {second && (
          <span ref={secondRef} className="dbp-score-second" style={second.color ? { color: second.color } : undefined}>
            <span className="dbp-score-second-title">{second.title}</span>
            {second.text ?? second.num}
            {!second.text && second.unit && <span className="dbp-score-second-unit">{second.unit}</span>}
          </span>
        )}
      </div>
    </div>
  )
}
