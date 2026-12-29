// What a breakdown of a message system draws, for StackPanel: a cluster's
// messages or its lag, by topic, by queue or by consumer group.

/** What lag means where consumer groups read topics: Kafka, and Amazon MSK. */
export const GROUP_LAG_INFO = 'Messages written to the topic that the group has not read yet. A line that comes back down, or stays level, belongs to a group that is keeping up. A line that only climbs belongs to one that is falling behind.'

// The buckets that have happened: after now there is nothing to add up, and a
// Total of nothing would read as a zero.
const past = rows => rows.filter(r => r.value != null)

/**
 * DrilldownPlot's `layers`, `layerSeries` and `total` from a list of items, each
 * { key, label, color, value, series, place }, in the order given.
 *
 * The Total is the layers' sum, which is the cluster's own figure in its row of
 * the table (data/kafkaNginx, data/messageQueues). A panel of one layer has
 * none: it would be the same line twice.
 */
export function stackOf(items) {
  const layers = items.map(({ key, label, color, value, place }) => ({ key, label, color, value, place }))
  const layerSeries = items.map(it => ({ key: it.key, series: past(it.series) }))
  if (layers.length < 2) return { layers, layerSeries }
  const sum = values => values.reduce((a, v) => a + v, 0)
  return {
    layers,
    layerSeries,
    total: {
      label: 'Total',
      value: layers.some(l => l.value == null) ? null : sum(layers.map(l => l.value)),
      series: layerSeries[0].series.map((r, i) => ({ ...r, value: sum(layerSeries.map(l => l.series[i].value)) })),
    },
  }
}
