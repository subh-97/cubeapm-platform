/**
 * A number with its unit, as the alert editor's thresholds are drawn. The box is
 * text, not `type="number"`: a browser drops what it cannot read ("0,5") and
 * hands over nothing, and the drawers want to say what is wrong with it
 * (utils/slo/targetDrafts.js parseNumber). `field` is the issue's own name, which
 * makes the id a refused Save looks for.
 */
export default function NumberBox({ field, label, unit, value, onChange, onLeave, problem, problemId, disabled, placeholder }) {
  return (
    <span className={`ae-tier-input slo-number${problem ? ' invalid' : ''}${disabled ? ' is-off' : ''}`}>
      <input
        id={`ae-field-${field}`}
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? problemId : undefined}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
        onBlur={onLeave}
      />
      <span className="ae-tier-unit" aria-hidden="true">{unit}</span>
    </span>
  )
}
