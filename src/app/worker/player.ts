import { projectDuration, type Project } from '../../document/schema.ts'

/** Which frame is due while playing. It follows the clock, so frames that would come too late are skipped. */
export function player(p: Project, from: number, loop: [number, number] | null, now: number) {
  const [start, end] = loop ?? [0, projectDuration(p)], frame = (t: number) => Math.floor(t * p.fps + 1e-6) / p.fps
  const first = loop && (from < start || from >= end - 1e-6) ? start : from
  const exact = (at: number) => first + Math.max(0, at - now) / 1000
  return {
    /** The time between the frames, for the sound. */
    clock: (at: number) => ((t) => (loop && t >= end ? start + ((t - start) % (end - start)) : t))(exact(at)),
    /** Null once the end is reached. */
    due(at: number): number | null {
      const t = exact(at)
      if (t < end - 1e-6) return frame(t)
      return loop ? frame(start + ((t - start) % (end - start))) : null
    },
  }
}
