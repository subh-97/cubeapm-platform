import { useContext, useMemo, useState } from 'react'
import DrilldownPlot from '@/components/charts/DrilldownPlot'
import ChartActions from '@/components/charts/ChartActions'
import InfoTip from '@/components/shared/InfoTip'
import { InfraTime, busiestFirst, perWindow } from '@/components/infra/infraTime'
import { stackOf } from '@/components/infra/infraStack'
import { fmtPlainTick, fmtRpm2 } from '@/components/charts/chartDefaults'

/**
 * One breakdown of a message system, in the service page's Latency Drilldown
 * frame: the panel head with its Expand and ⋮, the stack, and the legend that
 * searches, isolates a layer and opens what it is. It was Kafka's own panel, and
 * RabbitMQ, Amazon MQ, Amazon MSK and Queues draw theirs in it too.
 *
 *   layersAt  w → the layers over a window, as stackOf takes them. A layer with a
 *             `place` opens it from its row. Hand the same function from one
 *             render to the next: the windows it has built are kept with it.
 *   noun      what the legend lists, for its search ('groups')
 *   ranked    lists the largest first, by the page's window, and keeps that order
 *             in a Compare: ranked again by its own figures, the earlier chart
 *             would stack the same layers another way
 *   whole     a count, whose axis ticks at whole numbers
 *   height    the plot's, for a legend that is longer than the panel's own
 *
 * The search and the isolated layer live here and not in the plot, because
 * Expand and Compare draw the plot again and must open on what the panel shows.
 */
export default function StackPanel({ title, info, noun, layersAt, ranked = false, fmt = fmtRpm2, tick = fmtPlainTick, whole = false, height, onPlace }) {
  const { win, setTimeRange, syncId } = useContext(InfraTime)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)
  const at = useMemo(() => {
    const order = ranked ? busiestFirst(layersAt(win), 'key', 'value') : null
    return perWindow(w => {
      const items = layersAt(w)
      return stackOf(order ? order.map(key => items.find(it => it.key === key)).filter(Boolean) : items)
    })
  }, [layersAt, ranked, win])

  const plot = w => {
    const { layers, layerSeries, total } = at(w)
    const placeOf = key => layers.find(l => l.key === key).place
    return (
      <DrilldownPlot
        layers={layers}
        layerSeries={layerSeries}
        total={total}
        renderValue={fmt}
        tooltipFormat={fmt}
        axisFormat={tick}
        allowDecimals={!whole}
        search={search}
        setSearch={setSearch}
        selected={selected}
        setSelected={setSelected}
        searchNoun={noun}
        onOpenLayer={layers.some(l => l.place) ? key => onPlace(placeOf(key)) : undefined}
        openLayerTitle={key => `Open ${placeOf(key).section2}`}
        height={height}
        syncId={syncId}
        win={w}
        onFocus={setTimeRange}
      />
    )
  }

  return (
    <div className="panel">
      <div className="panel-head is-divided">
        <div className="panel-head-left">
          {title}
          {info && <InfoTip label={`About ${title.toLowerCase()}`}>{info}</InfoTip>}
        </div>
        <ChartActions title={title} view={{ win, comparable: true, render: plot }} />
      </div>
      {plot(win)}
    </div>
  )
}
