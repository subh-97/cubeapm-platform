import { groupLabels, groupName } from '@/utils/frames'
import { GROUP_BYS } from '@/utils/profilesUrl'
import PickSelect from './PickSelect'

/**
 * The level the functions are read at: one by one, or by the class, type or file
 * they are in, or by package. One setting for the graph, the table and the
 * Sandwich, each of which shows it.
 *
 * The function in the middle of the Sandwich goes along where its name says
 * what it is part of, and is let go where it does not (a class is many methods).
 */
export default function GroupBy({ look }) {
  const { runtime, state, onChange } = look
  const options = groupLabels(runtime).map((label, i) => ({ id: GROUP_BYS[i], label }))
  return (
    <PickSelect
      label="Group by"
      options={options}
      value={state.group_by}
      onPick={group_by => onChange(s => ({
        group_by,
        focus: s.focus && s.group_by === GROUP_BYS[0] ? groupName(s.focus, group_by, runtime) : '',
      }))}
    />
  )
}
