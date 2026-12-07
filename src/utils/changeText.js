// A headline figure against the previous window (CLAUDE.md rule 6), as the
// line a KPI card carries under its figure (KpiCardRow's `change`).

/**
 * "↑ 2.1× vs previous hour": a figure against the same figure one window
 * earlier. Neutral text: the card's border says whether it is bad, the arrow
 * only says which way it moved. Small ratios read as a percentage, large ones
 * as a multiple; a figure that was zero has nothing to divide by.
 */
export function changeText(now, before, period = 'previous period') {
  if (!(Number.isFinite(now) && Number.isFinite(before))) return null
  if (before === 0) return now === 0 ? `No change vs ${period}` : `New vs ${period}`
  const r = now / before
  if (Math.abs(r - 1) < 0.02) return `No change vs ${period}`
  const arrow = r > 1 ? '↑' : '↓'
  const amount = r >= 2 ? `${r.toFixed(1)}×` : r <= 0.5 ? `${(1 / r).toFixed(1)}× lower` : `${Math.round(Math.abs(r - 1) * 100)}%`
  return `${arrow} ${amount} vs ${period}`
}
