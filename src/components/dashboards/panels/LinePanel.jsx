import { useMemo, useState } from 'react'
import ExploreChart from '@/components/explore/ExploreChart'
import ExploreLegend from '@/components/explore/ExploreLegend'
import { buildChartModel, SHOW_ALL, LEGEND_LIMIT } from '@/utils/explore/series'
import { namedSeries, NAME_KEY } from '../panelSeries'

const LEGEND_STEP = 20

/**
 * A Line Chart panel: Explore's chart and legend (the same engine production
 * draws this panel with), one series per query and group. Isolating a series
 * from the legend is the viewer's, for this sitting, and is never saved
 * (study §7). The legend sits right, below, or nowhere (config.legend.pos);
 * below, it takes at most two fifths of the panel.
 */
export default function LinePanel({ panel, data, height, onZoom }) {
  const cfg = panel.config ?? {}
  const pos = cfg.legend?.pos ?? 'right'
  const formula = cfg.legend?.formula ?? 'avg'
  const labelKey = cfg.legend?.label?.[0] ?? ''
  const unit = data.results[0]?.query?.unit ?? 'number'
  const [search, setSearch] = useState('')
  const [selection, setSelection] = useState(SHOW_ALL)
  const [limit, setLimit] = useState(LEGEND_LIMIT)
  const [hoverKey, setHoverKey] = useState(null)

  const series = useMemo(() => namedSeries(data.results, { labelKey }), [data.results, labelKey])
  const model = useMemo(() => buildChartModel({
    series, legendLabel: NAME_KEY, formula, stack: !!cfg.stack, search, limit, selection,
  }), [series, formula, cfg.stack, search, limit, selection])

  const legendBelow = pos === 'bottom'
  const legendH = legendBelow ? Math.min(Math.round(height * 0.4), 160) : height
  const chartH = Math.max(80, legendBelow ? height - legendH - 6 : height)

  return (
    <div className={`dbp-line legend-${pos}`} style={{ height }}>
      <div className="dbp-line-chart">
        <ExploreChart
          model={model}
          resolved={data.resolved}
          unit={unit}
          stack={!!cfg.stack}
          height={chartH}
          onZoom={onZoom}
          hoverKey={hoverKey}
          status={data.status === 'ready' && !series.length ? 'empty' : data.status}
          stale={data.stale}
        />
      </div>
      {pos !== 'none' && (
        <div className="dbp-line-legend" style={legendBelow ? { height: legendH } : undefined}>
          <ExploreLegend
            model={model}
            unit={unit}
            search={search}
            onSearchChange={setSearch}
            selection={selection}
            onSelectionChange={setSelection}
            onShowMore={() => setLimit(l => l + LEGEND_STEP)}
            onShowAll={() => setLimit(Infinity)}
            onShowFewer={() => setLimit(LEGEND_LIMIT)}
            hoverKey={hoverKey}
            onHoverKey={setHoverKey}
          />
        </div>
      )}
    </div>
  )
}
