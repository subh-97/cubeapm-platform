import { X } from 'lucide-react'
import ExSelect from '@/components/explore/ExSelect'
import { STATIC_OPERATORS, ANOMALY_OPERATORS } from '@/utils/alerts/catalog'

const STATIC_OPTIONS = STATIC_OPERATORS.map(o => ({ value: o.op, label: o.words }))
const ANOMALY_OPTIONS = ANOMALY_OPERATORS.map(o => ({ value: o.op, label: o.words }))

/**
 * The two named tiers (docs/alerts/DESIGN.md D7). Production asks for a
 * "Condition" and an "Additional Condition (optional)" that tags
 * severity=critical; here they are what they are, Warning and Critical, and
 * either or both may be set. A row left empty is off.
 *
 * The operators are production's six (three for anomaly), verbatim, as words;
 * the sentence above writes the symbol. Each threshold carries its unit (R27):
 * a latency alert is in milliseconds while the APM charts show seconds, and
 * production's inputs say nothing about either.
 */
export default function TierRows({ kind, rows, unit, onTier, problems, onPeek }) {
  const anomaly = kind === 'anomaly'
  const options = anomaly ? ANOMALY_OPTIONS : STATIC_OPTIONS
  const suffix = anomaly ? 'deviations' : unit === 'count' ? '' : unit === 'x' ? '×' : unit
  // Where a link to the thresholds as a whole lands: the tier that is set, or
  // Warning, the first, when both or neither are (on review, 2026-12-17: Tune
  // on a Critical-only rule landed on Warning's empty value).
  const isSet = name => String(rows[name]?.value ?? '').trim() !== ''
  const whole = !isSet('warning') && isSet('critical') ? 'critical' : 'warning'
  return (
    // The preview opens over the steps as a value is typed, and stops above
    // this block (`data-ae-preview-keep`), so it never covers what is typed.
    <div className="ae-tiers" id="ae-field-tiers" tabIndex={-1} data-ae-preview-keep="">
      {['warning', 'critical'].map(name => {
        const row = rows[name]
        const problem = problems[`tier-${name}`]
        const label = name === 'warning' ? 'Warning' : 'Critical'
        const unset = name === whole && problems.tiers
        return (
          <div key={name} className={`ae-tier ${name}`} id={`ae-field-tier-${name}`}>
            <span className="ae-tier-name">{label} when</span>
            <ExSelect
              value={row.op}
              options={options}
              onChange={op => onTier(name, { op })}
              ariaLabel={`${label} condition`}
              width={200}
            />
            <span className={`ae-tier-input${problem ? ' invalid' : ''}`}>
              <input
                type="text"
                inputMode="decimal"
                value={row.value}
                placeholder="Not set"
                aria-label={`${label} threshold${suffix ? ` in ${suffix}` : ''}`}
                aria-invalid={problem || unset ? true : undefined}
                aria-describedby={[problem && `ae-tier-${name}-problem`, unset && 'ae-tiers-problem'].filter(Boolean).join(' ') || undefined}
                // Where a link to the thresholds lands (the editor's showField):
                // the value, not the condition before it.
                data-ae-focus={name === whole ? `tiers tier-${name}` : `tier-${name}`}
                // Focus in a value opens the preview, before anything is typed
                // (the user's call, 2026-12-18; typing a value did until then);
                // typing asks again, unless Esc folded it.
                onFocus={() => onPeek?.()}
                onChange={(e) => {
                  onTier(name, { value: e.target.value })
                  if (e.target.value.trim() !== '') onPeek?.()
                }}
              />
              {suffix && <span className="ae-tier-unit">{suffix}</span>}
            </span>
            {/* A cross empties the tier, right after its value (2026-12-17:
                an icon, a cross or a bin, centred, was the user's call, the
                cross ours; a "Clear" link until then, pinned to the row's
                top). It goes with the value, so focus goes to the value it
                emptied. */}
            {row.value !== '' && (
              <button
                type="button"
                className="hbtn icon-only ae-tier-clear"
                aria-label={`Clear the ${label} threshold`}
                title={`Clear the ${label} threshold`}
                onClick={e => {
                  const input = e.currentTarget.parentElement?.querySelector('input')
                  onTier(name, { value: '' })
                  input?.focus()
                }}
              >
                <X aria-hidden="true" />
              </button>
            )}
            {problem && <span id={`ae-tier-${name}-problem`} className="ae-field-problem">{problem}</span>}
          </div>
        )
      })}
      {anomaly && (
        <p className="ae-hint">
          A deviation is one standard deviation of the query&apos;s usual value at that time of day. The preview
          draws the usual range as a grey band; a reading outside it by the number set here fires.
        </p>
      )}
      {problems.tiers && <p id="ae-tiers-problem" className="ae-field-problem" role="status">{problems.tiers}</p>}
    </div>
  )
}
