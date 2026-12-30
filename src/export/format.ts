import { type Project, projectDuration } from '../document/schema.ts'

export const FORMATS = ['mp4', 'mov', 'gif', 'png'] as const
export type Format = (typeof FORMATS)[number]
export const GIF_RATES = [10, 15, 25] as const
export type Gif = { width: number; fps: (typeof GIF_RATES)[number] }
/** What someone wants of an export, besides its name. */
export type Wish = { /** See-through where no layer is, for MOV and PNG. */ clear?: boolean; /** Without the sound. */ silent?: boolean; gif?: Gif; /** The time of a PNG. */ at?: number }
/** The most space that one pixel of one picture needs. Detailed, grainy footage comes near it. */
const BYTES = { mp4: 0.3, mov: 1.3, gif: 1, png: 4 }

export const formatOf = (file: string): Format | null => FORMATS.find((f) => file.toLowerCase().endsWith(`.${f}`)) ?? null
/** The pictures that an export draws: picture n at the time at + n / fps. */
export function shotsOf(p: Project, format: Format, o: Wish) {
  if (!p.scenes.length) throw new Error('the project has no scenes to export')
  if (o.clear && format !== 'mov' && format !== 'png') throw new Error(`a ${format.toUpperCase()} cannot be see-through; export a MOV or a PNG`)
  const all = projectDuration(p), gif: Gif = { width: Math.min(p.width, o.gif?.width ?? 960), fps: o.gif?.fps ?? 15 }
  const fps = format === 'gif' ? gif.fps : p.fps, frames = format === 'png' ? 1 : Math.max(1, Math.round(all * fps))
  // The very end is no longer a part of the video.
  return { format, gif, fps, frames, at: format === 'png' ? Math.max(0, Math.min(o.at ?? 0, all - 1 / p.fps)) : 0, clear: o.clear ?? false, seconds: all, sound: !o.silent && (format === 'mp4' || format === 'mov') }
}
export function spaceFor(format: Format, width: number, height: number, frames: number, gif: Gif): number {
  const k = format === 'gif' ? gif.width / width : 1
  return frames * width * height * k * k * BYTES[format]
}
