import '@/components/alerts/shared/alerts-shared.css'

// As on an alert's chip: what someone may have to act on is a solid fill, and
// what is well recedes to a tint, so a table of mostly good rows stays quiet.
const LOUD = new Set(['critical', 'warning'])

/**
 * An objective's state, drawn as the alerts chip: Missed, At risk, On track or
 * Not counted. `state` is `sloStateOf`'s, whose colour comes from status.js; the
 * chip adds nothing but `title`, the budget and how fast it is going, on hover.
 */
export default function SloStateChip({ state, title }) {
  return (
    <span className={`alr-chip ${LOUD.has(state.status) ? 'loud' : 'quiet'} ${state.status}`} title={title}>
      {state.label}
    </span>
  )
}
