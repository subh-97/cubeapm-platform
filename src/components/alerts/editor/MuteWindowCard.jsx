import { useId, useMemo } from 'react'
import ExSelect from '@/components/explore/ExSelect'
import { WEEKDAYS, WEEKDAY_SHORT, weekSegments, muteWindowState, windowSummary } from '@/utils/alerts/muteWeek'
import WeekGrid from './WeekGrid.jsx'
import './alert-editor.css'

// Every zone the browser knows, with its offset, the way production lists them
// ("Asia/Calcutta +05:30"). Built once: a formatter per zone is the cost.
let ZONES = null
function zoneOptions(current) {
  if (!ZONES) {
    const names = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC']
    ZONES = names.map(z => ({ value: z, label: z.replace(/_/g, ' '), description: offsetOf(z) }))
  }
  return current && !ZONES.some(o => o.value === current)
    ? [{ value: current, label: current.replace(/_/g, ' '), description: offsetOf(current) }, ...ZONES]
    : ZONES
}
function offsetOf(zone) {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(new Date())
      .find(p => p.type === 'timeZoneName')?.value ?? ''
    return part.replace('GMT', 'UTC') || 'UTC'
  } catch {
    return ''
  }
}

const clock = sec => new Date(sec * 1000).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })

/**
 * A one-off mute window (docs/alerts/DESIGN.md D10, reference §9.2): when it
 * starts, how long it holds, on which days, in which timezone — production's
 * fields — drawn as a week so an overnight window is seen to run into the next
 * morning, and saying whether it holds right now or when it next opens.
 *
 * Framed as step 3's receiver card since 2026-12-22 (the user's call; D10
 * revised): no fill, a title saying what the window is ("Mute window 1 ·
 * 21:00 for 10h · Mon–Fri · Asia/Calcutta", "Not set" until it starts and
 * lasts) with Delete on its line, the three fields sharing a row, then the
 * days, then the week, each headed as a field is (a label, its help, the
 * control) and taking the card's width.
 */
export default function MuteWindowCard({ index, window: w, onChange, onRemove, problem, nowSec }) {
  const id = useId()
  const set = patch => onChange({ ...w, ...patch })
  const segs = useMemo(() => weekSegments(w), [w])
  const state = useMemo(() => (problem ? null : muteWindowState(w, nowSec)), [w, nowSec, problem])
  const toggleDay = d => set({ weekdays: w.weekdays.includes(d) ? w.weekdays.filter(x => x !== d) : WEEKDAYS.filter(x => x === d || w.weekdays.includes(x)) })
  const name = `mute window ${index + 1}`
  const summary = windowSummary(w)

  return (
    <div className={`ae-mute${problem ? ' invalid' : ''}`} id={`ae-field-mute-${index}`} tabIndex={-1} role="group" aria-labelledby={`${id}-title`}>
      <div className="ae-mute-head">
        <p id={`${id}-title`} className="ae-dest-title">
          Mute window {index + 1}
          <span className="ae-dest-title-meta">
            {' · '}
            {summary ?? <span className="ae-dest-title-unset">Not set</span>}
          </span>
        </p>
        <button type="button" className="hbtn danger" aria-label={`Delete ${name}`} onClick={onRemove}>Delete</button>
      </div>
      <div className="ae-row ae-settings ae-mute-fields">
        <label className="ae-setting">
          <span className="ae-label">Start at</span>
          <input type="time" className="ae-input" value={w.start} onChange={e => set({ start: e.target.value })} />
        </label>
        <span className="ae-setting">
          <span className="ae-label" id={`${id}-for`}>Mute for</span>
          <span className="ae-duration" role="group" aria-labelledby={`${id}-for`}>
            <input type="number" min="0" className="ae-input" aria-label="Hours" value={w.hours} onChange={e => set({ hours: e.target.value === '' ? 0 : Number(e.target.value) })} />
            <span>h</span>
            <input type="number" min="0" max="59" className="ae-input" aria-label="Minutes" value={w.minutes} onChange={e => set({ minutes: e.target.value === '' ? 0 : Number(e.target.value) })} />
            <span>m</span>
          </span>
        </span>
        <span className="ae-setting">
          <span className="ae-label">Timezone</span>
          <ExSelect value={w.location} options={zoneOptions(w.location)} onChange={v => set({ location: v })} searchable ariaLabel="Timezone" />
        </span>
      </div>
      <fieldset className="ae-field ae-days" aria-describedby={`${id}-days-hint`}>
        <legend className="ae-label">Every</legend>
        <span className="ae-hint" id={`${id}-days-hint`}>No day ticked means every day.</span>
        <span className="ae-days-list">
          {WEEKDAYS.map((d, i) => (
            <label key={d} className="ae-check">
              <input type="checkbox" checked={w.weekdays.includes(d)} onChange={() => toggleDay(d)} />
              {WEEKDAY_SHORT[i]}
            </label>
          ))}
        </span>
      </fieldset>
      <div className="ae-field">
        <span className="ae-label" aria-hidden="true">Week</span>
        <span className="ae-hint">
          Hours are {w.location || 'the timezone above'}&apos;s.
          {state && (state.active ? ` Active now, ends ${clock(state.end)} your time.` : ` Next: ${clock(state.start)} your time.`)}
        </span>
        <WeekGrid segments={segs} />
      </div>
      {problem && <span className="ae-field-problem">{problem}</span>}
    </div>
  )
}
