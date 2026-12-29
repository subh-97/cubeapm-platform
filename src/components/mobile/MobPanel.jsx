import { useCallback, useContext } from 'react'
import MetricPanel from '@/components/browser/MetricPanel'
import { CardActionContext } from '@/components/CardMenu'
import { csvCell, downloadCsv } from '@/utils/explore/csv'

/**
 * A tab's list: Browser's Table | Graph panel, whose Download CSV is real.
 *
 *   csv      { name, columns: [{ label, value(row) }], rows }: raw figures, not
 *            the rounded ones on screen, in the order the rows are handed over
 */
export default function MobPanel({ csv, page, ...panel }) {
  const other = useContext(CardActionContext)
  const act = useCallback((action, title) => {
    if (action !== 'Download CSV') { other?.(action, title); return }
    const lines = csv.rows.map(r => csv.columns.map(c => csvCell(c.value(r))).join(','))
    const text = lines.length ? [csv.columns.map(c => csvCell(c.label)).join(','), ...lines].join('\n') : ''
    if (!downloadCsv(text, csv.name)) page.toast('There is nothing to download in this time range.')
  }, [csv, other, page])
  return (
    <CardActionContext.Provider value={act}>
      <MetricPanel search={page.search} onSearch={page.onSearch} view={page.state.view} onView={page.onView} {...panel} />
    </CardActionContext.Provider>
  )
}
