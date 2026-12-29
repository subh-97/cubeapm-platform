import { viewportOf } from './shopLayout'

/** Where ScaledStage draws a recorded page in a room of this size: `{ scale, x, y, w, h }`, in the room's pixels. */
export function stageFit(width, height, viewport = 'desktop') {
  const view = viewportOf(viewport)
  const scale = Math.max(0, Math.min(width / view.w, height / view.h))
  const w = view.w * scale
  const h = view.h * scale
  return { scale, x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h }
}
