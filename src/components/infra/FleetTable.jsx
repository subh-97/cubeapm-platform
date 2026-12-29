import { useMemo, useState } from 'react'
import TableQuerySearch from '@/components/TableQuerySearch'
import SearchCount from '@/components/shared/SearchCount'
import CardMenu from '@/components/CardMenu'
import { CellBar, SortableTable } from '@/components/shared/SortableTable'
import { parsePodQuery, matchesPod, highlightsFor } from '@/utils/tableQuery'
import { highlightTerms } from '@/utils/highlight'
import { metricLabels } from '@/components/infra/infraTime'
import { placeLink, beforeText } from '@/components/infra/infraPlace'

/**
 * The Summary table under a fleet's cards, for the sources that keep their place
 * in the address (Kafka, Nginx and the message systems): laid out and searched
 * as the Host list's is (HostTable in InfraView). Two things are its own. A name
 * is a link, and the row around it opens the same place. A figure's hover text
 * is what it was one window earlier (`before`, { rows, period }), with no column
 * of its own: these sources are level, and a column of small changes would read
 * as news.
 *
 * `columns` are the figures', each with the `fmt` that prints it and its hover
 * text alike, given the value and then its row. A share out of a hundred says
 * `bar` and is drawn over one. `cell` is a column that is not a figure, drawn
 * from its row and the words the search matched in it.
 *
 * `fields` are what the table is searched by. `nameKey` is the rows' name, no
 * two alike: the first field's, unless it is said. `mark` draws something ahead
 * of it. `placeOf(row)` is where a row leads. `className` is the table's, for a
 * page's own rules.
 */
export default function FleetTable({ rows, columns, fields, nameKey = fields[0].key, noun, defaultSort, before, placeOf, onPlace, mark, className }) {
  const [query, setQuery] = useState('')
  const { node, ok } = parsePodQuery(query, fields)
  const shown = useMemo(() => (ok ? rows.filter(r => matchesPod(node, r, fields)) : rows), [rows, node, ok, fields])
  // What the search matched in a column, by the key it draws.
  const hits = useMemo(() => {
    const byField = ok ? highlightsFor(node, fields) : {}
    return Object.fromEntries(fields.map(f => [f.key, byField[f.name] ?? []]))
  }, [node, ok, fields])
  const drawn = useMemo(() => {
    const then = new Map(before.rows.map(r => [r[nameKey], r]))
    const name = r => <a className="infra-row-link" {...placeLink(placeOf(r), onPlace)}>{highlightTerms(r[nameKey], hits[nameKey], 'svc-hit')}</a>
    const figure = (c, r) => {
      const fmt = v => c.fmt(v, r)
      return <span title={beforeText(then.get(r[nameKey])?.[c.key], fmt, before.period)}>{fmt(r[c.key])}</span>
    }
    return columns.map(c => {
      if (c.key === nameKey) return { ...c, render: mark ? r => <>{mark(r)}{name(r)}</> : name }
      if (c.cell) return { ...c, render: r => c.cell(r, hits[c.key] ?? []) }
      return { ...c, render: c.bar ? r => <CellBar fill={r[c.key]}>{figure(c, r)}</CellBar> : r => figure(c, r) }
    })
  }, [columns, nameKey, hits, before, placeOf, onPlace, mark])
  return (
    <div className="panel">
      <div className="panel-head is-stacked">
        <div className="panel-head-row">
          <div className="panel-head-left">Summary</div>
          <CardMenu kind="table" title="Summary" columns={metricLabels(columns)} />
        </div>
        <TableQuerySearch onApply={setQuery} fields={fields} status={<SearchCount active={!!query.trim()} shown={shown.length} total={rows.length} noun={noun} />} />
      </div>
      <SortableTable
        columns={drawn}
        rows={shown}
        rowKey={r => r[nameKey]}
        defaultSort={defaultSort}
        className={className}
        onRowClick={r => onPlace(placeOf(r))}
        empty={`No data matches “${query.trim()}”.`}
      />
    </div>
  )
}
