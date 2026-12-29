import { GitCompare } from 'lucide-react'
import MenuButton from '@/components/alerts/shared/MenuButton'
import { captureNear, profiledHosts, whyNoCapture } from '@/data/profiles'
import { formatMoment, missingText } from '@/utils/profileFormat'

const HOUR = 3600

// The same clock time some days back. By the calendar and not by 24 hours, so
// it is still the same time on either side of a change of the clocks.
function daysBefore(ms, days) {
  const d = new Date(ms)
  d.setDate(d.getDate() - days)
  return Math.floor(d.getTime() / 1000)
}

/**
 * Compare with: the captures worth holding this one against, each with the time
 * that was found (docs/profiles/DESIGN.md 3.6). One that does not exist is
 * listed too and says why. The open profile is always the compared side and
 * what is picked here the baseline.
 *
 *   onPick(baseline)  the profile picked, or null for Pick another profile
 */
export default function CompareMenu({ profile, now, onPick }) {
  const { service, host, startSec, startMs } = profile
  const slot = (id, label, sec, on) => {
    const found = captureNear(profile, sec, { host: on ?? host })
    const why = found ? null : whyNoCapture(profile, sec, { host: on ?? host })
    return {
      id,
      found,
      disabled: !found,
      title: why ? missingText({ service, ...why }, now, on ? `on ${on}` : 'on this host') : undefined,
      label: (
        <>
          <span className="prof-menu-what">{label}</span>
          <span className="prof-menu-when">{found ? formatMoment(found.startMs, now) : 'No profile then'}</span>
        </>
      ),
    }
  }
  const others = profiledHosts(service).filter(h => h !== host)
  const items = [
    slot('hour', '1 hour ago', startSec - HOUR),
    slot('day', 'Yesterday, same time', daysBefore(startMs, 1)),
    slot('week', 'Last week, same time', daysBefore(startMs, 7)),
    ...(others.length ? [{ sep: true }, ...others.map(h => slot(h, `Same time on ${h}`, startSec, h))] : []),
    { sep: true },
    { id: 'other', label: 'Pick another profile', found: null },
  ]
  return (
    <MenuButton
      label="Compare with"
      icon={GitCompare}
      className="prof-compare"
      items={items}
      onSelect={id => onPick(items.find(i => i.id === id).found)}
    />
  )
}
