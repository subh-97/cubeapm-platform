import { useEffect, useRef, useState } from 'react'
import { SLO_LAST } from '@/utils/slo/sloUrl'

const SETTLE_MS = 400

/**
 * How many periods the table shows: "Last [7]". The box holds text of its own
 * while it is typed in, since a number half typed is not one to redraw a year
 * of columns for: it is taken on Enter, on leaving the box, or once typing has
 * stopped. An empty box or a 0 goes back to the last good number on leaving,
 * and more than the most becomes the most.
 */
export default function PeriodCount({ value, onChange }) {
  const [text, setText] = useState(String(value))
  const [from, setFrom] = useState(value)
  // The address moved on without the box (Back, the crumb): follow it.
  if (from !== value) { setFrom(value); setText(String(value)) }
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const take = (typed, { leaving = false } = {}) => {
    clearTimeout(timer.current)
    const n = Math.trunc(Number(typed || NaN))
    if (!(n >= SLO_LAST.min)) { if (leaving) setText(String(value)); return }
    const next = Math.min(SLO_LAST.max, n)
    if (leaving || next !== n) setText(String(next))
    if (next !== value) onChange(next)
  }
  return (
    <input
      type="number"
      className="ae-input slo-count"
      aria-label="How many periods"
      inputMode="numeric"
      min={SLO_LAST.min}
      max={SLO_LAST.max}
      value={text}
      onChange={(e) => {
        const typed = e.target.value
        setText(typed)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => take(typed), SETTLE_MS)
      }}
      onKeyDown={e => { if (e.key === 'Enter') take(text, { leaving: true }) }}
      onBlur={() => take(text, { leaving: true })}
    />
  )
}
