import { Plus, Trash2 } from 'lucide-react'
import ExSelect from '@/components/explore/ExSelect'
import DashDrawer from './DashDrawer'

// Who a custom permission can name. The demo has no directory behind it, so
// these stand in for production's Teams and Users lists (study §17).
export const PRINCIPALS = [
  { value: 'team:payments', label: 'Team · payments' },
  { value: 'team:platform', label: 'Team · platform' },
  { value: 'team:checkout', label: 'Team · checkout' },
  { value: 'user:me', label: 'User · you' },
]

const ROLES = [{ value: 'viewer', label: 'Viewer' }, { value: 'editor', label: 'Editor' }]

/** Whether a dashboard's access is custom (a list of teams and users). */
export const isCustomAccess = dash => (dash.permissions ?? []).length > 0 || dash.config?.permissionMode === 'custom'

/** The toolbar's one-word summary of a dashboard's access. */
export function accessSummary(dash) {
  if (!isCustomAccess(dash)) return 'Role based'
  const n = (dash.permissions ?? []).filter(p => p.principal).length
  return n ? `${n} custom` : 'Custom'
}

/**
 * Who can see and edit a dashboard (study §17), in a drawer opened from the
 * builder's toolbar. Production puts it in the canvas, under the palette,
 * where it is set once and then scrolled past on every edit. Role based is the
 * default; Custom lists teams and users, each a Viewer or an Editor. Edits
 * apply to the draft as they are made, and are saved with the dashboard.
 */
export default function AccessDrawer({ dashboard, onChange, onClose }) {
  const custom = isCustomAccess(dashboard)
  const rows = dashboard.permissions ?? []
  const setRows = permissions => onChange({ permissions })
  const setMode = c => onChange(c
    ? { config: { ...dashboard.config, permissionMode: 'custom' }, permissions: rows.length ? rows : [{ principal: '', role: 'viewer' }] }
    : { config: { ...dashboard.config, permissionMode: 'role' }, permissions: [] })

  return (
    <DashDrawer title="Access" description="Who can see this dashboard, and who can change it." onClose={onClose}>
      <span className="seg-toggle dbd-seg" role="radiogroup" aria-label="Access">
        {[[false, 'Role based'], [true, 'Custom']].map(([c, label], k) => (
          <button key={label} type="button" role="radio" aria-checked={custom === c} className={`seg${custom === c ? ' active' : ''}`} data-autofocus={k === 0 ? '' : undefined} onClick={() => setMode(c)}>
            {label}
          </button>
        ))}
      </span>
      {!custom ? (
        <p className="dbd-hint">Anyone with the Viewer role can view it; anyone with the Editor role can edit it.</p>
      ) : (
        <ul className="dbd-perm-rows">
          {rows.map((p, i) => (
            <li key={i}>
              <ExSelect value={p.principal} options={PRINCIPALS} placeholder="Choose a team or user" onChange={v => setRows(rows.map((x, j) => (j === i ? { ...x, principal: v } : x)))} ariaLabel={`Permission ${i + 1}: team or user`} width={220} />
              <ExSelect value={p.role} options={ROLES} onChange={v => setRows(rows.map((x, j) => (j === i ? { ...x, role: v } : x)))} ariaLabel={`Permission ${i + 1}: role`} width={110} />
              <button type="button" className="dbp-icon-btn danger" aria-label={`Remove permission ${i + 1}`} title="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 aria-hidden="true" /></button>
            </li>
          ))}
          <li><button type="button" className="hbtn small" onClick={() => setRows([...rows, { principal: '', role: 'viewer' }])}><Plus aria-hidden="true" />Add a team or user</button></li>
        </ul>
      )}
    </DashDrawer>
  )
}
