import { type Heard, heard, levelAt } from '../../../document/sound.ts'
import { type Project, sceneStart } from '../../../document/schema.ts'
import { sceneAt } from '../../../engine/render.ts'
import { get, project, set, subscribe } from '../state.ts'
import { onDrawn } from '../worker.ts'

/** A sound as the window knows it. `peaks` holds the loudest value of each 1/100 s. */
export type Loaded = { seconds: number; peaks: Float32Array } | { error: string }
export const PEAKS = 100
/** Sound and picture may be this many seconds apart before the sound starts again from the picture's time. */
const APART = 0.04, SOON = 0.01

let context: AudioContext | null = null, dir: string | null = null
const buffers = new Map<string, Promise<AudioBuffer>>(), ready = new Map<string, AudioBuffer>()
type Voice = { source: AudioBufferSourceNode; volume: GainNode }
/** What plays: `zero` is the moment, on the clock of the sound, at which the project's time 0 is heard. */
let now: { zero: number; list: Heard[]; voices: Map<string, Voice>; until: number } | null = null
/** Where the picture was, and when. */
let picture: { t: number; at: number } | null = null
const log: number[] = []
let starts = 0

const audio = () => (context ??= new AudioContext({ latencyHint: 'interactive' }))
const assets = (p: Project) => [...(p.audio.music ? [p.audio.music] : []), ...p.audio.sounds].map((s) => s.asset)
const lengthOf = (asset: string) => ready.get(asset)?.duration ?? null

function peaksOf(b: AudioBuffer): Float32Array {
  const out = new Float32Array(Math.ceil(b.duration * PEAKS)), step = b.sampleRate / PEAKS
  for (let c = 0; c < b.numberOfChannels; c++) {
    const all = b.getChannelData(c)
    for (let i = 0; i < all.length; i++) {
      const n = Math.floor(i / step), v = Math.abs(all[i]!)
      if (v > out[n]!) out[n] = v
    }
  }
  return out
}
/** Reads a sound of the project once. */
export function load(asset: string): Promise<AudioBuffer> {
  if (!buffers.has(asset)) {
    const mine = dir, job = (async () => {
      const r = await fetch(`/file?path=${encodeURIComponent(`${mine}/${asset}`)}`)
      if (!r.ok) throw new Error(`There is no sound at “${asset}”.`)
      const bytes = await r.arrayBuffer()
      return audio().decodeAudioData(bytes).catch(() => { throw new Error(`“${asset.split('/').at(-1)}” cannot be played.`) })
    })()
    const keep = (made: Loaded) => buffers.get(asset) === job && set({ sounds: { ...get().sounds, [asset]: made } })
    buffers.set(asset, job)
    job.then((b) => (buffers.get(asset) === job && ready.set(asset, b), keep({ seconds: b.duration, peaks: peaksOf(b) })), (e: Error) => keep({ error: e.message }))
  }
  return buffers.get(asset)!
}
function forget(asset: string) {
  buffers.delete(asset)
  ready.delete(asset)
}

const heardAt = () => (now && context ? context.currentTime - (context.outputLatency || 0) - now.zero : null)
const pictureAt = () => (picture ? picture.t + (Date.now() - picture.at) / 1000 : null)
function halt() {
  for (const { source } of now?.voices.values() ?? []) source.stop()
  now = null
}
/** Starts everything that is heard from this time on. */
function begin(t: number) {
  halt()
  const p = project()!, c = audio(), zero = c.currentTime - (c.outputLatency || 0) - t, soon = c.currentTime + SOON, scene = get().loop && sceneAt(p, t)?.scene, until = scene ? sceneStart(p, scene.id) + scene.duration : Infinity
  const list = heard(p, lengthOf), voices = new Map<string, Voice>()
  void c.resume()
  for (const h of list) {
    const start = zero + h.at, when = Math.max(start, soon), skipped = when - start, last = Math.min(h.seconds, until - h.at)
    if (last - skipped <= 0) continue
    const source = new AudioBufferSourceNode(c, { buffer: ready.get(h.asset)! }), volume = new GainNode(c, { gain: h.volume }), fade = new GainNode(c), plain = { ...h, volume: 1 }
    fade.gain.setValueAtTime(levelAt(plain, skipped), when)
    if (skipped < h.fadeIn) fade.gain.linearRampToValueAtTime(1, start + h.fadeIn)
    if (h.fadeOut) {
      if (skipped < h.seconds - h.fadeOut) fade.gain.setValueAtTime(1, start + h.seconds - h.fadeOut)
      fade.gain.linearRampToValueAtTime(0, start + h.seconds)
    }
    source.connect(fade).connect(volume).connect(c.destination)
    source.start(when, h.from + skipped, last - skipped)
    voices.set(h.id, { source, volume })
  }
  now = { zero, list, voices, until }
  starts++
}
/** A change while it plays: a new volume is heard at once, anything else starts the sound again where the picture is. */
function follow() {
  const t = pictureAt()
  if (!now || t === null) return
  const next = heard(project()!, lengthOf), same = (list: Heard[]) => JSON.stringify(list.map((h) => ({ ...h, volume: 0 })))
  if (same(next) !== same(now.list)) return begin(t)
  for (const h of next) now.voices.get(h.id)?.volume.gain.setTargetAtTime(h.volume, context!.currentTime, 0.01)
  now.list = next
}

export function connectSound() {
  let seen: Project | null = null, known: object | null = null, files = 0
  subscribe(() => {
    const s = get(), p = project(s)
    if (s.shared && s.shared.dir !== dir) {
      halt()
      dir = s.shared.dir
      for (const asset of [...buffers.keys()]) forget(asset)
      return set({ sounds: {} })
    }
    if (!s.playing) {
      if (now) halt()
      picture = null
    }
    if (p === seen && s.sounds === known && s.files === files) return
    const again = s.files !== files
    ;[seen, known, files] = [p, s.sounds, s.files]
    if (!p) return
    for (const asset of [...buffers.keys()]) if (!assets(p).includes(asset) && ready.has(asset)) forget(asset)
    for (const asset of assets(p)) {
      const it = s.sounds[asset]
      // One that was missing may be there now.
      if (again && it && 'error' in it) forget(asset)
      void load(asset).catch(() => {})
    }
    follow()
  })
  window.bridge.onChanged((paths) => {
    const p = project()
    for (const asset of p ? assets(p) : []) if (paths.includes(`${dir}/${asset}`)) forget(asset), void load(asset).catch(() => {})
  })
  onDrawn((d) => {
    if (!get().playing || !d.clock) return
    picture = d.clock
    const want = pictureAt()!, is = heardAt()
    if (is === null) return begin(want)
    log.push(is - want)
    if (Math.abs(is - want) > APART) begin(want)
  })
}
/** For tests: how far sound and picture were apart at each frame, where the sound is, and how loud one of them is set. */
export const listening = { apart: log, at: heardAt, starts: () => starts, volume: (id: string) => now?.voices.get(id)?.volume.gain.value ?? null }
