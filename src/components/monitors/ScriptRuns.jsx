import { useMemo, useState } from 'react'
import { fmtLoadTime } from '@/components/charts/chartDefaults'
import AppLink from '@/components/shared/AppLink'
import FilterChips from '@/components/shared/FilterChips'
import { CellBar, SortableTable } from '@/components/shared/SortableTable'
import { stampText, whenText } from '@/utils/monitors/model'
import { runPlace, stepText } from '@/utils/monitors/script'
import { rangeLabel } from '@/utils/timeRange'
import MonitorStateChip from './MonitorStateChip'

const keyOf = r => r.id
const KINDS = [
  { id: 'all', label: 'All', keep: () => true },
  { id: 'failed', label: 'Failed', keep: r => !r.ok },
  { id: 'passed', label: 'Passed', keep: r => r.ok },
]

/**
 * Every run of the range, newest first; one opens in the panel above it.
 * `selected` is the run open there, `hrefOf(run)` the address that opens it.
 */
export default function ScriptRuns({ runs, timeRange, selected, hrefOf, onOpen }) {
  const [kind, setKind] = useState('all')
  const chips = useMemo(() => KINDS.map(k => ({ id: k.id, label: k.label, count: runs.filter(k.keep).length })), [runs])
  const rows = useMemo(() => runs.filter(KINDS.find(k => k.id === kind).keep), [runs, kind])
  const columns = useMemo(() => {
    // Ninety days of a script are 129,600 runs, too many to spread into Math.max.
    const longest = runs.reduce((most, r) => Math.max(most, r.durationMs), 1)
    return [
      {
        key: 'atSec', label: 'Time', align: 'left',
        render: r => <AppLink className="mon-name" href={hrefOf(r)} onOpen={() => onOpen(r)} title={`Open the run that ended ${stampText(r.atSec)}`}>{whenText(r.atSec)}</AppLink>,
      },
      { key: 'location', label: 'Location', align: 'left', render: runPlace },
      { key: 'state', label: 'Result', align: 'left', sortKey: 'failedStep', render: r => <MonitorStateChip state={r.state} label={r.ok ? 'Passed' : 'Failed'} /> },
      { key: 'durationMs', label: 'Duration', render: r => <CellBar fill={(r.durationMs / longest) * 100}>{fmtLoadTime(r.durationMs)}</CellBar> },
      {
        key: 'failedAt', label: 'Failed at', align: 'left', sortKey: 'failedStep',
        render: r => (r.ok ? <span className="mon-muted">—</span> : `Step ${r.failedStep}, ${stepText(r.steps[r.failedStep - 1])}`),
      },
    ]
  }, [runs, hrefOf, onOpen])
  return (
    <section className="panel mon-runs" aria-labelledby="mon-runs-title">
      <div className="panel-head">
        <div className="mon-head-words">
          <span id="mon-runs-title">Runs</span>
          <span className="hint">{rangeLabel(timeRange)}</span>
        </div>
        <FilterChips options={chips} active={kind} onChange={setKind} ariaLabel="Which runs to list" />
      </div>
      <SortableTable
        className="mon-table"
        columns={columns}
        rows={rows}
        rowKey={keyOf}
        onRowClick={onOpen}
        selectedKey={selected}
        empty={!runs.length ? 'No runs in this range.' : kind === 'failed' ? 'No run failed in this range.' : 'No run passed in this range.'}
      />
    </section>
  )
}
