import CardMenu from '@/components/CardMenu'
import ScoreFigure from '@/components/shared/ScoreFigure'

/**
 * The service page's KPI row, shared: four cards, each a label with its ⋮, a
 * figure (ScoreFigure) and, when the page has one, the figure against the
 * previous period under it (CLAUDE.md rule 6). `status`, from a status.js
 * resolver, is on the card as a class and draws nothing: the severity border
 * came off on 2026-12-02, and the number is never coloured.
 *
 * A card is `{ lbl, val, unit, status, change?, title?, menu? }`. `change` is a
 * node (see utils/changeText) and is left out where the page has nothing to
 * compare; a row without one draws exactly what the service page always has.
 * `menu: false` leaves out the ⋮, for a figure that can be neither alerted on
 * nor explored (a monitor's uptime).
 */
export default function KpiCardRow({ cards }) {
  return (
    <div className="kpi-grid">
      {cards.map(c => (
        <div key={c.lbl} className={`kpi-card ${c.status}`} title={c.title}>
          <div className="kpi-card-head">
            <span className="lbl">{c.lbl}</span>
            {c.menu !== false && <CardMenu kind="metric" title={c.lbl} />}
          </div>
          <ScoreFigure className="val" value={c.val} unit={c.unit} />
          {c.change != null && <div className="kpi-change">{c.change}</div>}
        </div>
      ))}
    </div>
  )
}
