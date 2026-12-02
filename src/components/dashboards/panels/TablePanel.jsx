import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { formatValue } from '@/utils/explore/format'
import { presentValue } from '@/utils/dashboards/model'
import { useRevealRows } from '@/hooks/useRevealRows'
import SearchCount from '@/components/shared/SearchCount'
import { tableModel, sortTableRows } from '../panelSeries'

/**
 * A Table panel: a row per group, a column per query (study §9). The header
 * sticks; any header sorts, a second click reverses; "Default Sort On" is
 * config.defaultSortCol (0 the label, n the n-th column, highest first). A
 * cell takes its column's threshold or mapping severity (rule 1). The search
 * box shows when the panel's Search is on, and rows draw twenty at a time.
 */
export default function TablePanel({ panel, data }) {
  const cfg = panel.config ?? {}
  const formula = cfg.legend?.formula ?? 'avg'
  const labelKey = cfg.legend?.label?.[0] ?? ''
  const model = useMemo(() => tableModel(data.results, { formula, labelKey }), [data.results, formula, labelKey])
  const initial = cfg.defaultSortCol > 0 ? { col: Math.min(cfg.defaultSortCol - 1, model.columns.length - 1), desc: true } : { col: -1, desc: false }
  const [sort, setSort] = useState(initial)
  const [search, setSearch] = useState('')

  const matched = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? model.rows.filter(r => r.label.toLowerCase().includes(q)) : model.rows
  }, [model.rows, search])
  const sorted = useMemo(() => sortTableRows(matched, sort.col, sort.desc), [matched, sort])
  const { rows, sentinel } = useRevealRows(sorted, -1, search)

  const onSort = col => setSort(s => (s.col === col ? { col, desc: !s.desc } : { col, desc: col >= 0 }))
  const ariaSort = col => (sort.col === col ? (sort.desc ? 'descending' : 'ascending') : 'none')
  const Arrow = sort.desc ? ArrowDown : ArrowUp

  if (!model.rows.length) return <div className="dbp-empty">No data for this window</div>

  return (
    <div className="dbp-table-wrap">
      {cfg.showSearch && (
        <div className="dbp-table-search">
          <input
            type="search"
            className="dbp-input"
            placeholder="Search rows"
            aria-label={`Search ${panel.title || 'table'}`}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <SearchCount active={!!search.trim()} shown={matched.length} total={model.rows.length} noun="rows" />
        </div>
      )}
      <div className="dbp-table-scroll">
        <table className="dbp-table">
          <thead>
            <tr>
              <th aria-sort={ariaSort(-1)} className="lbl">
                <button type="button" onClick={() => onSort(-1)}>
                  {model.labelName || 'Series'}{sort.col === -1 && <Arrow aria-hidden="true" />}
                </button>
              </th>
              {model.columns.map((c, i) => (
                <th key={c.index} aria-sort={ariaSort(i)} className="num">
                  <button type="button" onClick={() => onSort(i)}>
                    {sort.col === i && <Arrow aria-hidden="true" />}{c.title}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <th scope="row" className="lbl" title={r.label}>{r.label}</th>
                {r.values.map((v, i) => {
                  const q = model.columns[i].query ?? {}
                  const p = presentValue(v, q)
                  return (
                    <td key={i} className="num" style={p.color ? { color: p.color } : undefined}>
                      {p.text ?? (Number.isFinite(v) ? formatValue(v, q.unit) : '—')}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {sentinel}
      </div>
    </div>
  )
}
