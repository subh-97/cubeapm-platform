import { List, Route } from 'lucide-react'
import ViewToggle from '@/components/shared/ViewToggle'

const VIEWS = [
  { id: 'sessions', label: 'Sessions', title: 'The list of recorded sessions', icon: <List aria-hidden="true" /> },
  { id: 'journey', label: 'Journey', title: 'Where people left, step by step', icon: <Route aria-hidden="true" /> },
]

/** The recordings one by one, or the journey through them: the switch both views carry in their head. */
export default function ReplayViewToggle({ view, onPlace }) {
  return <ViewToggle view={view} setView={replay => onPlace({ replay, step: '' })} options={VIEWS} ariaLabel="Show recordings as" />
}
