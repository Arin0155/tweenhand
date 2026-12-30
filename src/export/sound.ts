import { probeSound } from '../document/ffmpeg.ts'
import { assetPath } from '../document/paths.ts'
import type { Project } from '../document/schema.ts'
import { type Heard, heard } from '../document/sound.ts'

const RATE = 48_000
/** ffmpeg cannot read a time such as 8e-17. */
const sec = (n: number) => n.toFixed(6)
/** The sound of a video for ffmpeg: its files, and a filter that makes [sound] of the inputs from number 1 on. Null when there is nothing to hear. */
export type Mix = { inputs: string[]; filter: string } | null
export function mix(list: (Heard & { channels: number })[], dir: string, seconds: number): Mix {
  if (!list.length) return null
  const one = (h: (typeof list)[number], i: number) => [
    `[${i + 1}:a:0]atrim=start=${sec(h.from)}:duration=${sec(h.seconds)}`, 'asetpts=PTS-STARTPTS', `aresample=${RATE}`,
    // ffmpeg would play one channel more quietly on two than a browser does.
    h.channels === 1 ? 'pan=stereo|c0=c0|c1=c0' : 'aformat=channel_layouts=stereo', 'aformat=sample_fmts=fltp', `volume=${h.volume}`,
    ...(h.fadeIn ? [`afade=t=in:d=${sec(h.fadeIn)}`] : []), ...(h.fadeOut ? [`afade=t=out:st=${sec(h.seconds - h.fadeOut)}:d=${sec(h.fadeOut)}`] : []),
    `adelay=${Math.round(h.at * RATE)}S:all=1[a${i}]`,
  ].join(',')
  const all = list.map((_, i) => `[a${i}]`).join('')
  return { inputs: list.map((h) => assetPath(dir, h.asset)), filter: `${list.map(one).join(';')};${all}amix=inputs=${list.length}:normalize=0:dropout_transition=0,apad=whole_dur=${sec(seconds)},atrim=end=${sec(seconds)},alimiter=limit=${10 ** (-1 / 20)}:level=0:latency=1[sound]` }
}
/** What is known of each sound file of a project. Null for one that is missing or cannot be played. */
export async function soundFiles(dir: string, p: Project) {
  const files = new Map<string, { seconds: number; channels: number } | null>()
  for (const { asset } of [...(p.audio.music ? [p.audio.music] : []), ...p.audio.sounds]) if (!files.has(asset)) files.set(asset, await Promise.resolve().then(() => probeSound(assetPath(dir, asset))).catch(() => null))
  return files
}
/** The sound of a project. Files that are missing or cannot be played are left out; the check says so. */
export async function soundOf(dir: string, p: Project, seconds: number): Promise<Mix> {
  const files = await soundFiles(dir, p)
  return mix(heard(p, (a) => files.get(a)?.seconds ?? null).map((h) => ({ ...h, channels: files.get(h.asset)!.channels })), dir, seconds)
}
