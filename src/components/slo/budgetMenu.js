import { EXPLORE_NO_BURN_RATE } from '@/components/alerts/rule/handoffs'

/**
 * The ⋮ of the two budget charts. A budget is no metric: a rule made from the
 * chart's title would watch the error rate or the latency, against limits that
 * are not the SLO's, and Explore would open the same. What does watch this
 * chart is the SLO's own burn-rate alerts, so Create Alert goes to them
 * (`openAlerts`), and Explore says why it cannot go anywhere, as an SLO rule's
 * page does.
 */
export const budgetMenu = openAlerts => ({
  onAction: (label) => { if (label === 'Create Alert') openAlerts() },
  blocked: { Explore: EXPLORE_NO_BURN_RATE },
})
