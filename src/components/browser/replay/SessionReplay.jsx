import { useMemo } from 'react'
import { replayConfigFor, replayIsOn } from '@/data/replayConfig'
import JourneyView from './JourneyView'
import ReplayPlayer from './ReplayPlayer'
import SessionList from './SessionList'

/**
 * Browser's Session Replay tab: the recorded sessions, the journey through
 * them, or one of them playing, whichever the address says.
 *
 *   appId        the browser app, 'cubedemo-web' | 'cubedemo-admin'
 *   win          the resolved window; timeRange, the app's range as chosen, for
 *                the words a comparison is named with
 *   place        what the address says (utils/browserUrl): session ('' for
 *                none), replay ('sessions' | 'journey'), at (whole seconds, or
 *                null when it names no moment; 0 is one), trace (whether the
 *                session's trace is open beside it), q, filter (['errors',
 *                'mobile'], either or none), step ('' for none, and only under
 *                'journey'), sort ('started' | 'length' | 'errors'), dir
 *                ('desc' | 'asc')
 *   onPlace(patch, { replace })
 *                changes it: a patch over `place`. Pushes, so Back undoes it;
 *                with `replace` it refines the screen. Another session drops
 *                `at` and `trace` unless the patch names them. Close one with
 *                { session: '' }
 *   placeHref(patch)
 *                the address the same patch leads to, for an AppLink's href
 *   watched      the id of the session a list was left for, to return to its row,
 *                or null
 *   agentConfig  what has been saved in Agent Configuration for this app, or
 *                null while it is on the defaults
 *   onOpenTrace(traceId, patch)
 *                the trace page, whose trail leads back here; `patch` ({ at })
 *                is written to the address first, for a moment not in it yet
 *   onOpenSettingsTab('Agent Configuration')
 *   setToast(message)
 */
export default function SessionReplay(props) {
  const { appId, place } = props
  const on = useMemo(() => replayIsOn(replayConfigFor(appId)), [appId])
  if (place.session) return <ReplayPlayer {...props} />
  // An app that is not recorded has no journey either; the list says why.
  if (place.replay === 'journey' && on) return <JourneyView {...props} />
  return <SessionList {...props} />
}
