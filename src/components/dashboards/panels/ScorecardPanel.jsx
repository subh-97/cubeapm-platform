import ScoreFigure from '@/components/shared/ScoreFigure'
import { formatValue } from '@/utils/explore/format'
import { presentValue } from '@/utils/dashboards/model'
import { scorecardValues, splitUnit } from '../panelSeries'

const SEVERITY_WORD = { critical: 'Critical', warning: 'Warning', healthy: 'Healthy', info: 'Info' }

/**
 * A reading as drawn: a mapping's text, or the number and its unit; and, as
 * words for its hover text, the severity its thresholds or mappings give it.
 */
function figure(reading) {
  const q = reading.query ?? {}
  const shown = presentValue(reading.value, q)
  const [num, unit] = Number.isFinite(reading.value) ? splitUnit(formatValue(reading.value, q.unit)) : ['NA', '']
  const severity = SEVERITY_WORD[shown.status]
  return { text: shown.text, num, unit, hover: severity ? `${severity}, by this panel's thresholds or mappings` : undefined }
}

/**
 * A Scorecard panel: one figure, its first query's reading. It had an optional
 * smaller second figure beside it (production's Secondary) until the user had
 * it removed (2 Dec 2026), and a change-since-the-window-before line until
 * the day before (docs/decisions/dashboards.md): a scorecard is one value.
 *
 * It is a variant of the Service page Overview's KPI card (the user's call,
 * 2 Dec 2026), and its figure is every scorecard's (`ScoreFigure`): the app's
 * sans, weight 600, in primary text, with a grey unit, shrunk to fit when too
 * long for the card. Its size follows the card's width and height (D15), so
 * resizing the scorecard grows or shrinks its number (dashboards.css).
 *
 * Like the KPI card's, the figure stays in primary text whatever its severity:
 * a threshold or mapping no longer colours it (it did until that change), and
 * the severity it gives is in the figure's hover text. A mapping's text still
 * replaces the number (study §15).
 */
export default function ScorecardPanel({ panel, data }) {
  const formula = panel.config?.legend?.formula ?? 'avg'
  // Only the first visible query is read, so one saved with a second query
  // (from before scorecards were one value) still shows one figure.
  const [primary] = scorecardValues(data.results, formula)
  const main = primary ? figure(primary) : null
  if (!main) return <div className="dbp-empty">No data for this window</div>

  return (
    <div className="dbp-score">
      <div className="dbp-score-row">
        <ScoreFigure className="dbp-score-value" value={main.text ?? main.num} unit={main.text ? null : main.unit} title={main.hover} />
      </div>
    </div>
  )
}
