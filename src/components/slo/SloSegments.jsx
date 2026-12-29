import { radioGroupKeyDown } from '@/components/alerts/shared/alertShared'
import './slo.css'

/**
 * One choice of a few, as the app's segmented toggle: Days | Weeks | Months in
 * the page's toolbar, Inherited | Own target | Not counted in the SLO drawer. A
 * radio group, so it is one Tab stop and the arrows choose as they go.
 */
export default function SloSegments({ label, options, value, onChange }) {
  return (
    <div className="seg-toggle slo-seg" role="radiogroup" aria-label={label} onKeyDown={radioGroupKeyDown}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={`seg${o.value === value ? ' active' : ''}`}
          onClick={(e) => { if (o.value !== value) onChange(o.value, e) }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
