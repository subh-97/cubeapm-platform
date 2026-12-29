import { LOCATIONS, REGIONS } from '@/data/monitors'

/**
 * Where a monitor is checked from, a checkbox per location under its region.
 * At least one has to stay; the rule for what a few of them failing means is
 * said here, where it is being decided.
 */
export default function LocationFields({ chosen, script, problem, onChange }) {
  const flip = id => onChange(chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id])
  const all = chosen.length === LOCATIONS.length
  return (
    <div className="ae-field" id="ae-field-locations">
      <span className="ae-label" id="mon-locations-label">Locations</span>
      <p className="ae-hint" id="mon-locations-hint">
        {script
          ? 'Each run starts from the next of these locations, in turn.'
          : 'The address is checked from each of these. The monitor fails when at least half of them do.'}
      </p>
      <div
        role="group"
        aria-labelledby="mon-locations-label"
        aria-describedby={`mon-locations-hint${problem ? ' mon-locations-problem' : ''}`}
        className="mon-regions"
      >
        {REGIONS.map(region => (
          <fieldset key={region} className="mon-region">
            <legend>{region}</legend>
            {LOCATIONS.filter(l => l.region === region).map(l => (
              <label key={l.id} className="ae-check">
                <input type="checkbox" checked={chosen.includes(l.id)} aria-invalid={problem ? true : undefined} onChange={() => flip(l.id)} />
                {l.name} <span className="mon-region-id">{l.id}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      {problem && <span id="mon-locations-problem" className="ae-field-problem">{problem}</span>}
      <button type="button" className="ae-link" onClick={() => onChange(all ? [] : LOCATIONS.map(l => l.id))}>{all ? 'Clear all' : 'Choose all'}</button>
    </div>
  )
}
