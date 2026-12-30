import { commit, dropDraft } from './state.ts'

const REACH = 3
type Drag = {
  /** Called with the distance from where the drag began, in screen pixels. */
  move(dx: number, dy: number, e: PointerEvent): void
  /** By default the draft is saved. */
  end?(e: PointerEvent): void
  /** The pointer went up without having moved. */
  click?(e: PointerEvent): void
  cancel?(): void
  cursor?: string
  /** Hides the pointer, so that the edge of the screen does not stop it. */
  endless?: boolean
}
/** Follows the pointer from a press until it is let go. Escape takes everything back. */
export function drag(e: React.PointerEvent, o: Drag) {
  if (e.button !== 0) return
  const root = document.documentElement, { clientX: x0, clientY: y0, pointerId } = e, gone = new AbortController(), on = { signal: gone.signal, capture: true }
  let going = false, locked = false, dx = 0, dy = 0
  const stop = () => {
    gone.abort()
    root.style.cursor = ''
    if (document.pointerLockElement) document.exitPointerLock()
  }
  const undo = () => (stop(), dropDraft(), o.cancel?.())
  addEventListener('pointermove', (m) => {
    if (m.pointerId !== pointerId) return
    ;[dx, dy] = locked ? [dx + m.movementX, dy + m.movementY] : [m.clientX - x0, m.clientY - y0]
    if (!going) {
      if (Math.hypot(dx, dy) < REACH) return
      going = true
      root.style.cursor = o.cursor ?? ''
      // Not before it moves: a click has to reach the element itself.
      root.setPointerCapture(pointerId)
      if (o.endless) void root.requestPointerLock()?.then(() => (gone.signal.aborted ? document.exitPointerLock() : (locked = true)), () => {})
    }
    o.move(dx, dy, m)
  }, on)
  addEventListener('pointerup', (m) => {
    if (m.pointerId !== pointerId) return
    stop()
    if (!going) o.click?.(m)
    else if (o.end) o.end(m)
    else void commit()
  }, on)
  addEventListener('pointercancel', undo, on)
  // Escape ends the lock before anyone hears of the key.
  document.addEventListener('pointerlockchange', () => locked && !document.pointerLockElement && undo(), on)
  addEventListener('keydown', (k) => {
    if (k.key !== 'Escape') return
    k.preventDefault()
    k.stopPropagation()
    undo()
  }, on)
}
