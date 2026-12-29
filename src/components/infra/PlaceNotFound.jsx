import { FileQuestion } from 'lucide-react'
import EmptyState from '@/components/shared/EmptyState'
import { placeLink } from '@/components/infra/infraPlace'

/**
 * A Kafka, Nginx or message queue address that names something nothing
 * reported: what was asked for, and the way back to the list it should have been
 * in. Production draws empty axes for these and says nothing. `back` is { label,
 * place }.
 */
export default function PlaceNotFound({ title, description, back, onPlace }) {
  return (
    <div className="panel">
      <EmptyState
        icon={FileQuestion}
        title={title}
        description={description}
        action={<a className="hbtn" {...placeLink(back.place, onPlace)}>{back.label}</a>}
      />
    </div>
  )
}
