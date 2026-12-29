import { useLayoutEffect, useRef, useState } from 'react'
import { stageFit } from './stageFit'
import { viewportOf } from './shopLayout'
import './stage.css'

/**
 * A recorded page, fitted whole into the room there is, with what is left over
 * as margin. Its children are placed in the recorded browser's own pixels, so
 * a cursor drawn beside the page at a target's box lands on that target.
 *
 *   viewport       'desktop' | 'mobile'
 *   width, height  the room, in px. Left out, the stage fills its parent and
 *                  follows its size
 */
export default function ScaledStage({ viewport = 'desktop', width, height, className = '', children }) {
  const given = width != null && height != null
  const ref = useRef(null)
  const [own, setOwn] = useState(null)
  useLayoutEffect(() => {
    if (given) return undefined
    const el = ref.current
    const measure = () => setOwn(o => (o?.width === el.clientWidth && o?.height === el.clientHeight ? o : { width: el.clientWidth, height: el.clientHeight }))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [given])

  const room = given ? { width, height } : own
  const { w, h } = viewportOf(viewport)
  const fit = room && stageFit(room.width, room.height, viewport)
  return (
    <div ref={ref} className={`shop-stage${given ? '' : ' is-filling'} ${className}`} style={given ? { width, height } : undefined}>
      {fit && fit.scale > 0 && (
        <div className="shop-stage-view" style={{ width: w, height: h, left: fit.x, top: fit.y, transform: `scale(${fit.scale})` }}>
          {children}
        </div>
      )}
    </div>
  )
}
