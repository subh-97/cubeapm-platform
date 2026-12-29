import { FileQuestion } from 'lucide-react'
import EmptyState from '@/components/shared/EmptyState'

/** An address that names no monitor, on its page and on the form: never an empty form, as production's is. */
export default function MonitorNotFound({ id, onBack }) {
  return (
    <div role="alert">
      <EmptyState
        icon={FileQuestion}
        title="Monitor not found"
        description={`There is no monitor ${id}. It may have been deleted.`}
        action={<button type="button" className="hbtn" onClick={onBack}>Back to Monitors</button>}
      />
    </div>
  )
}
