import { changeOf } from '@/utils/flame'
import { formatAmount, formatDelta, formatTimes } from '@/utils/profileFormat'

// A ratio as changeText (utils/changeText.js) says one: a percentage under
// twofold, where "1.0×" would say nothing, and a multiple from there.
function ratioText(r) {
  if (r >= 2) return formatTimes(r)
  if (r <= 0.5) return `${formatTimes(1 / r)} lower`
  const pct = Math.round(Math.abs(r - 1) * 100)
  return `${pct || '<1'}%${r < 1 ? ' lower' : ''}`
}

/**
 * How two amounts differ, in the words the comparison uses everywhere: the
 * difference with its sign, then by how much. Always measured from the
 * baseline, so it stays true when the sides are swapped.
 */
export function differenceText(baseline, head, unit) {
  if (!baseline) return 'Only in compared'
  if (!head) return 'Only in baseline'
  if (head === baseline) return 'No change'
  return `${formatDelta(head - baseline, unit)} (${ratioText(head / baseline)})`
}

/** The same of a merged frame, where a difference too small to mean anything is none. */
export const frameDifference = (node, whole, unit) => (changeOf(node, whole).way === 'same'
  ? 'Unchanged' : differenceText(node.baseline, node.head, unit))

/** A frame of the comparison for a screen reader. */
export const sayDifference = (name, node, whole, unit) =>
  `${name}, baseline ${formatAmount(node.baseline, unit)}, compared ${formatAmount(node.head, unit)}, ${frameDifference(node, whole, unit)}`
