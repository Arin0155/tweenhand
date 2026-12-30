import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])
/** A folder for the pictures of recordings, so that tests never touch the user's own. */
export const ownCache = () => (process.env.TWEENHAND_RECORDINGS = mkdtempSync(join(tmpdir(), 'charm-cache-')))
/** A film whose frame number is its grey: frame n is 16 + 2n of the video range. */
export function film(file: string, o: { seconds?: number; size?: string; filter?: string; from?: number } = {}) {
  ffmpeg('-f', 'lavfi', '-i', `color=black:s=${o.size ?? '320x180'}:r=30:d=${o.seconds ?? 3},geq=lum='${o.from ?? 16}+N*2':cb=128:cr=128${o.filter ?? ''}`, '-fps_mode', 'passthrough', '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv420p', file)
  return file
}
/** The same film lying on its side, with a note to turn it. */
export const turned = (from: string, to: string) => (ffmpeg('-display_rotation', '90', '-i', from, '-c', 'copy', to), to)
/** The number of the frame that this grey stands for. */
export const numberOf = (grey: number, from = 16) => Math.round((16 + (grey * 219) / 255 - from) / 2) || 0
