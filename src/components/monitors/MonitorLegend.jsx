import { statusColor, statusForMonitor } from '@/utils/status'
import { STATE_META, isFailing } from '@/utils/monitors/model'
import './monitors.css'

// The strip's own colours, set as HealthStrip sets them, so a key is the shade
// of the block it explains in both themes.
const KEYS = [
  { state: 'up' },
  { state: 'unhealthy', means: 'wrong status code, or a step failed' },
  { state: 'down', means: 'no answer' },
  { state: 'unknown' },
]

/** What a strip's colours mean. `detail` says what tells the two failures apart, where no chip beside it does. */
export default function MonitorLegend({ detail = false }) {
  return (
    <div className="mon-legend">
      {KEYS.map(({ state, means }) => (
        <span key={state} className="mon-legend-key">
          <span
            className="mon-legend-swatch"
            style={{ background: statusColor(statusForMonitor(state)), opacity: isFailing(state) ? 1 : 0.5 }}
            aria-hidden="true"
          />
          {STATE_META[state].label}{detail && means ? `: ${means}` : ''}
        </span>
      ))}
    </div>
  )
}
