import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../../src/claude/server.ts'
import { Session } from '../../src/document/store.ts'
import { encodePng } from '../../src/engine/skia.ts'
import { film, numberOf, ownCache } from '../helpers/film.ts'
import { FONT, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const temp = () => mkdtempSync(join(tmpdir(), 'charm-'))
const [a, b] = InMemoryTransport.createLinkedPair()
const client = new Client({ name: 'test', version: '1' })
await Promise.all([createServer(e).connect(a), client.connect(b)])

type Part = { type: string; text?: string; data?: string; mimeType?: string }
const call = async (name: string, args: object) => {
  const r = (await client.callTool({ name, arguments: args as Record<string, unknown> })) as { content: Part[]; isError?: boolean }
  return { text: r.content.map((c) => c.text ?? '').join('\n'), image: r.content.find((c) => c.type === 'image'), error: r.isError ?? false }
}
const text = (id: string, more: object = {}) => ({ type: 'text', id, name: id, text: 'Hello', ...more })
const start = async (layers: object[] = [text('t', { moves: [{ id: 'm', move: 'blurIn' }] })]) => {
  const dir = join(temp(), 'p')
  await call('new_project', { dir, name: 'P', width: 640, height: 360, fps: 30 })
  const r = await call('edit', { dir, revision: 0, label: 'start', commands: [{ op: 'addScene', scene: { id: 's', duration: 2, layers } }] })
  expect(r).toMatchObject({ error: false })
  return dir
}
const size = (part: Part) => {
  const bytes = Buffer.from(part.data!, 'base64'), img = e.ck.MakeImageFromEncoded(bytes)!
  return { w: img.width(), h: img.height(), bytes: bytes.length }
}

test('an MCP client can create, edit, look and check a project', async () => {
  expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(['catalog', 'check', 'convert', 'edit', 'export', 'guide', 'import_asset', 'look', 'new_project', 'read_project', 'write_effect'])
  const dir = await start()
  const outline = (await call('read_project', { dir })).text
  expect(outline).toMatch(/revision 1/)
  expect(outline).toMatch(/t .*text.*"Hello"/)
  expect((await call('read_project', { dir, layers: ['t'] })).text).toContain('"move": "blurIn"')
  expect((await call('look', { dir, times: [1] })).image!.mimeType).toBe('image/jpeg')
  expect((await call('check', { dir })).error).toBe(false)
})
test('read_project tells where each layer sits, so other layers can be lined up with it', async () => {
  const dir = await start([text('t'), { type: 'shape', id: 'dot', name: 'dot', width: 20, height: 10, transform: { x: 100, y: -50 } }])
  const out = (await call('read_project', { dir })).text
  expect(out).toMatch(/dot .*box 90,-55 to 110,-45/)
  expect(out).toMatch(/ t .*box -\d+,-\d+ to \d+,\d+/)
})
test('look returns a JPEG at most 1560 px wide and under 1 MB', async () => {
  const dir = join(temp(), 'p')
  await call('new_project', { dir, name: 'P', width: 3840, height: 2160, fps: 30 })
  const noisy = { type: 'shape', id: 'n', name: 'n', width: 3840, height: 2160, effects: [{ id: 'g', effect: 'grain', params: { amount: 1, size: 4 } }] }
  await call('edit', { dir, revision: 0, label: 'x', commands: [{ op: 'addScene', scene: { id: 's', duration: 2, layers: [noisy] } }] })
  const s = size((await call('look', { dir, times: [0] })).image!)
  expect(s.w).toBeLessThanOrEqual(1560)
  expect(s.bytes).toBeLessThan(1e6)
})
test('look with from 0, to 2, count 8 shows 8 labelled frames', async () => {
  const r = await call('look', { dir: await start(), from: 0, to: 2, count: 8 })
  expect(r.text).toMatch(/8 frames/)
  expect(r.text).toContain('0.00')
  expect(r.text).toContain('1.97')
  expect(size(r.image!).w).toBeLessThanOrEqual(1560)
})
test('look can crop, and refuses too many frames or none', async () => {
  const dir = await start(), s = size((await call('look', { dir, times: [1], crop: { x: 0, y: 0, width: 200, height: 100 } })).image!)
  expect(s.w / s.h).toBeCloseTo(2, 1)
  expect((await call('look', { dir, from: 0, to: 2, count: 99 })).error).toBe(true)
  expect((await call('look', { dir })).error).toBe(true)
})
test('edit errors name the failing command and the valid values', async () => {
  const dir = await start(), edit = (...commands: object[]) => call('edit', { dir, revision: 1, label: 'x', commands })
  const good = { op: 'setLayer', layer: 't', set: { size: 50 } }
  const bad = await edit(good, { op: 'setLayer', layer: 't', set: { moves: [{ id: 'm', move: 'blurOut' }] } })
  expect(bad).toMatchObject({ error: true, text: expect.stringMatching(/command 1.*blurOut.*blurIn/s) })
  expect((await edit({ op: 'setLayer', layer: 't', set: { effects: [{ id: 'g', effect: 'glow', params: { size: 3 } }] } })).text).toMatch(/size.*radius/s)
  expect((await edit({ op: 'setLayer', layer: 't', set: { font: 'Nope' } })).text).toMatch(/Nope.*System/s)
  expect((await edit({ op: 'addLayer', scene: 's', layer: { type: 'shape', id: 'q', name: 'q', shape: 'path', path: 'what' } })).text).toMatch(/path/)
  expect((await edit({ op: 'addLayer', scene: 's', layer: { type: 'shape', id: 'q', name: 'q', moves: [{ id: 'm', move: 'blurIn' }] } })).text).toMatch(/only.*text/)
  expect((await edit({ op: 'addLayer', scene: 's', layer: { type: 'image', id: 'q', name: 'q', asset: 'assets/none.png' } })).text).toMatch(/none\.png/)
  expect((await call('read_project', { dir })).text).toMatch(/revision 1/)
})
test('fonts may come only from the project or the font folders', async () => {
  const dir = await start(), fonts = (path: string) => call('edit', { dir, revision: 1, label: 'x', commands: [{ op: 'setProject', set: { fonts: { X: path } } }] })
  expect((await fonts('/etc/passwd')).error).toBe(true)
  expect((await fonts('../../x.ttf')).error).toBe(true)
  expect((await fonts('/System/Library/Fonts/SFNSMono.ttf')).error).toBe(false)
})
test('claude may not touch locked layers', async () => {
  const dir = await start([text('t')])
  await (await Session.open(dir)).edit([{ op: 'setLayer', layer: 't', set: { locked: true } }], { author: 'user', label: 'Lock', revision: 'latest' })
  expect((await call('edit', { dir, revision: 2, label: 'x', commands: [{ op: 'removeLayer', layer: 't' }] })).text).toMatch(/locked/)
})
test('new_project refuses a folder that already holds something, and relative paths', async () => {
  const dir = temp(), o = { name: 'P', width: 640, height: 360, fps: 30 }
  writeFileSync(join(dir, 'mine.txt'), 'x')
  expect((await call('new_project', { dir, ...o })).text).toMatch(/not empty/)
  expect((await call('new_project', { dir: 'somewhere', ...o })).error).toBe(true)
})
test('import_asset copies pictures and fonts and tells their size', async () => {
  const dir = await start(), from = temp(), pic = join(from, 'shot 1.png')
  writeFileSync(pic, encodePng(e, new Uint8Array(20 * 10 * 4).fill(255), 20, 10))
  const r = await call('import_asset', { dir, file: pic })
  expect(r.text).toMatch(/assets\/shot-1\.png.*20.*10/s)
  expect(existsSync(join(dir, 'assets/shot-1.png'))).toBe(true)
  expect((await call('import_asset', { dir, file: pic })).text).toMatch(/shot-1-2\.png/)
  expect((await call('import_asset', { dir, file: FONT })).text).toMatch(/assets\/Arimo/)
})
test('import_asset refuses folders, hidden files and types other than png, jpg, webp, svg, ttf and otf', async () => {
  const dir = await start(), from = temp(), refuse = async (file: string) => expect((await call('import_asset', { dir, file })).error).toBe(true)
  mkdirSync(join(from, 'folder.png'))
  writeFileSync(join(from, '.secret.png'), 'x')
  writeFileSync(join(from, 'notes.txt'), 'x')
  writeFileSync(join(from, 'fake.png'), 'not a picture')
  symlinkSync(join(from, 'notes.txt'), join(from, 'link.png'))
  for (const f of ['folder.png', '.secret.png', 'notes.txt', 'fake.png', 'link.png', 'missing.png']) await refuse(join(from, f))
})
test('import_asset puts the shapes of an svg into a scene and names what it left out', async () => {
  const dir = await start(), file = join(temp(), 'logo.svg')
  writeFileSync(file, '<svg viewBox="0 0 100 100"><rect id="Bar" width="50" height="20"/><text>Hi</text></svg>')
  expect((await call('import_asset', { dir, file })).text).toMatch(/needs a scene/)
  const { project } = await Session.open(dir), scene = project.scenes[0]!.id
  expect((await call('import_asset', { dir, file, scene })).text).toMatch(/group "svg" with 1 shapes.*revision 2.*Left out: text/)
  expect((await call('read_project', { dir, layers: ['svg-shape'] })).text).toMatch(/"name": "Bar"/)
})
test('a recording is copied in, and look waits for its pictures', async () => {
  ownCache()
  const dir = await start([]), file = film(join(temp(), 'My demo.mp4'))
  expect((await call('import_asset', { dir, file })).text).toMatch(/assets\/My-demo\.mp4 \(320 x 180 px, 3\.00 s\).*recording/i)
  expect((await call('edit', { dir, revision: 1, label: 'x', commands: [{ op: 'addLayer', scene: 's', layer: { type: 'recording', id: 'r', name: 'r', asset: 'assets/My-demo.mp4', width: 640, height: 360 } }] })).error).toBe(false)
  const img = e.ck.MakeImageFromEncoded(Buffer.from((await call('look', { dir, times: [1] })).image!.data!, 'base64'))!
  const px = img.readPixels(img.width() >> 1, img.height() >> 1, { width: 1, height: 1, colorType: e.ck.ColorType.RGBA_8888, alphaType: e.ck.AlphaType.Unpremul, colorSpace: e.ck.ColorSpace.SRGB })!
  expect(Math.abs(numberOf(px[0] as number) - 30)).toBeLessThanOrEqual(1)
  expect((await call('read_project', { dir })).text).toMatch(/r .*recording assets\/My-demo\.mp4/)
})
test('a sound is copied in and used, and the outline names sounds and markers', async () => {
  const dir = await start(), file = join(temp(), 'Pulse beat.wav')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=440:d=1.5', file])
  expect((await call('import_asset', { dir, file })).text).toMatch(/assets\/Pulse-beat\.wav \(1\.50 s\).*audio/)
  const set = (sound: object) => call('edit', { dir, revision: 1, label: 'x', commands: [{ op: 'setProject', set: { audio: { music: sound }, markers: [{ id: 'k', t: 1.25, name: 'Drop' }] } }] })
  expect((await set({ id: 'm', asset: 'assets/none.wav' })).text).toMatch(/no sound at/)
  expect((await set({ id: 'm', asset: 'assets/Pulse-beat.wav', volume: 0.8 })).error).toBe(false)
  const outline = (await call('read_project', { dir })).text
  expect(outline).toMatch(/music m .*Pulse-beat\.wav.*0\.00.*volume 0\.8/)
  expect(outline).toMatch(/markers: Drop 1\.25 s/)
})
const SKSL = 'uniform shader image; uniform float level; half4 main(float2 p) { return image.eval(p) * level; }'
const LEVEL = [{ name: 'level', label: 'Level', type: 'number', default: 0.5, min: 0, max: 1 }]
test('a custom effect can be written, found, used and replaced', async () => {
  const dir = await start(), write = (sksl: string) => call('write_effect', { dir, id: 'dim', name: 'Dim', params: LEVEL, sksl })
  expect((await write(SKSL)).error).toBe(false)
  expect((await call('catalog', { dir, query: 'dim' })).text).toMatch(/dim/)
  expect((await call('edit', { dir, revision: 1, label: 'x', commands: [{ op: 'setLayer', layer: 't', set: { effects: [{ id: 'd', effect: 'dim', params: { level: 0.2 } }] } }] })).error).toBe(false)
  expect((await write('broken')).text).toMatch(/error/)
  // The graphics chip and the processor round this differently, so the app would show another picture than Claude saw.
  const dice = await write(SKSL.replace('half4 main', 'float dice(float n) { return fract(sin(n * 12.9898) * 43758.5453); }\nhalf4 main'))
  expect(dice.error).toBe(true)
  expect(dice.text).toContain('float random(float2 p)')
  expect((await call('check', { dir })).text).not.toMatch(/dim/) // the working one is still there
})
test('an effect id containing a slash or .. is refused', async () => {
  const dir = await start()
  for (const id of ['../x', 'a/b', '..', '']) expect((await call('write_effect', { dir, id, name: 'X', params: LEVEL, sksl: SKSL })).error).toBe(true)
})
test('guide lists topics, and catalog explains one entry', async () => {
  const topics = (await call('guide', {})).text
  for (const t of ['type', 'styles', 'timing', 'effects']) {
    expect(topics).toContain(t)
    expect((await call('guide', { topic: t })).text.length).toBeGreaterThan(400)
  }
  expect((await call('guide', { topic: '../../../package' })).error).toBe(true)
  expect((await call('catalog', { id: 'lineReveal' })).text).toMatch(/distance.*overlap/s)
  expect((await call('catalog', { id: 'nope' })).error).toBe(true)
})
test('read_project prints transitions, physics, and which layers point at others, each layer on one line', async () => {
  const dir = await start([
    { type: 'shape', id: 'btn', name: 'btn', is3D: true }, { type: 'shape', id: 'hand', name: 'hand', moves: [{ id: 'c', move: 'cursor', at: 0.2, duration: 1, params: { to: 'btn' } }] },
    text('t', { moves: [{ id: 'm', move: 'blurIn' }], body: { shape: 'letters' } }), { type: 'particles', id: 'p', name: 'p', mode: 'burst', amount: 90, shape: 'confetti' }, { type: 'adjustment', id: 'adj', name: 'adj' },
  ])
  await call('convert', { dir, revision: 1, layer: 't', move: 'm' })
  expect((await call('edit', { dir, revision: 2, label: 'x', commands: [
    { op: 'addScene', scene: { id: 'n', duration: 2, layers: [{ type: 'shape', id: 'big', name: 'big' }] } },
    { op: 'setScene', scene: 's', set: { transition: { type: 'matchMove', duration: 0.6, pairs: [{ from: 'btn', to: 'big' }] }, physics: { at: 0.5, duration: 1.5 }, camera: { moves: [{ id: 'z', move: 'zoomTo', at: 0.4, duration: 1, params: { to: 'btn' } }] } } },
  ] })).text).toMatch(/revision 3/)
  const out = (await call('read_project', { dir })).text, line = (id: string) => out.split('\n').filter((l) => l.startsWith(`  ${id} (`))
  expect(out).toMatch(/scene s.*camera: zoomTo btn 0\.40\+1\.00.*physics from 0\.50 s for 1\.50 s, floor.*matchMove 0\.60 s into n \(btn becomes big\)/)
  expect(line('hand')[0]).toMatch(/cursor to btn 0\.20\+1\.00/)
  expect(line('t')).toHaveLength(1)
  expect(line('t')[0]).toMatch(/letters animated one by one.*body: loose letters/)
  expect(line('p')[0]).toMatch(/particles confetti, a burst of 90/)
  expect(line('adj')[0]).toMatch(/adjustment/)
})
test('the catalog finds moves for layers, camera moves and transitions, and says what they are for', async () => {
  expect((await call('catalog', { query: 'mouse click' })).text).toMatch(/move for layers cursor: .*clicks/)
  expect((await call('catalog', { query: 'detail' })).text).toMatch(/move for the camera zoomTo/)
  expect((await call('catalog', { query: 'morph' })).text).toMatch(/transition matchMove/)
  expect((await call('catalog', { query: 'bounce' })).text).toMatch(/move for letters physicsDrop/)
})
test.each(['product', 'scenes', 'physics', 'sound'])('guide topic %s is short, and check finds nothing in its example', async (topic) => {
  const { text } = await call('guide', { topic }), dir = join(temp(), 'p')
  expect(text.split('\n').length).toBeLessThan(120)
  const { commands } = JSON.parse(/```json\n(.*?)```/s.exec(text)![1]!) as { commands: object[] }
  await call('new_project', { dir, name: 'P', width: 1920, height: 1080, fps: 60 })
  mkdirSync(join(dir, 'assets'), { recursive: true })
  if (topic === 'sound') for (const [name, seconds] of [['music.wav', 12], ['click.wav', 0.1]] as const) execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=300:d=${seconds}`, join(dir, 'assets', name)])
  expect((await call('edit', { dir, revision: 0, label: 'x', commands })).text).toMatch(/revision 1/)
  expect((await call('check', { dir })).text).toBe('nothing found')
}, 30_000)
test('the guide names every topic, and read_project stays small for the launch video', async () => {
  const { text } = await call('guide', {})
  for (const t of ['type', 'styles', 'timing', 'effects', 'product', 'scenes', 'physics', 'sound']) expect(text).toContain(`\`${t}\``)
  const out = (await call('read_project', { dir: join(import.meta.dirname, '../../clips/launch') })).text
  // About four letters make a token.
  expect(out.length / 4).toBeLessThan(25_000)
  expect(out).toMatch(/revision \d+/)
})
test('export makes the kind of file that the name ends in', async () => {
  const dir = await start(), out = (f: string) => join(dir, f)
  expect((await call('export', { dir, out: out('a.png'), at: 0.5, transparent: true })).text).toMatch(/a\.png: one frame/)
  expect((await call('export', { dir, out: out('a.gif'), width: 64, fps: 10 })).text).toMatch(/a\.gif: \d+ frames/)
  expect(await call('export', { dir, out: out('b.gif'), transparent: true })).toMatchObject({ error: true, text: expect.stringMatching(/see-through/) })
})
test('export refuses other names, and to overwrite', async () => {
  const dir = await start(), out = join(dir, 'a.mp4')
  expect((await call('export', { dir, out: join(dir, 'a.sh') })).error).toBe(true)
  writeFileSync(out, 'mine')
  expect((await call('export', { dir, out })).text).toMatch(/already exists/)
})
test('edit that clashes with your change is refused, stored and explained', async () => {
  const dir = await start([text('t'), text('u')]), s = await Session.open(dir)
  await s.edit([{ op: 'setLayer', layer: 't', set: { size: 50, transform: { x: 10 } } }], { author: 'user', label: 'Mine', revision: 'latest' })
  const r = await call('edit', { dir, revision: 2, label: 'Bigger', reason: 'Hard to read', commands: [{ op: 'setLayer', layer: 't', set: { size: 90 } }, { op: 'setLayer', layer: 'u', set: { size: 30 } }] })
  expect(r.error).toBe(true)
  expect(r.text).toMatch(/Nothing was changed/)
  expect(r.text).toMatch(/"t" size: 50 .* 90/)
  expect(r.text).toMatch(/has been asked/)
  expect(r.text).toMatch(/without/)
  await s.refresh()
  expect(s.request).toMatchObject({ label: 'Bigger', reason: 'Hard to read', clashes: [{ path: 'size' }] })
  expect((await call('read_project', { dir })).text).toMatch(/waiting for the user.*Bigger/)
})
test('read_project marks what is yours, hidden or locked', async () => {
  const dir = await start([text('t')]), s = await Session.open(dir)
  await s.edit([{ op: 'setLayer', layer: 't', set: { size: 50, transform: { x: 10 }, hidden: true } }, { op: 'setScene', scene: 's', set: { duration: 3 } }], { author: 'user', label: 'Mine', revision: 'latest' })
  const { text: out } = await call('read_project', { dir })
  expect(out).toMatch(/ t \(t\).* \| hidden \| yours: x, size$/m)
  expect(out).toMatch(/^scene s:.*yours: duration/m)
})
test('convert turns a move into keyframes, or says why not', async () => {
  const dir = await start(), move = (set: object, revision: number) => call('edit', { dir, revision, label: 'x', commands: [{ op: 'setLayer', layer: 't', set }] })
  await move({ moves: [{ id: 'm', move: 'lineReveal' }, { id: 'n', move: 'highlightSweep' }] }, 1)
  expect((await call('convert', { dir, revision: 1, layer: 't', move: 'm' })).text).toMatch(/changed/)
  expect((await call('convert', { dir, revision: 2, layer: 't', move: 'm' })).text).toMatch(/revision 3/)
  expect((await call('convert', { dir, revision: 3, layer: 't', move: 'n' })).text).toMatch(/not converted.*keyframes/)
  const l = (await Session.open(dir)).project.scenes[0]!.layers.find((x) => x.id === 't')!
  expect(l.moves.map((x) => x.id)).toEqual(['n'])
  expect(l.type === 'text' && l.letters.length).toBeGreaterThan(0)
})
