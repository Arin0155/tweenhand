import { chmodSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findFfmpeg } from '../../src/document/ffmpeg.ts'
import { encodeVideo } from '../../src/export/encode.ts'

const temp = () => mkdtempSync(join(tmpdir(), 'charm-ff-'))
test('ffmpeg is found on the PATH first, then in the usual folders', async () => {
  const [a, b, empty] = [temp(), temp(), temp()]
  for (const d of [a, b]) writeFileSync(join(d, 'ffmpeg'), '#!/bin/sh\n'), chmodSync(join(d, 'ffmpeg'), 0o755)
  expect(await findFfmpeg(`${empty}:${a}`, [b])).toBe(join(a, 'ffmpeg'))
  expect(await findFfmpeg(empty, [b])).toBe(join(b, 'ffmpeg'))
  expect(await findFfmpeg('', [empty])).toBe(null)
})
test('asks for no more frames than allowed, and writes them in order whenever they come', async () => {
  const dir = temp(), out = join(dir, 'a.mp4')
  let open = 0, most = 0
  const r = await encodeVideo({ out, width: 32, height: 32, fps: 30, frames: 12 }, async (n) => {
    most = Math.max(most, ++open)
    await new Promise((done) => setTimeout(done, n % 3 === 0 ? 20 : 2))
    open--
    return new Uint8Array(32 * 32 * 4).fill(n * 10)
  }, 3)
  expect(most).toBe(3)
  expect(r).toEqual({ path: out, frames: 12, seconds: 0.4 })
  expect(readdirSync(dir)).toEqual(['a.mp4'])
})
test('a frame that fails stops everything and leaves no file', async () => {
  const dir = temp()
  await expect(encodeVideo({ out: join(dir, 'a.mp4'), width: 32, height: 32, fps: 30, frames: 12 }, async (n) => {
    if (n === 4) throw new Error('frame 4: broken')
    return new Uint8Array(32 * 32 * 4)
  }, 2)).rejects.toThrow('frame 4: broken')
  expect(readdirSync(dir)).toEqual([])
})
