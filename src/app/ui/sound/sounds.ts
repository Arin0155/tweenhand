import type { Command } from '../../../document/commands.ts'
import { freshId } from '../../../document/arrange.ts'
import type { Marker, Project, Sound } from '../../../document/schema.ts'
import { attempt, change, get, project, set } from '../state.ts'
import { load } from './player.ts'

/** A sound of at least this many seconds becomes the music when there is none. */
const LONG = 10
export const soundsOf = (p: Project): Sound[] => [...(p.audio.music ? [p.audio.music] : []), ...p.audio.sounds]
export const isMusic = (p: Project, s: Sound) => p.audio.music?.id === s.id
export const soundPath = (p: Project, s: Sound, key: string) => (isMusic(p, s) ? `audio.music.${key}` : `audio.sounds.${s.id}.${key}`)
export const setSound = (p: Project, s: Sound, to: Partial<Sound>): Command => ({ op: 'setProject', set: { audio: isMusic(p, s) ? { music: to } : { sounds: { [s.id]: to } } } })
export const selectSound = (id: string) => set({ selection: [], picked: [], editing: null, shaping: null, cut: null, letter: null, forces: false, sound: id })
/** How long it is heard when nothing cuts it but its own end, and how long its file is. Null until the file is read. */
export function lengthsOf(s: Sound): { seconds: number; file: number } | null {
  const it = get().sounds[s.asset]
  return it && 'seconds' in it ? { file: it.seconds, seconds: Math.max(0, Math.min(s.duration ?? Infinity, it.seconds - s.from)) } : null
}
const tidy = (n: number) => Number(n.toFixed(4))

/** Puts a file into the project's sound: at the playhead, or as the music from the start. */
export async function addSound(asset: string) {
  const { duration } = await load(asset), p = project()!, id = freshId(new Set(soundsOf(p).map((s) => s.id)), 'sound'), name = asset.split('/').at(-1)!.replace(/\.\w+$/, ''), music = duration >= LONG && !p.audio.music
  await change([{ op: 'setProject', set: { audio: music ? { music: { id, name, asset } } : { sounds: { [id]: { id, name, asset, at: tidy(get().t) } } } } }], `Add “${name}”`)
  selectSound(id)
}
export function removeSound(id: string) {
  const p = project()!, s = soundsOf(p).find((x) => x.id === id)
  if (s) return change([{ op: 'setProject', set: { audio: isMusic(p, s) ? { music: null } : { sounds: p.audio.sounds.filter((x) => x.id !== id) } } }], `Delete “${s.name || s.id}”`)
}
/** Makes a sound effect the music, or the music a sound effect. The music that was there stays as a sound effect. */
export const swapMusic = (p: Project, s: Sound) => change([{ op: 'setProject', set: { audio: { music: isMusic(p, s) ? null : s, sounds: [...p.audio.sounds.filter((x) => x.id !== s.id), ...(p.audio.music ? [p.audio.music] : [])] } } }], isMusic(p, s) ? `“${s.name || s.id}” as a sound effect` : `“${s.name || s.id}” as the music`)

export const nameOf = (m: Marker) => m.name || `Marker at ${Number(m.t.toFixed(2))} s`
export const setMarker = (m: Marker, to: Partial<Marker>): Command => ({ op: 'setProject', set: { markers: { [m.id]: to } } })
/** Leaves a marker on the frame that is on screen. */
export function addMarker() {
  const p = project(), { t } = get()
  if (!p || p.markers.some((m) => Math.abs(m.t - t) < 0.5 / p.fps)) return
  const id = freshId(new Set(p.markers.map((m) => m.id)), 'marker')
  return change([{ op: 'setProject', set: { markers: { [id]: { id, t: tidy(t) } } } }], 'Add a marker')
}
export const removeMarker = (m: Marker) => attempt(() => change([{ op: 'setProject', set: { markers: project()!.markers.filter((x) => x.id !== m.id) } }], `Remove ${m.name ? `marker “${m.name}”` : 'a marker'}`))
/** The places in time that belong to the whole video, as seconds of a scene that starts at `start`: markers, and where sounds begin. */
export const marks = (p: Project, start: number, without?: string): number[] => [...p.markers, ...soundsOf(p).map((s) => ({ id: s.id, t: s.at }))].filter((x) => x.id !== without).map((x) => x.t - start)
