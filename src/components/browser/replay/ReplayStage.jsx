import { useSyncExternalStore } from 'react'
import { BrowserFrame, ScaledStage, ShopScreen } from '@/components/shared/shop'
import { frameAt } from '@/data/replays'
import { ringAt } from './playback'
import { usePlayback } from './usePlayback'

const CALM = '(prefers-reduced-motion: reduce)'
const onCalm = (fn) => {
  const query = window.matchMedia(CALM)
  query.addEventListener('change', fn)
  return () => query.removeEventListener('change', fn)
}
const useCalm = () => useSyncExternalStore(onCalm, () => window.matchMedia(CALM).matches, () => true)

/**
 * The page as the visitor saw it, in the browser they saw it in. Its address is
 * a button that copies it. Only this follows the clock at every frame.
 */
export default function ReplayStage({ replay, playback, onCopyUrl }) {
  const url = usePlayback(playback, p => frameAt(replay, p.ms).url)
  const { w, h } = replay.size
  return (
    <BrowserFrame className="rpl-frame" url={url} onCopy={onCopyUrl} note={`${w} × ${h}`}>
      <ScaledStage viewport={replay.viewport}>
        <Moment replay={replay} playback={playback} />
      </ScaledStage>
    </BrowserFrame>
  )
}

function Moment({ replay, playback }) {
  const ms = usePlayback(playback, p => p.ms)
  const playing = usePlayback(playback, p => p.playing)
  const still = useCalm() || !playing
  const { screen, state, cursor, click } = frameAt(replay, ms)
  const ring = ringAt(click, still)
  return (
    <>
      <ShopScreen screen={screen} state={state} viewport={replay.viewport} />
      <div className="rpl-pointer" style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }} aria-hidden="true">
        {ring && <span className="rpl-ring" style={{ transform: `scale(${ring.scale})`, opacity: ring.opacity }} />}
        {/* A finger is only there while it touches. */}
        {!replay.touch && (
          <svg className="rpl-cursor" viewBox="0 0 24 24"><path d="M5 2.5v17l4.6-4.1 2.9 6.3 3-1.4-2.9-6.2 6-.4z" /></svg>
        )}
      </div>
    </>
  )
}
