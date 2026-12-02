import { useMemo, useState } from 'react'
import { ChevronRight, Columns3, GitBranch } from 'lucide-react'
import { statusColor, statusForLogLevel } from '@/utils/status'
import { useRevealRows } from '@/hooks/useRevealRows'
import ExSelect from '@/components/explore/ExSelect'

const pad = (n, w = 2) => String(n).padStart(w, '0')
function timeParts(ms) {
  const d = new Date(ms)
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    clock: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
    ms: pad(d.getMilliseconds(), 3),
  }
}

const levelOf = row => String(row['log.level'] ?? row.severity ?? row.level ?? '').toLowerCase()
const fieldsOf = rows => {
  const keys = new Set()
  for (const r of rows) for (const k of Object.keys(r)) if (!k.startsWith('_') && k !== 'trace_id') keys.add(k)
  return [...keys].sort()
}

/**
 * A Logs Table panel (study §10): the records the query matches, newest first,
 * each with a bar in its level's colour (status.js), its time, its message and
 * the fields chosen as columns. The panel's toggles are production's:
 *
 *   showText     the message column          showStream   the stream's labels
 *   showAllFields every field as a column    fields       else these ones
 *   showFieldsSelector  a column chooser the viewer can use without editing
 *   showMenu     each row's expand control and its trace link
 *   showSearch   a search over the records on screen
 *   loadOnScroll twenty rows at a time as the end scrolls near, else fifty
 */
export default function LogsPanel({ panel, data, onOpenLink }) {
  const lc = panel.config?.logs ?? {}
  const result = data.results[0]
  const all = useMemo(() => result?.rows ?? [], [result])
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(() => new Set())
  const [picked, setPicked] = useState(null)

  const available = useMemo(() => fieldsOf(all), [all])
  const columns = picked ?? (lc.showAllFields ? available : (lc.fields ?? []).filter(f => available.includes(f) || !all.length))
  const matched = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return all
    return all.filter(r => String(r._msg ?? '').toLowerCase().includes(q) || columns.some(c => String(r[c] ?? '').toLowerCase().includes(q)))
  }, [all, search, columns])
  const revealed = useRevealRows(matched, -1, `${search}|${result?.text ?? ''}`)
  const rows = lc.loadOnScroll === false ? matched.slice(0, 50) : revealed.rows

  if (!all.length) return <div className="dbp-empty">No records match in this window</div>

  const toggle = i => setOpen(s => {
    const n = new Set(s)
    if (n.has(i)) n.delete(i); else n.add(i)
    return n
  })

  return (
    <div className="dbp-logs">
      {(panel.config?.showSearch || lc.showFieldsSelector) && (
        <div className="dbp-logs-bar">
          {panel.config?.showSearch && (
            <input type="search" className="dbp-input" placeholder="Search these records" aria-label={`Search ${panel.title || 'logs'}`} value={search} onChange={e => setSearch(e.target.value)} />
          )}
          {lc.showFieldsSelector && (
            <span className="dbp-logs-fields">
              <Columns3 aria-hidden="true" />
              <ExSelect
                multiple
                searchable
                value={columns}
                options={available}
                onChange={v => setPicked(v)}
                ariaLabel="Columns"
                renderValue={() => `Columns · ${columns.length}`}
                width={160}
              />
            </span>
          )}
        </div>
      )}
      <div className="dbp-logs-scroll">
        <table className="dbp-logs-table">
          <thead>
            <tr>
              <th className="bar" aria-hidden="true" />
              <th className="time">Time</th>
              {lc.showStream && <th>Stream</th>}
              {lc.showText !== false && <th className="text">Message</th>}
              {columns.map(c => <th key={c}>{c}</th>)}
              {lc.showMenu !== false && <th className="menu"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const t = timeParts(r._time)
              const level = levelOf(r)
              const expanded = open.has(i)
              return (
                <tr key={`${r._time}-${i}`} className={expanded ? 'open' : undefined}>
                  <td className="bar"><span style={{ background: statusColor(statusForLogLevel(level)) }} title={level || 'no level'} /></td>
                  <td className="time"><span className="d">{t.date}</span> {t.clock}<span className="ms">.{t.ms}</span></td>
                  {lc.showStream && (
                    <td className="stream">
                      {Object.entries(r._stream ?? {}).map(([k, v]) => <span key={k}><b>{k}</b> {v}</span>)}
                    </td>
                  )}
                  {lc.showText !== false && <td className="text"><div className={`msg${expanded ? ' full' : ''}`}>{String(r._msg ?? '')}</div></td>}
                  {columns.map(c => <td key={c} className="field">{r[c] == null ? '' : String(r[c])}</td>)}
                  {lc.showMenu !== false && (
                    <td className="menu">
                      <button type="button" className="dbp-icon-btn" aria-expanded={expanded} aria-label={expanded ? 'Collapse record' : 'Expand record'} title={expanded ? 'Collapse' : 'Expand'} onClick={() => toggle(i)}>
                        <ChevronRight aria-hidden="true" className={expanded ? 'rot' : ''} />
                      </button>
                      {r.trace_id && onOpenLink && (
                        <button type="button" className="dbp-icon-btn" aria-label="Open this record's trace" title="Open trace" onClick={() => onOpenLink({ view: 'traces', traceId: r.trace_id })}>
                          <GitBranch aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
        {lc.loadOnScroll === false ? null : revealed.sentinel}
      </div>
      <div className="dbp-logs-foot">
        {search.trim() ? `${matched.length} of ${all.length} records shown` : `${all.length} most recent of ${(result?.total ?? all.length).toLocaleString()} matching records`}
      </div>
    </div>
  )
}
