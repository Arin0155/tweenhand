import { listening } from './sound/player.ts'
import * as state from './state.ts'
import { grab, onDrawn, post } from './worker.ts'

/** What tests may use inside the window. Only there when the app was started with --testing. */
const testing = {
  get: state.get, set: state.set, select: state.select, project: () => state.project(), draft: state.draft, commit: state.commit, change: state.change, play: state.play, stop: state.stop, grab, onDrawn, worker: post,
  sound: () => listening,
  /** Goes to a time and waits until that frame is on screen. */
  show: (t: number) => new Promise<void>((done) => {
    const end = onDrawn((d) => {
      if (Math.abs(d.t - t) > 0.02) return
      end()
      requestAnimationFrame(() => requestAnimationFrame(() => done()))
    })
    state.setTime(t)
  }),
}
declare global {
  var testing: Testing
}
type Testing = typeof testing
if (window.bridge.testing) window.testing = testing
