import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { framesOf, prepare, probe, tidy } from '../../src/document/recordings.ts'
import { film, ownCache, turned } from '../helpers/film.ts'

let cache: string
const dir = mkdtempSync(join(tmpdir(), 'charm-films-')), a = film(join(dir, 'a.mp4'), { size: '320x180' })
beforeEach(() => { cache = ownCache() })

test('pictures in two sizes, and how far it has come', async () => {
  const told: number[] = [], f = await prepare(a, { fps: 30, onProgress: (x) => told.push(x) })
  expect(f).toMatchObject({ fps: 30, count: 90, width: 320, height: 180, seconds: expect.closeTo(3, 1) })
  expect([readdirSync(join(f.folder, 'full')).length, readdirSync(join(f.folder, 'half')).length]).toEqual([90, 90])
  expect(told.every((x, i) => x >= (told[i - 1] ?? 0) && x <= 1) && told.at(-1)).toBe(1)
  expect(framesOf(a, 30)).toEqual(f)
  expect(framesOf(a, 60)).toBeNull()
  expect(readdirSync(cache)).toHaveLength(1)
})
test('two that ask at once share the work', async () => {
  const [x, y] = await Promise.all([prepare(a, { fps: 30 }), prepare(a, { fps: 30 })])
  expect(x).toEqual(y)
  expect(readdirSync(cache)).toHaveLength(1)
})
// Long enough that the work is still going on.
const long = film(join(dir, 'long.mp4'), { seconds: 60 })
test.each([1, 150])('stopping after %i ms leaves nothing', async (ms) => {
  const stop = new AbortController(), job = prepare(long, { fps: 60, signal: stop.signal })
  setTimeout(() => stop.abort(), ms)
  await expect(job).rejects.toThrow(/cancel/)
  expect(existsSync(cache) ? readdirSync(cache) : []).toEqual([])
})
test('too little disk space is said before anything is written', async () => {
  await expect(prepare(a, { fps: 30, freeBytes: async () => 510e6 })).rejects.toThrow(/disk space/)
  expect(readdirSync(cache)).toEqual([])
})
test('a phone recording stands upright, with its size as it is seen', async () => {
  expect(await probe(turned(a, join(dir, 'turned.mp4')))).toMatchObject({ width: 180, height: 320, seconds: expect.closeTo(3, 1) })
})
test('what is no film, too long, or of another kind is refused with a reason', async () => {
  writeFileSync(join(dir, 'fake.mp4'), 'hello')
  await expect(prepare(join(dir, 'fake.mp4'), { fps: 30 })).rejects.toThrow(/cannot be read/)
  await expect(prepare(join(dir, 'none.mp4'), { fps: 30 })).rejects.toThrow(/no file/)
  await expect(probe(film(join(dir, 'long.mp4'), { seconds: 601, size: '16x16' }))).rejects.toThrow(/10 minutes/)
  expect(readdirSync(cache)).toEqual([])
})
test('the oldest go first when there is too much, never those in use, and what a crash left goes too', async () => {
  const files = ['b', 'c', 'd'].map((n) => { const f = join(dir, `${n}.mp4`); cpSync(a, f); return f }), all: string[] = []
  for (const [i, f] of files.entries()) {
    const made = await prepare(f, { fps: 30 })
    utimesSync(join(made.folder, 'meta.json'), 1000 + i, 1000 + i)
    all.push(made.folder)
  }
  const crashed = join(cache, 'x.partial-999999'), size = ['full', 'half'].flatMap((x) => readdirSync(join(all[0]!, x)).map((f) => statSync(join(all[0]!, x, f)).size)).reduce((a, b) => a + b)
  cpSync(all[0]!, crashed, { recursive: true })
  await tidy(size * 2.1, [files[0]!].map((f) => framesOf(f, 30)!.folder))
  expect(all.map((f) => existsSync(f))).toEqual([true, false, true])
  expect(existsSync(crashed)).toBe(false)
  rmSync(cache, { recursive: true })
  await tidy()
})
