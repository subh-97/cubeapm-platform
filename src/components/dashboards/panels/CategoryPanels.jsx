import { useMemo, useState } from 'react'
import { PieChart, Pie, Cell, Tooltip, Treemap, ResponsiveContainer } from 'recharts'
import { formatValue } from '@/utils/explore/format'
import { seriesColour } from '@/utils/explore/series'
import { presentValue } from '@/utils/dashboards/model'
import { reducedValues } from '../panelSeries'

// The three panels that read ONE figure per group: Horizontal Bar, Pie and
// TreeMap (study §12–14). Colours are the chart palette's — blues, purples,
// teals, pinks — never a status hue, which production's palette spends on
// pie slices and tiles that mean nothing of the kind (study D11, rule 2). A
// bar alone may take a severity, from the panel's thresholds.

function useCategories(panel, data) {
  const formula = panel.config?.legend?.formula ?? 'avg'
  const labelKey = panel.config?.legend?.label?.[0] ?? ''
  return useMemo(() => reducedValues(data.results, { formula, labelKey }), [data.results, formula, labelKey])
}

const unitOf = data => data.results[0]?.query?.unit ?? 'number'

function CategoryTooltip({ active, payload, unit, total }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  const v = p.value ?? p.size
  return (
    <div className="dbp-tip">
      <div className="dbp-tip-name">{p.name}</div>
      <div className="dbp-tip-val">{formatValue(v, unit)}{total > 0 && <span> · {((v / total) * 100).toFixed(1)}%</span>}</div>
    </div>
  )
}

/**
 * Horizontal bars, largest first, each labelled on the left and valued at its
 * end. Rows share the panel's height up to a comfortable thickness, so a taller
 * panel gives thicker bars rather than padding (production's are a fixed 8px).
 */
export function BarPanel({ panel, data, height }) {
  const cats = useCategories(panel, data)
  const unit = unitOf(data)
  const q = data.results[0]?.query ?? {}
  if (!cats.length) return <div className="dbp-empty">No data for this window</div>
  const max = cats[0].value || 1
  const rowH = Math.max(18, Math.min(34, Math.floor((height - 8) / cats.length)))
  return (
    <div className="dbp-bars" role="list">
      {cats.map(c => {
        const shown = presentValue(c.value, q)
        return (
          <div key={c.name} className="dbp-bar-row" role="listitem" style={{ height: rowH }} title={`${c.name}: ${formatValue(c.value, unit)}`}>
            <span className="dbp-bar-label">{c.name}</span>
            <span className="dbp-bar-track">
              <span className="dbp-bar-fill" style={{ width: `${Math.max(0.5, (c.value / max) * 100)}%`, background: shown.color ?? seriesColour(0) }} />
              <span className="dbp-bar-val">{shown.text ?? formatValue(c.value, unit)}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

/**
 * A pie with a searchable legend beside it or under it (config.legend.pos),
 * listed largest first. The largest slice carries its value and share inside
 * it, as production's does; the others say theirs on hover and in the legend.
 */
export function PiePanel({ panel, data, height }) {
  const cats = useCategories(panel, data)
  const unit = unitOf(data)
  const pos = panel.config?.legend?.pos ?? 'right'
  const [search, setSearch] = useState('')
  const [hover, setHover] = useState(null)
  if (!cats.length) return <div className="dbp-empty">No data for this window</div>
  const total = cats.reduce((a, c) => a + c.value, 0)
  const listed = search.trim() ? cats.filter(c => c.name.toLowerCase().includes(search.trim().toLowerCase())) : cats
  const pieSize = pos === 'bottom' ? Math.max(80, height * 0.6) : height
  const top = cats[0]

  return (
    <div className={`dbp-pie legend-${pos}`} style={{ height }}>
      <div className="dbp-pie-chart" style={{ height: pieSize }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={cats} dataKey="value" nameKey="name" innerRadius="0%" outerRadius="92%" isAnimationActive={false} stroke="var(--card)" strokeWidth={1}
              onMouseEnter={(_, i) => setHover(i)} onMouseLeave={() => setHover(null)}>
              {cats.map((c, i) => <Cell key={c.name} fill={seriesColour(i)} fillOpacity={hover == null || hover === i ? 1 : 0.45} />)}
            </Pie>
            <Tooltip content={p => <CategoryTooltip {...p} unit={unit} total={total} />} isAnimationActive={false} />
          </PieChart>
        </ResponsiveContainer>
        {top.value / total > 0.25 && (
          <div className="dbp-pie-centre" aria-hidden="true">
            <b>{formatValue(top.value, unit)}</b>
            <span>{((top.value / total) * 100).toFixed(1)}%</span>
          </div>
        )}
      </div>
      {pos !== 'none' && (
        <div className="dbp-pie-legend">
          {cats.length > 6 && (
            <input type="search" className="dbp-input" placeholder="Search" aria-label="Search the legend" value={search} onChange={e => setSearch(e.target.value)} />
          )}
          <ul>
            {listed.map(c => {
              const i = cats.indexOf(c)
              return (
                <li key={c.name} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className={hover === i ? 'hl' : undefined}>
                  <span className="sw" style={{ background: seriesColour(i) }} />
                  <span className="nm" title={c.name}>{c.name}</span>
                  <span className="vl">{formatValue(c.value, unit)}</span>
                  <span className="pc">{((c.value / total) * 100).toFixed(1)}%</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

// A tile's label: the name, then the value, each only if the tile has room,
// and cut with an ellipsis rather than overflowing into its neighbours
// (production's overlap, study D9).
function Tile(props) {
  const { x, y, width, height, index, name, size, unit, depth } = props
  if (depth !== 1 || !(width > 0) || !(height > 0)) return null
  const fit = (text, px) => {
    const max = Math.floor((width - 10) / (px * 0.6))
    if (max < 3) return null
    return text.length > max ? `${text.slice(0, max - 1)}…` : text
  }
  const name1 = height >= 22 ? fit(String(name), 11) : null
  const val = height >= 40 ? fit(formatValue(size, unit), 11) : null
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill={seriesColour(index)} fillOpacity={0.85} stroke="var(--card)" strokeWidth={2} />
      {name1 && <text x={x + width / 2} y={y + height / 2 - (val ? 7 : -4)} textAnchor="middle" className="dbp-tile-name">{name1}</text>}
      {val && <text x={x + width / 2} y={y + height / 2 + 11} textAnchor="middle" className="dbp-tile-val">{val}</text>}
    </g>
  )
}

/** Tiles sized by value, labelled where they fit. */
export function TreemapPanel({ panel, data, height }) {
  const cats = useCategories(panel, data)
  const unit = unitOf(data)
  if (!cats.length) return <div className="dbp-empty">No data for this window</div>
  const total = cats.reduce((a, c) => a + c.value, 0)
  const tiles = cats.map(c => ({ name: c.name, size: c.value }))
  return (
    <div className="dbp-treemap" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <Treemap data={tiles} dataKey="size" nameKey="name" isAnimationActive={false} content={<Tile unit={unit} />}>
          <Tooltip content={p => <CategoryTooltip {...p} unit={unit} total={total} />} isAnimationActive={false} />
        </Treemap>
      </ResponsiveContainer>
    </div>
  )
}
