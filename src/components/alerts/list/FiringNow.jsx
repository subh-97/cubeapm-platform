import { useMemo } from 'react'
import { CircleCheck } from 'lucide-react'
import { statusForAlertState } from '@/utils/status'
import { worstFiring, quietLine } from './firingSummary'
import { StaleLine } from './ListStates'

/**
 * The band above the rules (D2): a failed refresh says so here, over the
 * data, and when nothing fires that nobody has silenced, one line says so and
 * when the last alert resolved. How old the list is sits in the page bar,
 * beside Auto.
 *
 * The range's timeline was here, open whenever a rule fired and on request
 * otherwise; it is Insights' since 2026-12-17 (the user's call). It has no
 * title, state pills or banner for the worst rule: the State facet's counts
 * and the first row, worst first, already say what is firing now.
 */
export default function FiringNow({ rules, timeline, win, stale, onRetry }) {
  const firing = useMemo(() => worstFiring(rules) != null, [rules])
  if (firing && !stale) return null

  return (
    <div className="rtab-band">
      <StaleLine stale={stale} onRetry={onRetry} />
      {!firing && (
        <div className="rtab-quiet" role="status">
          <CircleCheck className={statusForAlertState('ok')} aria-hidden="true" />
          <span className="rtab-quiet-text">{quietLine({ rules, timeline, win })}</span>
        </div>
      )}
    </div>
  )
}
