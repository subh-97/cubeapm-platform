import { useMemo } from 'react'
import InfraCard from '@/components/infra/InfraCard'
import { busiestFirst, fleetLines } from '@/components/infra/infraTime'
import { beforeText } from '@/components/infra/infraPlace'
import { TOOLTIP_ROWS } from '@/components/charts/seriesBudget'

/**
 * A fleet's readings as three cards in a row, a line per member on each (every
 * host, every node, every Kafka cluster), with no legend: the tooltip names the
 * lines.
 *
 * A host keeps its colour on all three cards (it is keyed on the host's place
 * in the data's own order). Each card lists its hosts busiest first by the
 * window's mean, the order the tables sort by, and keeps a series budget of
 * its own, as the legend charts did: it draws the busiest its width can make
 * legible and offers the rest under the plot ("Show 20 more · Show all"). Its
 * tooltip lists the busiest TOOLTIP_ROWS of what is drawn, keeps the one under
 * the pointer, and counts the rest.
 *
 * `rowsAt(w)` is where `rows` came from, for a card's Compare. The earlier copy
 * lists the hosts in the page's order rather than re-ranking them by its own
 * means: re-ranked, the hosts at the edge of the budget trade places (an hour
 * back on CPU, a day back on disk), and the two charts would draw different
 * hosts under one title.
 *
 * `metrics` are the cards: { title, dataKey, seriesOf, fmt, tipFmt,
 * allowDecimals }, `dataKey` naming the row's mean and `seriesOf(row)` its
 * series.
 *
 * `before`, { rows, period }, is the same fleet one window earlier. With it, a
 * fleet of one prints its reading beside each title, and what the reading was
 * on hover. Two or more would need a figure each, which is what the table under
 * the cards is for, so they print none.
 */
export default function FleetCards({ rows, rowsAt, nameKey, noun, metrics, before }) {
  const cards = useMemo(() => metrics.map(m => {
    const order = busiestFirst(rows, nameKey, m.dataKey)
    const lone = before && rows.length === 1 ? rows[0] : null
    const same = list => list.find(r => r[nameKey] === lone[nameKey])
    const drawn = at => ({
      series: fleetLines(at, nameKey, m.seriesOf, order),
      ...(lone ? { value: m.tipFmt(same(at)?.[m.dataKey]) || undefined } : null),
    })
    return {
      ...m,
      ...drawn(rows),
      valueTitle: lone ? beforeText(same(before.rows)?.[m.dataKey], m.tipFmt, before.period) : undefined,
      forWindow: w => drawn(rowsAt(w)),
    }
  }), [rows, rowsAt, nameKey, metrics, before])
  return (
    <div className="infra-card-grid is-fleet">
      {cards.map(c => (
        <InfraCard
          key={c.dataKey}
          title={c.title}
          value={c.value}
          valueTitle={c.valueTitle}
          span="third"
          legend={false}
          tooltipLimit={TOOLTIP_ROWS}
          budgetNoun={noun}
          allowDecimals={c.allowDecimals}
          fmt={c.fmt}
          tipFmt={c.tipFmt}
          series={c.series}
          forWindow={c.forWindow}
        />
      ))}
    </div>
  )
}
