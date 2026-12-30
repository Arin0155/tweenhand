import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyCommands } from '../../src/document/commands.ts'
import { saveProject } from '../../src/document/store.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { exportVideo } from '../../src/export/export.ts'
import { box, scene, testEngine } from '../helpers/image.ts'

const ff = (...a: string[]) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a])
/** A project of this length with sounds in assets/, exported. */
async function make(seconds: number, audio: object, name = 'out.mp4') {
  const dir = mkdtempSync(join(tmpdir(), 'charm-sound-')), at = (f: string) => join(dir, 'assets', f)
  mkdirSync(join(dir, 'assets'))
  ff('-f', 'lavfi', '-i', 'sine=1000:d=0.02:r=44100', at('click.wav'))
  ff('-f', 'lavfi', '-i', 'aevalsrc=0.8*sin(2*PI*440*t):d=8:s=48000', at('tone.wav'))
  ff('-f', 'lavfi', '-i', 'aevalsrc=0.8*sin(2*PI*440*t)|0.8*sin(2*PI*440*t):d=8:s=44100', '-b:a', '256k', at('tone.m4a'))
  const p = applyCommands(scene([box('#808080', { width: 64, height: 64 })], { width: 64, height: 64, duration: seconds, fps: 30 }), [{ op: 'setProject', set: { audio } }])
  await saveProject(dir, p)
  const out = join(dir, name)
  await exportVideo(dir, out, { workers: 1, blurSamples: 1 })
  return { dir, p, out }
}
const streams = (file: string) => (JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,duration,sample_rate,channels', '-of', 'json', file], { encoding: 'utf8' })) as { streams: { codec_type: string; codec_name: string; duration: string; sample_rate?: string; channels?: number }[] }).streams
/** The left channel at 48 kHz. */
const sound = (file: string) => new Float32Array(new Uint8Array(ff('-i', file, '-map', '0:a', '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', '-')).buffer)
const loudest = (x: Float32Array, from: number, to: number) => x.subarray(Math.round(from * 48000), Math.round(to * 48000)).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const S = (id: string, asset: string, more: object = {}) => ({ id, asset: `assets/${asset}`, ...more })

test('sounds are heard at their time in the exported file', async () => {
  const { out } = await make(3, { sounds: [S('a', 'click.wav', { at: 0.5 }), S('b', 'click.wav', { at: 2.25 })] }), x = sound(out), peaks: number[] = []
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]!) > 0.03 && i / 48000 - (peaks.at(-1) ?? -1) > 0.2) peaks.push(i / 48000)
  expect(peaks).toHaveLength(2)
  for (const [i, at] of [0.5, 2.25].entries()) expect(Math.abs(peaks[i]! - at)).toBeLessThan(0.005)
})
test('sound and picture end together, with music longer and shorter than the video', async () => {
  for (const seconds of [2, 9]) {
    const [v, a] = streams((await make(seconds, { music: S('m', 'tone.m4a') })).out)
    expect([v!.codec_type, a!.codec_name, a!.sample_rate, a!.channels]).toEqual(['video', 'aac', '48000', 2])
    for (const s of [v!, a!]) expect(Math.abs(Number(s.duration) - seconds)).toBeLessThan(1 / 30)
  }
})
test('fades and volume, for one channel, two, and a packed file', async () => {
  for (const f of ['tone.wav', 'tone.m4a']) {
    const x = sound((await make(4, { music: S('m', f, { volume: 0.5, fadeIn: 1, fadeOut: 1 }) })).out)
    expect(loudest(x, 1.5, 2.5)).toBeCloseTo(0.4, 1.7)
    expect(loudest(x, 0.495, 0.505)).toBeCloseTo(0.2, 1.7)
    expect(loudest(x, 3.495, 3.505)).toBeCloseTo(0.2, 1.7)
  }
})
test('many loud sounds do not clip', async () => {
  const x = sound((await make(2, { sounds: Array.from({ length: 8 }, (_, i) => S(`s${i}`, 'tone.wav', { volume: 2 })) })).out)
  expect(loudest(x, 0, 2)).toBeLessThanOrEqual(10 ** (-0.8 / 20)) // packing may add a little to the limit of -1 dB
  expect(loudest(x, 0.5, 1.5)).toBeGreaterThan(0.7)
})
test('a project without sound exports a file without a sound track', async () => {
  expect(streams((await make(0.2, {})).out)).toHaveLength(1)
})
test('a missing sound is a warning, and the export goes on without it', async () => {
  const { dir, p, out } = await make(1, { sounds: [S('x', 'gone.wav'), S('b', 'click.wav', { at: 0.5 })] })
  expect(brokenUses(await testEngine(), dir, p)).toEqual([expect.objectContaining({ rule: 'sound', layer: null, problem: expect.stringMatching(/no sound at "assets\/gone.wav"/) })])
  expect(loudest(sound(out), 0.5, 0.52)).toBeGreaterThan(0.03)
})
test('a fade that begins right where the sound does can be exported', async () => {
  // 0.1 s are left of the video, and 3 - 2.9 - 0.1 is 8.3e-17, which ffmpeg cannot read.
  const { out } = await make(3, { sounds: [S('a', 'tone.wav', { at: 2.9, fadeOut: 0.1 })] })
  expect(loudest(sound(out), 2.9, 3)).toBeGreaterThan(0.3)
})
