import { Flame } from 'lucide-react'
import Nudge from '@/components/shared/Nudge'
import { serviceUrl } from '@/utils/route'
import { burnRateText } from '@/utils/slo/sloState'
import { leftText, leftWords, runsOutSentence } from '@/utils/slo/sloFormat'

const title = o => (
  <span><strong>{o.endpoint}</strong> on <strong>{o.service}</strong> is burning its <strong>{o.objective}</strong> budget <strong>{burnRateText(o.burning.rate)}</strong> too fast</span>
)
const facts = o => [`${leftWords(o.budget.left)}, ${leftText(o.leftBefore)} an hour ago`, runsOutSentence(o.burning)].filter(Boolean)

/**
 * What is burning now, over the table on every tab (docs/slo/DESIGN.md 3.1):
 * the endpoint, how fast, what is left, and how long that lasts. `items` are
 * `burningObjectives`', worst first, so the first one's status is the worst
 * there is. Nothing burning draws nothing.
 */
export default function SloNotice({ items, onEndpoint }) {
  if (!items.length) return null
  const action = o => ({ label: 'Open endpoint', href: serviceUrl(o.service, 'detail', o.endpoint), onClick: () => onEndpoint(o) })
  const [worst] = items
  const what = items.length === 1
    ? { title: title(worst), facts: facts(worst), action: action(worst) }
    : { items: items.map(o => ({ key: `${o.service} ${o.endpoint} ${o.objective}`, title: title(o), facts: facts(o), action: action(o) })) }
  return <Nudge status={worst.state.status} icon={Flame} label="Error budgets burning now" {...what} />
}
