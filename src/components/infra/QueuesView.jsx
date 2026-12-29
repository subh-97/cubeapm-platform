import { useContext, useMemo } from 'react'
import InfraIcon from '@/components/layout/InfraIcons'
import FleetCards from '@/components/infra/FleetCards'
import FleetTable from '@/components/infra/FleetTable'
import StackPanel from '@/components/infra/StackPanel'
import { InfraTime, perWindow } from '@/components/infra/infraTime'
import { fmtCount, fmtPlainTick, fmtRpm2 } from '@/components/charts/chartDefaults'
import { queuesForWindow } from '@/data/messageQueues'
import { previousWindow } from '@/data/errors'
import { previousPeriodText } from '@/utils/errorsPage'
import { QUEUE_SYSTEM_FIELDS } from '@/utils/tableQuery'
import { highlightTerms } from '@/utils/highlight'
import { infraColor } from '@/utils/chartPalette'
import './queues.css'

// Infrastructure › Queues: every message system on one page, which is ours
// (docs/infra/DESIGN-queues.md 3.1). Production has a page for each and none for
// all of them, so "is anything piling up" takes four visits there. Each figure
// is the system's own page's, and everything here opens one of those pages.

const queuesAt = perWindow(queuesForWindow)

const RATE = { fmt: fmtPlainTick, tipFmt: fmtRpm2 }
const METRICS = [
  { title: 'Messages In per Minute', dataKey: 'msgsIn', seriesOf: c => c.series.msgsIn, ...RATE },
  { title: 'Total Lag', dataKey: 'lag', seriesOf: c => c.series.lag, ...RATE },
  { title: 'Topics and Queues', dataKey: 'itemCount', seriesOf: c => c.series.itemCount, fmt: fmtCount, tipFmt: fmtCount, allowDecimals: false },
]

const some = (n, noun) => (n == null ? '' : `${fmtCount(n)} ${noun}${Math.round(n) === 1 ? '' : 's'}`)

const COLUMNS = [
  {
    key: 'system',
    label: 'System',
    align: 'left',
    cell: (c, hits) => (
      <span className="queue-system">
        <InfraIcon id={c.source} size={16} />
        {/* One child, or the gap falls inside a name a search has marked. */}
        <span>{highlightTerms(c.system, hits, 'svc-hit')}</span>
      </span>
    ),
  },
  { key: 'name', label: 'Cluster / Broker', align: 'left', mono: true },
  { key: 'nodes', label: 'Nodes', fmt: fmtCount },
  { key: 'itemCount', label: 'Topics / Queues', fmt: (n, c) => some(n, c.itemNoun) },
  { key: 'readers', label: 'Consumers', fmt: (n, c) => some(n, c.readerNoun) },
  { key: 'msgsIn', label: 'Messages In / min', fmt: fmtRpm2 },
  { key: 'lag', label: 'Total Lag', fmt: fmtRpm2 },
]

// Every queue and topic of every system. Each wears its system's colour from the
// cards above, so the stack reads by system there too, and its place in the
// system gives it a strength of its own, as a palette's second pass does.
const STRENGTHS = ['', 'D6', 'B3', '91', '73']
const layersAt = w => queuesAt(w).flatMap((c, ci) => c.items.map((it, i) => ({
  key: `${c.source}/${c.name}/${it.name}`,
  label: `${c.system} · ${it.name}`,
  color: infraColor(ci) + STRENGTHS[i % STRENGTHS.length],
  value: it.lag,
  series: it.series.lag,
  place: it.place,
})))

// As tall as its legend, which names every queue there is: at a panel's usual
// height the plot would stand over an empty half.
const BREAKDOWN_HEIGHT = 440

/**
 *   onPlace    goes to a place in any of the systems, { source, section,
 *              section2 }, as a step of history; `source` is the source list's id
 *   timeRange  the app's range, for the words a comparison is named with
 *
 * The window, the drag and the syncId come from InfraTime, as KafkaView's do.
 */
export default function QueuesView({ onPlace, timeRange }) {
  const { win } = useContext(InfraTime)
  const rows = queuesAt(win)
  const before = useMemo(
    () => ({ rows: queuesAt(previousWindow(win)), period: previousPeriodText(timeRange) }),
    [win, timeRange],
  )
  // The cards have no legend, so a row wears the colour its lines have there.
  const mark = useMemo(() => {
    const at = new Map(rows.map((c, i) => [c.name, i]))
    return c => <span className="queue-line" style={{ background: infraColor(at.get(c.name)) }} aria-hidden="true" />
  }, [rows])
  return (
    <>
      <FleetCards rows={rows} rowsAt={queuesAt} nameKey="name" noun="clusters" metrics={METRICS} before={before} />
      <FleetTable
        rows={rows}
        columns={COLUMNS}
        fields={QUEUE_SYSTEM_FIELDS}
        nameKey="name"
        mark={mark}
        noun="clusters"
        defaultSort="lag"
        className="queue-table is-lag-pinned"
        before={before}
        placeOf={c => c.place}
        onPlace={onPlace}
      />
      <StackPanel title="Lag by queue or topic" noun="queue or topic" layersAt={layersAt} ranked height={BREAKDOWN_HEIGHT} onPlace={onPlace} />
    </>
  )
}
