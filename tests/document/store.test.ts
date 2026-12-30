import { execFile } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { applyCommands, type Command } from '../../src/document/commands.ts'
import { newProject, type Project, type TextLayer } from '../../src/document/schema.ts'
import { assetPath, EditRefused, openProject, saveProject, Session } from '../../src/document/store.ts'

const temp = () => mkdtemp(join(tmpdir(), 'charm-'))
const p = newProject({ name: 'T', width: 100, height: 100, fps: 30 })

test('save then open returns an equal project', async () => {
  const dir = await temp()
  await saveProject(dir, p)
  expect(await openProject(dir)).toEqual(p)
})
test('damaged JSON gives a readable error and leaves the bytes unchanged', async () => {
  const dir = await temp(), file = join(dir, 'project.json')
  await writeFile(file, '{"version":1,')
  await expect(openProject(dir)).rejects.toThrow(/project\.json is damaged/)
  expect(await readFile(file, 'utf8')).toBe('{"version":1,')
})
test('an unknown future version is refused by name', async () => {
  const dir = await temp()
  await writeFile(join(dir, 'project.json'), JSON.stringify({ ...p, version: 99 }))
  await expect(openProject(dir)).rejects.toThrow('version 99')
})
test('keeps at most 50 snapshots in history/, the newest being the project itself', async () => {
  const dir = await temp()
  for (let i = 0; i < 55; i++) await saveProject(dir, { ...p, name: `n${i}` })
  const files = (await readdir(join(dir, 'history'))).filter((f) => f.endsWith('.json')).sort()
  expect(files).toHaveLength(50)
  expect(await readFile(join(dir, 'history', files.at(-1)!), 'utf8')).toContain('n54')
})
test('an asset path that leaves the project folder is refused', () => {
  expect(() => assetPath('/p', '../../secret.png')).toThrow(/outside/)
  expect(() => assetPath('/p', '/etc/passwd')).toThrow(/outside/)
  expect(assetPath('/p', 'assets/a.png')).toBe('/p/assets/a.png')
})
const byHand = async (dir: string, name: string) => writeFile(join(dir, 'project.json'), JSON.stringify({ ...(await openProject(dir)), name }))
const rename = (s: Session, name: string, revision = s.revision) => s.edit([{ op: 'setProject', set: { name } }], { author: 'claude', label: 'x', revision })
test('a change made by hand is picked up, and an edit that has not seen it is refused', async () => {
  const dir = await temp()
  await saveProject(dir, p)
  const s = await Session.open(dir), old = s.revision
  await byHand(dir, 'by hand')
  await expect(rename(s, 'mine', old)).rejects.toThrow(/project changed/)
  expect((await openProject(dir)).name).toBe('by hand')
  expect(s.project.name).toBe('by hand')
  expect(s.revision).toBe(old + 1)
  await rename(s, 'mine')
  expect((await Session.open(dir)).project.name).toBe('mine')
})
test('a change made by hand while nothing was running also counts as a new revision', async () => {
  const dir = await temp()
  await saveProject(dir, p)
  const old = (await Session.open(dir)).revision
  await byHand(dir, 'by hand')
  expect((await Session.open(dir)).revision).toBe(old + 1)
})
test('a project file damaged by hand stops edits and keeps its bytes', async () => {
  const dir = await temp(), file = join(dir, 'project.json')
  await saveProject(dir, p)
  const s = await Session.open(dir)
  await writeFile(file, '{"version":1,')
  await expect(rename(s, 'mine')).rejects.toThrow(/damaged/)
  expect(await readFile(file, 'utf8')).toBe('{"version":1,')
})
test('a project deleted and made again is read afresh', async () => {
  const dir = await temp()
  await saveProject(dir, p)
  const s = await Session.open(dir)
  await rm(dir, { recursive: true })
  await expect(s.refresh()).rejects.toThrow(/no project\.json/)
  await expect(readdir(dir)).rejects.toThrow() // and nothing was left in its place
  await saveProject(await temp().then(() => dir), { ...p, width: 200 })
  await s.refresh()
  expect(s.project.width).toBe(200)
})
test('two programs editing at the same moment lose nothing', async () => {
  const dir = await temp(), run = promisify(execFile), editor = join(import.meta.dirname, '../helpers/editor.ts')
  await saveProject(dir, p)
  await Promise.all(['a', 'b', 'c'].map((name) => run(process.execPath, [editor, dir, name, '12'])))
  expect((await openProject(dir)).scenes).toHaveLength(36)
  expect((await Session.open(dir)).revision).toBe(36)
})

