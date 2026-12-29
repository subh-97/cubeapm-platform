import { useId, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertDialog } from '@/components/alerts/shared'
import { displayName } from '@/utils/alerts/describe'
import { alertRuleUrl } from '@/utils/route'
import AppLink from '@/components/shared/AppLink'
import './monitors.css'

/**
 * Deleting a monitor says what it leaves behind (docs/monitors/DESIGN.md 3.5):
 * the rules made for it alone, which stay with nothing to read, apart from the
 * ones that read other monitors too, which go on without it. Production deletes
 * the monitor and says nothing of either. Focus starts on Cancel, as it does
 * when a rule is deleted.
 */
export default function DeleteMonitorDialog({ row, onConfirm, onCancel }) {
  const cancelRef = useRef(null)
  const bodyId = useId()
  const own = row.rules.filter(w => w.alone)
  const shared = row.rules.filter(w => !w.alone)
  return (
    <AlertDialog
      title="Delete monitor"
      onCancel={onCancel}
      initialFocus={cancelRef}
      describedBy={bodyId}
      footer={(
        <>
          <button ref={cancelRef} type="button" className="hbtn" onClick={onCancel}>Cancel</button>
          <button type="button" className="hbtn alr-btn-danger" onClick={onConfirm}>Delete monitor</button>
        </>
      )}
    >
      <div id={bodyId} className="mon-delete">
        <p className="alr-dialog-text"><strong>{row.name}</strong> stops being checked and leaves the list.</p>
        <RuleList
          rules={own}
          words={own.length === 1 ? '1 alert rule watches it and will stay, with no data to read:' : `${own.length} alert rules watch it and will stay, with no data to read:`}
        />
        <RuleList
          rules={shared}
          words={shared.length === 1 ? '1 alert rule also watches other monitors and will go on without this one:' : `${shared.length} alert rules also watch other monitors and will go on without this one:`}
        />
      </div>
    </AlertDialog>
  )
}

function RuleList({ rules, words }) {
  const navigate = useNavigate()
  if (!rules.length) return null
  return (
    <>
      <p className="alr-dialog-text">{words}</p>
      <ul className="mon-delete-rules">
        {rules.map(({ rule }) => (
          <li key={rule.id}>
            <AppLink className="alr-link" href={alertRuleUrl(rule.id)} onOpen={() => navigate(alertRuleUrl(rule.id))}>
              {displayName(rule)}
            </AppLink>
          </li>
        ))}
      </ul>
    </>
  )
}
