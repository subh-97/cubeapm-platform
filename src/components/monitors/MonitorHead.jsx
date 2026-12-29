import { Copy, ExternalLink, Link, MoreHorizontal, Pause, Pencil, Play, Trash2 } from 'lucide-react'
import { MenuButton } from '@/components/alerts/shared'
import { isScript } from '@/data/monitors'
import { requestText, unwatchedNote } from '@/utils/monitors/model'
import { everyText, stepsText } from '@/utils/monitors/script'
import MonitorAlerts from './MonitorAlerts'
import MonitorStateChip from './MonitorStateChip'

const MORE = [
  { id: 'clone', label: 'Clone', icon: <Copy aria-hidden="true" /> },
  { id: 'copyLink', label: 'Copy link', icon: <Link aria-hidden="true" /> },
  { sep: true },
  { id: 'delete', label: 'Delete…', icon: <Trash2 aria-hidden="true" />, danger: true },
]

/**
 * A monitor's head, as an alert rule's (RuleHead): its state, its name, what it
 * asks, and what can be done to it, every button with its word where production
 * has icons alone. When a failure would reach nobody it says so, because that
 * is what the reader has to act on and nothing else on the page shows it.
 */
export default function MonitorHead({ row, onAction, onOpenLink }) {
  const note = unwatchedNote(row.rules)
  const script = isScript(row)
  const it = script ? 'script' : 'address'
  return (
    <div className="alr-head">
      <div className="alr-head-row">
        <div className="alr-head-title">
          <MonitorStateChip state={row.state} />
          <h1 className="alr-head-name" title={row.name}>{row.name}</h1>
        </div>
        <div className="alr-head-actions">
          <MonitorAlerts row={row} onOpenLink={onOpenLink} />
          {row.status === 'PAUSED' ? (
            <button type="button" className="hbtn small" title={script ? 'Run this script again' : 'Check this address again'} onClick={() => onAction('resume')}>
              <Play aria-hidden="true" />Resume
            </button>
          ) : (
            <button type="button" className="hbtn small" title={`Stop ${script ? 'running' : 'checking'} this ${it} until it is resumed`} onClick={() => onAction('pause')}>
              <Pause aria-hidden="true" />Pause
            </button>
          )}
          <button type="button" className="hbtn small" title="Change what this monitor checks" onClick={() => onAction('edit')}>
            <Pencil aria-hidden="true" />Edit
          </button>
          <MenuButton
            label="Actions" icon={MoreHorizontal} items={MORE} onSelect={onAction}
            title={`Actions for ${row.name}`} ariaLabel={`Actions for ${row.name}`}
          />
        </div>
      </div>
      <p className="alr-head-sentence mon-request" title={requestText(row)}>
        {script
          ? <><span>{stepsText(row)} in a browser, {everyText(row.every)}</span><span className="mon-muted" aria-hidden="true">·</span></>
          : <span className="mono">{row.method}</span>}
        <a className="mon-address mono" href={row.url} target="_blank" rel="noreferrer" title="Open this address in a new tab">
          <span>{row.url}</span><ExternalLink aria-hidden="true" />
        </a>
        <span className="mon-muted" aria-hidden="true">·</span>
        <span title={row.group_name}>{row.group_name}</span>
      </p>
      {note && <p className="alr-head-note">{note}</p>}
    </div>
  )
}