const two = applyCommands(p, [{ op: 'addScene', scene: { id: 's', duration: 2, layers: [{ type: 'text', id: 't', name: 'Title', text: 'Hi' }, { type: 'text', id: 'u', name: 'Sub', text: 'Yo' }] } }])
const put = (id: string, set: object): Command => ({ op: 'setLayer', layer: id, set })
const layerOf = (q: Project, id: string) => q.scenes[0]!.layers.find((l) => l.id === id) as TextLayer
/** A project that two programs have open. */
async function shared() {
  const dir = await temp()
  await saveProject(dir, two)
  return { dir, app: await Session.open(dir), other: await Session.open(dir) }
}
test('a change by another program is one undo step with its label and author', async () => {
  const { dir, app, other } = await shared()
  await other.edit([put('t', { size: 50 })], { author: 'claude', label: 'Smaller title', revision: 'latest' })
  await other.edit([put('u', { size: 20 })], { author: 'claude', label: 'Smaller sub', revision: 'latest' })
  await byHand(dir, 'by hand')
  expect(await app.refresh()).toBe(true)
  expect(await app.refresh()).toBe(false)
  expect(app.log.slice(-3).map((x) => [x.by, x.label])).toEqual([['claude', 'Smaller title'], ['claude', 'Smaller sub'], ['outside', 'Changed outside the app']])
  expect(app.project.scenes[0]!.layers.flatMap((l) => l.yours)).toEqual([])
  await app.undo()
  expect([app.project.name, layerOf(app.project, 'u').size]).toEqual(['T', 20])
  await app.undo()
  expect([layerOf(app.project, 'u').size, layerOf(app.project, 't').size]).toEqual([120, 50])
  await app.undo()
  expect(layerOf(await openProject(dir), 't').size).toBe(120)
  expect(app.canUndo).toBe(false)
  await app.redo()
  expect(layerOf(app.project, 't').size).toBe(50)
  expect(app.log.at(-1)).toMatchObject({ by: 'user', label: 'Redo: Smaller title', revision: app.revision })
})
test('an edit on the latest revision keeps what another program saved', async () => {
  const { dir, app, other } = await shared()
  await other.edit([put('t', { size: 50 })], { author: 'claude', label: 'x', revision: 'latest' })
  await app.edit([put('u', { size: 20 })], { author: 'user', label: 'y', revision: 'latest' })
  const now = await openProject(dir)
  expect([layerOf(now, 't').size, layerOf(now, 'u').size, layerOf(now, 't').yours, layerOf(now, 'u').yours]).toEqual([50, 20, [], ['size']])
})
test('goTo brings back an earlier version as a new revision', async () => {
  const { app } = await shared(), first = app.revision
  await app.edit([put('t', { size: 50 })], { author: 'user', label: 'Size', revision: 'latest' })
  await app.edit([put('t', { size: 60 })], { author: 'user', label: 'Size again', revision: 'latest' })
  await app.goTo(first)
  expect([layerOf(app.project, 't').size, app.revision]).toEqual([120, first + 3])
  await app.undo()
  expect(layerOf(app.project, 't').size).toBe(60)
  await expect(app.goTo(999)).rejects.toThrow(/no longer kept/)
})
test('allow applies the request, keep mine removes it, both leave the marks', async () => {
  const { dir, app, other } = await shared()
  await app.edit([put('t', { size: 50 })], { author: 'user', label: 'Size', revision: 'latest' })
  const ask = () => other.edit([put('t', { size: 80 }), put('u', { size: 30 })], { author: 'claude', label: 'Bigger', revision: 'latest', reason: 'It is hard to read' })
  await expect(ask()).rejects.toThrow(EditRefused)
  await app.refresh()
  expect(app.request).toMatchObject({ label: 'Bigger', reason: 'It is hard to read', clashes: [{ id: 't', name: 'Title', path: 'size', from: 50, to: 80, locked: false }] })
  expect([layerOf(app.project, 't').size, layerOf(app.project, 'u').size]).toEqual([50, 120])
  await app.answer(app.request!.id, false)
  expect([app.request, layerOf(await openProject(dir), 't').size]).toEqual([null, 50])
  await expect(ask()).rejects.toThrow(EditRefused)
  await app.refresh()
  const old = app.request!.id
  // Once it no longer fits, it stays and says why.
  await app.edit([{ op: 'removeLayer', layer: 'u' }], { author: 'user', label: 'x', revision: 'latest' })
  await expect(app.answer(old, true)).rejects.toThrow(/no layer "u"/)
  expect(app.request?.id).toBe(old)
  await app.undo()
  await app.answer(old, true)
  expect([app.request, layerOf(app.project, 't').size, layerOf(app.project, 'u').size, layerOf(app.project, 't').yours]).toEqual([null, 80, 30, ['size']])
  expect(app.log.at(-1)).toMatchObject({ by: 'claude', label: 'Bigger' })
  await expect(app.answer(old, true)).rejects.toThrow(/no longer/)
})
test('Allow asks again when you changed more since then', async () => {
  const { dir, app, other } = await shared(), mine = (...c: Command[]) => app.edit(c, { author: 'user', label: 'Mine', revision: 'latest' })
  await mine(put('t', { size: 50 }))
  await expect(other.edit([put('t', { size: 80, moves: [] }), put('u', { size: 30 })], { author: 'claude', label: 'Bigger', revision: 'latest' })).rejects.toThrow(EditRefused)
  await app.refresh()
  const old = app.request!.id
  await mine(put('t', { size: 55, moves: [{ id: 'w', move: 'wave' }] }), put('u', { size: 45 }))
  await app.answer(old, true)
  const now = await openProject(dir)
  expect([layerOf(now, 't').size, layerOf(now, 't').moves.length, layerOf(now, 'u').size]).toEqual([55, 1, 45])
  expect(app.request).toMatchObject({ label: 'Bigger', again: true })
  expect(app.request!.id).not.toBe(old)
  expect(app.request!.clashes.map((c) => [c.id, c.path, c.from]).sort()).toEqual([['t', 'moves.w', expect.anything()], ['t', 'size', 55], ['u', 'size', 45]])
  await app.answer(app.request!.id, true)
  expect([layerOf(app.project, 't').size, layerOf(app.project, 't').moves, layerOf(app.project, 'u').size, app.request]).toEqual([80, [], 30, null])
})
test('a change to something locked is refused without asking you', async () => {
  const { app, other } = await shared()
  await app.edit([put('t', { locked: true })], { author: 'user', label: 'Lock', revision: 'latest' })
  await expect(other.edit([{ op: 'setScene', scene: 's', set: { duration: 1 } }], { author: 'claude', label: 'x', revision: 'latest' })).rejects.toThrow(/locked/)
  await app.refresh()
  expect(app.request).toBeNull()
})
test('old projects open, and their moves keep their times', async () => {
  const dir = await temp()
  const old = JSON.parse(JSON.stringify(applyCommands(two, [put('t', { moves: [{ id: 'm', move: 'blurIn', at: 0.5 }] })])))
  for (const s of old.scenes) for (const x of [s, ...s.layers]) for (const k of ['hidden', 'yours', ...(x === s ? ['locked'] : [])]) delete x[k]
  await writeFile(join(dir, 'project.json'), JSON.stringify(old))
  const q = (await Session.open(dir)).project
  expect(layerOf(q, 't')).toMatchObject({ hidden: false, yours: [], moves: [{ at: 0.5 }] })
  expect(q.scenes[0]).toMatchObject({ locked: false, yours: [] })
  expect(layerOf(applyCommands(q, [put('t', { moves: [{ id: 'm', move: 'blurIn', at: -0.5 }] })]), 't').moves[0]!.at).toBe(-0.5)
})
test('the log keeps the entries whose version still exists, and survives a damaged line', async () => {
  const { dir, app } = await shared()
  await writeFile(join(dir, 'history', 'log.jsonl'), 'nonsense\n')
  for (let i = 0; i < 55; i++) await app.edit([put('t', { size: 10 + i })], { author: 'user', label: `n${i}`, revision: 'latest' })
  const s = await Session.open(dir)
  expect([s.log.length, s.log.at(-1)!.label, s.log[0]!.label]).toEqual([50, 'n54', 'n5'])
})
