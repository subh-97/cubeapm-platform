import { useContext } from 'react'
import CardChart from '@/components/charts/CardChart'
import { InfraTime } from '@/components/infra/infraTime'

/** A CardChart on the Infrastructure page's window, with its drag and crosshair. */
export default function InfraCard(props) {
  const { win, setTimeRange, syncId } = useContext(InfraTime)
  return <CardChart win={win} onFocus={setTimeRange} syncId={syncId} {...props} />
}
