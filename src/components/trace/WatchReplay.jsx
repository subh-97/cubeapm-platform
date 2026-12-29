import { useMemo } from 'react'
import { Play } from 'lucide-react'
import AppLink from '@/components/shared/AppLink'
import { browserSessionAt } from '@/data/browser'
import { replayMomentOf } from '@/data/replays'
import { REPLAY_TAB, browserUrl } from '@/utils/browserUrl'
import './watch-replay.css'

/**
 * From a browser trace to the recording of the session it was kept from, at the
 * second the trace is about. Nothing for a session that was not recorded, or
 * whose recording has been deleted.
 *
 *   onOpenLink(link)  App's
 */
export default function WatchReplay({ traceId, onOpenLink }) {
  const link = useMemo(() => {
    const moment = replayMomentOf(traceId)
    return moment && { view: 'browser', service: browserSessionAt(moment.session).appId, tab: REPLAY_TAB, ...moment }
  }, [traceId])
  if (!link) return null
  return (
    <AppLink className="tw-checklogs tw-watch" href={browserUrl(link)} onOpen={() => onOpenLink(link)} title="Play the session this trace was recorded in, from this moment">
      <Play aria-hidden="true" />Watch replay
    </AppLink>
  )
}
