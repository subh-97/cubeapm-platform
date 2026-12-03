import { useMemo } from 'react'
import { statusColor, statusForAlertState } from '@/utils/status'
import { ruleStateWord } from './alertFilters'

// The seven states, worst first, each with the alert state its dot's colour
// comes from (status.js, CLAUDE.md rule 1) and the search word it sets.
const STATES = [
  { word: 'critical', label: 'Critical firing', tone: statusForAlertState('firing', 'critical') },
  { word: 'warning', label: 'Warning firing', tone: statusForAlertState('firing', 'warning') },
  { word: 'pending', label: 'Pending', tone: statusForAlertState('pending') },
  { word: 'error', label: 'Rule error', tone: statusForAlertState('error') },
  { word: 'nodata', label: 'No data', tone: statusForAlertState('nodata') },
  { word: 'normal', label: 'Normal', tone: statusForAlertState('ok') },
  { word: 'off', label: 'Off', tone: statusForAlertState('paused') },
]

/** The search word a search for one state names, or null. */
const activeWord = search => /^state:(\w+)$/.exec(String(search ?? '').trim())?.[1] ?? null

/**
 * How many rules are in each state, above the list (the user's call,
 * 2026-12-03): a tile per state — its dot, its name, its count — edge to edge
 * in one container. A tile is the search for its state:
 * pressing it puts `state:<word>` in the search bar below (`onSearch`), and
 * pressing it again clears it. Counts are over every rule, as the rail's are;
 * `ruleStateWord` is shared with the search, so a count is what its search
 * keeps.
 */
export default function StateCounts({ rules, search, onSearch }) {
  const counts = useMemo(() => {
    const out = Object.fromEntries(STATES.map(s => [s.word, 0]))
    for (const r of rules ?? []) {
      const w = ruleStateWord(r)
      if (w in out) out[w]++
    }
    return out
  }, [rules])
  const active = activeWord(search)

  return (
    <div className="rtab-counts" role="group" aria-label="Rules by state">
      <div className="rtab-counts-tiles">
        {STATES.map(s => {
          const on = active === s.word
          const n = counts[s.word]
          return (
            <button
              key={s.word}
              type="button"
              className={`rtab-count${on ? ' is-on' : ''}${n ? '' : ' is-zero'}`}
              aria-pressed={on}
              title={on ? 'Clear this search' : `Search state:${s.word}`}
              onClick={() => onSearch(on ? '' : `state:${s.word}`)}
            >
              <span className="rtab-count-label">
                <span className="rtab-count-dot" style={{ background: statusColor(s.tone) }} aria-hidden="true" />
                {s.label}
              </span>
              <span className="rtab-count-num">{n}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
