// The Alerts module's addresses, as the rule page navigates to them: route.js's
// own builders for the paths, and alertsUrl.js for the hub's query string, so
// every link here is the one App parses back (production's paths and keys,
// docs/alerts/DESIGN.md D14).

import { alertRuleUrl, alertEditorUrl, monitorUrl, routeUrl } from '@/utils/route'
import { alertsSearch } from '@/utils/alertsUrl'
import { sloUrl } from '@/utils/slo/sloUrl'

export const ALERTS_PATH = routeUrl({ view: 'alerts' })

/** The Alerts hub, on its Rules tab. */
export const alertsHref = () => ALERTS_PATH

/** Whether an address inside the app is the Alerts hub's, on any of its tabs. */
export const isAlertsHub = address => String(address ?? '').split('?')[0] === ALERTS_PATH

/** One rule's page. */
export const ruleHref = id => alertRuleUrl(id)

/** One rule in the editor (P4). */
export const ruleEditHref = id => alertEditorUrl(id)

/** A new rule in the editor (P4), where Clone lands. */
export const newRuleHref = () => alertEditorUrl(null)

/** The hub's Rules tab filtered to one group, for the group's crumb. */
export const groupHref = group => `${ALERTS_PATH}${alertsSearch({ facets: { group: [group] } })}`

/** The hub's Receiver groups tab, where a Receiver Group is edited. */
export const contactPointsHref = () => `${ALERTS_PATH}${alertsSearch({ tab: 'receiver-groups' })}`

/** The hub's Notifications tab filtered to one rule: production's own history link. */
export const ruleNotificationsHref = id => `${ALERTS_PATH}${alertsSearch({ tab: 'alert-logs', ruleId: id })}`

/**
 * Where the SLO behind a burn-rate rule is edited: its objective's table on the
 * SLO page, that endpoint's drawer open over it, so Cancel leaves the reader
 * among its neighbours rather than on an empty page. Takes `view.managedBy`.
 */
export const sloHref = ({ objective, service, endpoint }) => sloUrl({ tab: objective, service, endpoint })

/**
 * Who else owns a rule (D18), as words around one link: `{ lead, name, href }`,
 * read "From monitor Docs", `name` the part that opens the owner. Both are null
 * when there is nobody to name: a monitor deleted since, or a query over
 * several. Null for a rule only its author manages.
 */
export function managedSource(managedBy) {
  if (managedBy?.kind === 'slo') {
    const name = [managedBy.service, managedBy.endpoint].filter(Boolean).join(' ')
    return name ? { lead: 'From the SLO for ', name, href: sloHref(managedBy) } : { lead: 'From an SLO', name: null, href: null }
  }
  if (managedBy?.kind === 'synthetic') {
    const { monitorId, monitorName } = managedBy
    if (monitorName) return { lead: 'From monitor ', name: monitorName, href: monitorUrl(monitorId) }
    return { lead: monitorId == null ? 'From a synthetic monitor' : 'From a monitor that was deleted', name: null, href: null }
  }
  return null
}

/** The rule id in a `/alerts/<id>` path, for a page reached before App passes one. */
export function ruleIdFromPath(pathname) {
  const m = /^\/alerts\/([^/?#]+)\/?$/.exec(String(pathname ?? ''))
  if (!m || m[1] === 'new' || m[1] === 'templates') return null
  try {
    return decodeURIComponent(m[1])
  } catch {
    return m[1]
  }
}
