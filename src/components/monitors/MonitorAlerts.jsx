import { BellPlus, ListFilter } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { AlertStateChip, MenuButton, alertStateWord } from '@/components/alerts/shared'
import { alertsSearch } from '@/utils/alertsUrl'
import { displayName } from '@/utils/alerts/describe'
import { alertPayloadForMonitor } from '@/utils/alerts/editorPayloads'
import { alertButton } from '@/utils/monitors/model'
import { alertRuleUrl, routeUrl } from '@/utils/route'
import './monitors.css'

const ALL_RULES = `${routeUrl({ view: 'alerts' })}${alertsSearch({ facets: { 'tag.kind': ['synthetic'] } })}`

/**
 * Whether anybody is told when a monitor fails, and by which rule
 * (docs/monitors/DESIGN.md 3.4). With no rule it is a button that makes one,
 * the editor filled in; with any it is a menu of them, each with the chip the
 * Alerts pages draw for it. Production has a bell whose menu opens on hover
 * and lists only rules that name the monitor's id.
 */
export default function MonitorAlerts({ row, onOpenLink }) {
  const navigate = useNavigate()
  const { label, icon: Icon } = alertButton(row.rules, row.monitor)
  const create = () => onOpenLink?.({ view: 'alertEditor', ...alertPayloadForMonitor(row.monitor) })

  if (!row.rules.length) {
    return (
      <button
        type="button"
        className="hbtn small mon-alert-btn"
        title={`Be told when ${row.name} fails`}
        aria-label={`${label} for ${row.name}`}
        // The button sits in a row that opens the monitor.
        onClick={(e) => { e.stopPropagation(); create() }}
      >
        <Icon aria-hidden="true" />{label}
      </button>
    )
  }

  const items = [
    ...row.rules.map(({ rule }) => ({
      id: rule.id,
      label: (
        <>
          <span className="mon-menu-rule">{displayName(rule)}</span>
          <AlertStateChip state={rule.state} severity={rule.severity} />
        </>
      ),
      ariaLabel: `${displayName(rule)}, ${alertStateWord(rule.state, rule.severity)}`,
    })),
    { sep: true },
    { id: 'create', label: 'Create alert', icon: <BellPlus aria-hidden="true" /> },
    { id: 'all', label: 'All monitor rules', icon: <ListFilter aria-hidden="true" /> },
  ]
  return (
    <MenuButton
      label={label}
      icon={Icon}
      items={items}
      onSelect={id => (id === 'create' ? create() : navigate(id === 'all' ? ALL_RULES : alertRuleUrl(id)))}
      title={`Alert rules for ${row.name}`}
      ariaLabel={`Alert rules for ${row.name}: ${label}`}
      className="mon-alert-btn"
    />
  )
}
