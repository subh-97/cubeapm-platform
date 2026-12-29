import { Pause } from 'lucide-react'
import { statusForMonitor } from '@/utils/status'
import { STATE_META, isFailing } from '@/utils/monitors/model'
import '@/components/alerts/shared/alerts-shared.css'

/**
 * A monitor's state as a chip: Up, Unhealthy, Down, Paused or Not checked, its
 * meaning in the hover text. It is the alerts' chip, markup and classes: loud
 * for a failed check, a tint for the rest, and the glyph a paused rule has.
 * `AlertStateChip` speaks only alert states, so this one brings the words. The
 * colour is `statusForMonitor`'s (CLAUDE.md rule 1).
 *
 * `count` is how many monitors are in that state, for a group's: '1 down'.
 * `label` puts another word on it, for a script's run, which passed or failed.
 */
export default function MonitorStateChip({ state, count, label: word }) {
  const { label: own, meaning } = STATE_META[state]
  const label = word ?? own
  return (
    <span
      className={`alr-chip ${isFailing(state) ? 'loud' : 'quiet'} ${statusForMonitor(state)}`}
      title={count == null && !word ? `${label}: ${meaning[0].toLowerCase()}${meaning.slice(1)}` : undefined}
    >
      {state === 'paused' && <Pause aria-hidden="true" />}
      {count == null ? label : `${count} ${label.toLowerCase()}`}
    </span>
  )
}
