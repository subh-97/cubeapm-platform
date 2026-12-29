import { AlertTriangle, Pause, CircleDashed } from 'lucide-react'
import { alertStateKey, statusForAlertState } from '@/utils/status'
import { alertStateWord } from './alertShared'
import './alerts-shared.css'

// The states someone may have to act on read loud (a solid fill); OK, no data
// and paused recede (a tint), so a list of mostly quiet rules does not shout.
const LOUD = new Set(['critical', 'warning', 'pending', 'error'])

// No data, a rule error and paused share the neutral tone, so a glyph tells
// them apart at a glance; the word still says it, for anyone who cannot see it.
const ICONS = { error: AlertTriangle, paused: Pause, nodata: CircleDashed }

// The chip's colour is the state's, like its word (`alertStateWord`): every
// firing chip is red, a warning one included (the user's call, 2 Dec 2026). The
// severity is in the hover text, and in the value and timeline colours, which
// keep amber.

/**
 * An alert rule's evaluation state as a chip: Firing, Pending or Normal — or
 * Paused, Rule error or No data for a rule that is not evaluating. The colour
 * comes only from `statusForAlertState` (CLAUDE.md rule 1), asked for a firing
 * alert as critical, so every Firing chip is red. `detail` carries a rule
 * error's message into the hover text, which production never shows (R8).
 */
export default function AlertStateChip({ state, severity, detail, className = '' }) {
  const key = alertStateKey(state, severity)
  if (!key) return null
  const tone = statusForAlertState(state, state === 'firing' ? 'critical' : severity)
  const label = alertStateWord(state, severity)
  const severityWord = key === 'critical' || key === 'warning' ? ` (${key})` : ''
  const Icon = ICONS[key]
  return (
    <span
      className={`alr-chip ${LOUD.has(key) ? 'loud' : 'quiet'} ${tone}${className ? ` ${className}` : ''}`}
      title={`State: ${label}${severityWord}${detail ? `: ${detail}` : ''}`}
    >
      {Icon && <Icon aria-hidden="true" />}
      {label}
    </span>
  )
}
