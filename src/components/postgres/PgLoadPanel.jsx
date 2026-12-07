import { useMemo, useState } from 'react'
import DrilldownPlot from '@/components/charts/DrilldownPlot'
import ChartActions from '@/components/charts/ChartActions'
import TitleDropdown from '@/components/shared/TitleDropdown'
import InfoTip from '@/components/shared/InfoTip'
import { pgLoadForWindow, PG_SLICES } from '@/data/postgres'
import { sliceColor } from '@/utils/chartPalette'
import { collapseSpacing } from '@/utils/sql/formatSql'
import { fmtAas, fmtPct } from './pgFormat'

const SLICE_LABEL = Object.fromEntries(PG_SLICES.map(s => [s.id, s.label]))
const SLICE_BY_LABEL = Object.fromEntries(PG_SLICES.map(s => [s.label, s.id]))

/**
 * Production's `DB Load (average active sessions)`, in the service Detail
 * tab's drilldown frame (docs/query-insights/DESIGN.md D3): stacked load by a
 * slice the title picks, a legend that carries what production's Waits &
 * Dimensions tab did (each layer's average AAS and its share of load), the
 * host's vCPUs as a dashed ceiling, and whatever a tab lays over it: blocking
 * shaded, a snapshot marked, a click that picks a moment.
 *
 * For one query (Query Detail) the same panel reads `AAE`, filtered to it.
 */
export default function PgLoadPanel({
  win, instanceId, slice, onSlice, slices = PG_SLICES.map(s => s.id), filter, title = 'DB load', unit = 'AAS',
  selected, setSelected, defaultSelected = null, intervals, marker, onPick, ceiling = true, syncId, onFocus, info,
  card = false, cardTitle,
}) {
  const [search, setSearch] = useState('')
  // Locks opens with the Lock layer isolated (D7); a reader clears it like any.
  const [ownSelected, setOwnSelected] = useState(slice === 'wait_type' ? defaultSelected : null)
  const sel = setSelected ? selected : ownSelected
  const setSel = setSelected ?? setOwnSelected

  const build = useMemo(() => {
    const cache = new WeakMap()
    return w => {
      if (cache.has(w)) return cache.get(w)
      const d = pgLoadForWindow(w, instanceId, slice, filter)
      const out = d && {
        vcpus: d.vcpus,
        layers: d.layers.map((l, i) => ({
          key: l.key,
          label: slice === 'query' ? collapseSpacing(l.label) : l.label,
          title: slice === 'query' ? l.label : undefined,
          mono: slice === 'query',
          color: sliceColor(slice === 'wait_type' || slice === 'wait_event' ? l.key : `~${l.key}`, i),
          value: l.aas,
          pct: l.pct,
        })),
        layerSeries: d.layers.map(l => ({ key: l.key, series: l.series })),
        // No Total row or line: here it is only the stack's own top, which the
        // layers already draw. The axis still has to reach it.
        stackTop: Math.max(0, ...d.total.series.map(p => p.value ?? 0)),
      }
      cache.set(w, out)
      return out
    }
  }, [instanceId, slice, filter])

  const plot = w => {
    const d = build(w)
    if (!d) return null
    return (
      <DrilldownPlot
        layers={d.layers}
        layerSeries={d.layerSeries}
        maxValue={d.stackTop}
        renderValue={(v, row) => (
          <>{fmtAas(v)}<span className="drill2-unit"> {unit}{row ? ` · ${fmtPct(row.pct)}` : ''}</span></>
        )}
        tooltipFormat={v => `${fmtAas(v)} ${unit}`}
        axisFormat={v => fmtAas(v)}
        ceiling={ceiling && d.vcpus ? { value: d.vcpus, label: `${d.vcpus} vCPUs` } : null}
        intervals={w === win ? intervals : undefined}
        marker={w === win ? marker : undefined}
        onPick={w === win ? onPick : undefined}
        search={search}
        setSearch={setSearch}
        selected={sel}
        setSelected={setSel}
        searchNoun={slice === 'wait_type' ? 'wait types' : slice === 'query' ? 'queries' : `${SLICE_LABEL[slice].toLowerCase()}s`}
        height={card ? 200 : 260}
        syncId={syncId}
        win={w}
        onFocus={onFocus}
      />
    )
  }

  const chartTitle = `${title} by ${SLICE_LABEL[slice]}`
  const view = { win, comparable: true, render: plot }
  const options = slices.map(id => SLICE_LABEL[id])

  // As one chart card in a grid of them (Query Detail's "Sessions Running It,
  // by Wait Type", production's sixth chart): the card's header and height,
  // a fixed slice, the legend beside the plot as production draws it.
  if (card) {
    return (
      <div className="runtime-chart-card rt-half pg-load-card">
        <div className="clbl">
          <span className="clbl-text">{cardTitle}{info && <InfoTip label={`About ${cardTitle}`}>{info}</InfoTip>}</span>
          <ChartActions title={cardTitle} view={{ win, comparable: true, render: plot }} />
        </div>
        {plot(win)}
      </div>
    )
  }

  return (
    <div className="panel pg-load-panel">
      <div className="panel-head is-divided">
        <div className="panel-head-left">
          <span className="pg-load-title">{title} by</span>
          {onSlice
            ? <TitleDropdown value={SLICE_LABEL[slice]} options={options} onChange={label => { setSel(null); onSlice(SLICE_BY_LABEL[label]) }} ariaLabel={`Slice ${title} by`} />
            : <span className="pg-load-title">{SLICE_LABEL[slice]}</span>}
          <InfoTip label={`About ${title}`}>
            {info ?? (
              <>
                Average active sessions: how many sessions were running or waiting, on average, over
                the range. Sampled every 10 s from pg_stat_activity. Above the dashed vCPU line,
                sessions queue for a core. The legend lists each layer&apos;s average and its share of load.
              </>
            )}
          </InfoTip>
        </div>
        <ChartActions title={chartTitle} view={view} />
      </div>
      {plot(win)}
    </div>
  )
}
