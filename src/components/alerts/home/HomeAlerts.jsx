import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { useAlerts } from '@/hooks/useAlerts'
import { ALERTS_NOW } from '@/data/alerts'
import { statusForAlertState } from '@/utils/status'
import { displayName } from '@/utils/alerts/describe'
import { worstFiring, bannerFactParts } from '@/components/alerts/list/firingSummary'
import { alertRuleUrl } from '@/utils/route'
import Nudge from '@/components/shared/Nudge'


/**
 * What Alerts has to say on Home (docs/alerts/DESIGN.md D13): a quiet nudge
 * about the worst firing alert — the rule, its value against its threshold
 * and for how long, and a way to its page — and nothing while nothing fires.
 * Production's Home says nothing about alerts, so a firing incident was a
 * click away in another module.
 *
 * A card like the services panel below it rather than a red bar: severity
 * sits in the icon's tint and in the words, so it nudges without shouting
 * over a table that already lists the incident first.
 */
export default function HomeAlerts() {
  const navigate = useNavigate()
  const alerts = useAlerts()
  const worst = useMemo(() => worstFiring(alerts.rules), [alerts.rules])
  if (!worst) return null
  const href = alertRuleUrl(worst.id)
  const { value, threshold, firingFor } = bannerFactParts(worst, ALERTS_NOW)
  const facts = [value, threshold].filter(Boolean)

  return (
    <Nudge
      status={statusForAlertState(worst.state, worst.severity)}
      icon={AlertTriangle}
      label="Firing alert"
      title={<><strong>{displayName(worst)}</strong> is firing{firingFor ? ` for ${firingFor}` : ''}</>}
      facts={facts}
      action={{ label: 'Open rule', href, onClick: () => navigate(href) }}
    />
  )
}
