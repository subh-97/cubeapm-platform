import { useMemo } from 'react'
import { SortableTable } from '@/components/shared/SortableTable'
import { changeOf, functionChanges } from '@/utils/flame'
import { shortName } from '@/utils/frames'
import { formatAmount } from '@/utils/profileFormat'
import { differenceText } from './diffText'
import { levelWord } from './flameLook'

const MEASURE = { ns: 'time', bytes: 'memory', count: 'count' }

/** The comparison as text: every function by its own self, the largest change first. */
export default function DiffChanges({ merged, whole, unit, runtime, level, search, onOpen }) {
  const rows = useMemo(() => functionChanges(merged).map(r => ({ ...r, size: Math.abs(r.by) })), [merged])
  const shown = search.names ? rows.filter(r => search.names.has(r.name)) : rows
  const steady = rows.every(r => changeOf(r, whole).way === 'same')
  const columns = [
    {
      key: 'name', label: levelWord(runtime, level), align: 'left', mono: true, clip: 560, title: r => r.name,
      render: r => (
        <button type="button" className="prof-fn" onClick={(e) => { e.stopPropagation(); onOpen(r.name) }}>{shortName(r.name, runtime, level)}</button>
      ),
    },
    { key: 'baseline', label: 'Baseline', render: r => formatAmount(r.baseline, unit) },
    { key: 'head', label: 'Compared', render: r => formatAmount(r.head, unit) },
    { key: 'change', sortKey: 'size', label: 'Change', render: r => differenceText(r.baseline, r.head, unit) },
  ]
  return (
    <section className="panel prof-table prof-changes" aria-labelledby="prof-changes">
      <div className="panel-head is-divided">
        <span id="prof-changes">Largest changes</span>
        <span className="hint">
          {steady ? 'No function changed by more than 1% of the total.' : `By ${MEASURE[unit]} in the function itself. Pick one to find it in the graph.`}
        </span>
      </div>
      <SortableTable columns={columns} rows={shown} rowKey={r => r.name} defaultSort="size" onRowClick={r => onOpen(r.name)} empty="No functions match this search" />
    </section>
  )
}
