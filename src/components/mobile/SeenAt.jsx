import { formatLocal } from '@/utils/timeRange'

/** When something was seen, to the minute, with the second in its title. */
export default function SeenAt({ ms }) {
  if (ms == null) return '—'
  return <span className="mob-seen" title={formatLocal(ms, 'MMM DD, YYYY, HH:mm:ss')}>{formatLocal(ms, 'MMM DD, HH:mm')}</span>
}
