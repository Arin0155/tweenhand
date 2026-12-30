import { type Project, projectDuration } from './schema.ts'

/** One sound as it is heard: `at` in project seconds, `from` in the file, for `seconds`. The fades lie inside it and never overlap. */
export type Heard = { id: string; asset: string; at: number; from: number; seconds: number; volume: number; fadeIn: number; fadeOut: number }
/** What is heard, for the window and the export alike. `lengthOf` gives null for a file that cannot be played. */
export function heard(p: Project, lengthOf: (asset: string) => number | null): Heard[] {
  const end = projectDuration(p)
  return [...(p.audio.music ? [p.audio.music] : []), ...p.audio.sounds].flatMap((s) => {
    const seconds = Math.min(s.duration ?? Infinity, (lengthOf(s.asset) ?? 0) - s.from, end - s.at), fadeIn = Math.min(s.fadeIn, seconds)
    return seconds > 1e-6 ? [{ id: s.id, asset: s.asset, at: s.at, from: s.from, seconds, volume: s.volume, fadeIn, fadeOut: Math.min(s.fadeOut, seconds - fadeIn) }] : []
  })
}
/** How loud it is, `t` seconds after it began. */
export const levelAt = (h: Heard, t: number) => h.volume * Math.max(0, Math.min(1, h.fadeIn ? t / h.fadeIn : 1, h.fadeOut ? (h.seconds - t) / h.fadeOut : 1))
