import { useMemo, useState } from 'react'
import TableQuerySearch from '@/components/TableQuerySearch'
import SearchCount from '@/components/shared/SearchCount'
import CardMenu from '@/components/CardMenu'
import { SortableTable } from '@/components/shared/SortableTable'
import { parsePodQuery, matchesPod, highlightsFor } from '@/utils/tableQuery'
import { highlightTerms } from '@/utils/highlight'
import { metricLabels } from '@/components/infra/infraTime'
import { placeLink, beforeText } from '@/components/infra/infraPlace'

/**
 * The Summary table under a Kafka or Nginx fleet's cards: one name column, the
 * rest figures, laid out and searched as the Host list's is (HostTable in
 * InfraView). Two things are its own. A name is a link, because these two
 * sources keep their place in the address, and the row around it opens the same
 * place. A figure's hover text is what it was one window earlier (`before`,
 * { rows, period }), with no column of its own: both sources are level, and a
 * column of small changes would read as news.
 *
 * `columns` are the figures', each with the `fmt` that prints it and its hover
 * text alike. `fields` has the one field the table is searched by, and its key
 * is the rows' name. `placeOf(row)` is where a row leads.
 */
export default function FleetTable({ rows, columns, fields, noun, defaultSort, before, placeOf, onPlace }) {
  const [query, setQuery] = useState('')
  const [{ name: field, key: nameKey }] = fields
  const { node, ok } = parsePodQuery(query, fields)
  const shown = useMemo(() => (ok ? rows.filter(r => matchesPod(node, r, fields)) : rows), [rows, node, ok, fields])
  const hits = useMemo(() => (ok ? highlightsFor(node, fields)[field] : []), [node, ok, fields, field])
  const drawn = useMemo(() => {
    const then = new Map(before.rows.map(r => [r[nameKey], r]))
    return columns.map(c => (c.key === nameKey
      ? {
          ...c,
          render: r => (
            <a className="infra-row-link" {...placeLink(placeOf(r), onPlace)}>{highlightTerms(r[nameKey], hits, 'svc-hit')}</a>
          ),
        }
      : {
          ...c,
          render: r => <span title={beforeText(then.get(r[nameKey])?.[c.key], c.fmt, before.period)}>{c.fmt(r[c.key])}</span>,
        }
    ))
  }, [columns, nameKey, hits, before, placeOf, onPlace])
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
        onRowClick={r => onPlace(placeOf(r))}
        empty={`No data matches “${query.trim()}”.`}
      />
    </div>
  )
}
