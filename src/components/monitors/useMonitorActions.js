import { createElement, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { UndoMessage, undoNote } from '@/components/alerts/shared'
import { monitorCloneUrl } from '@/utils/monitorsUrl'
import { monitorEditUrl } from '@/utils/route'

/**
 * What can be done to a monitor, the same from its row and from its page
 * (docs/monitors/DESIGN.md D13): `{ pause, resume, edit, clone, remove }`, each
 * taking a row of `useMonitors`. The ones that change something say so in the
 * toast, with Undo. `edit` and `clone` tell the form which page opened it, so
 * its Cancel goes back there.
 */
export function useMonitorActions({ actions, setToast, from }) {
  const navigate = useNavigate()

  // `undo` is the store's, null when nothing was there to change.
  const report = useCallback((undo, done, failed) => {
    setToast?.(undo
      ? createElement(UndoMessage, { text: done, onUndo: () => setToast?.(undoNote(undo())) })
      : failed)
    return !!undo
  }, [setToast])

  return useMemo(() => ({
    pause(row) {
      const own = row.rules.filter(w => w.alone && w.rule.state !== 'paused').length
      const silent = own ? ` Its alert rule${own === 1 ? '' : 's'} cannot fire until then.` : ''
      return report(actions.setMonitorStatus(row.id, 'PAUSED'),
        `Paused ${row.name}. Nothing is checked until you resume it.${silent}`, `${row.name} was not paused.`)
    },
    resume: row => report(actions.setMonitorStatus(row.id, 'ACTIVE'), `Resumed ${row.name}.`, `${row.name} was not resumed.`),
    remove: row => report(actions.removeMonitor(row.id), `Deleted ${row.name}.`, `${row.name} was not deleted.`),
    edit: row => navigate(monitorEditUrl(row.id), { state: { from } }),
    clone: row => navigate(monitorCloneUrl(row.id), { state: { from } }),
  }), [actions, report, navigate, from])
}
