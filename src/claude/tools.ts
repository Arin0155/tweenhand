import { access, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { z } from 'zod'
import { type CatalogEntry, entries, findMove, searchCatalog } from '../catalog/index.ts'
import { applyCommands, type Command, CommandError } from '../document/commands.ts'
import { FONT_FOLDERS, FONTS, importAsset, openDrawing, PICTURES } from '../document/assets.ts'
import { prepareAll } from '../document/recordings.ts'
import { allLayers, allScenes, OVERLAY, type Layer, newProject, type Project, type Scene } from '../document/schema.ts'
import { assetPath, createProject, Session } from '../document/store.ts'
import { svgCommands } from '../document/svg.ts'
import { EFFECT_ID, effectsFor, loadProjectEffects, parseEffectFile } from '../engine/effects.ts'
import { convertMove } from '../engine/convert.ts'
import { testEffect } from '../engine/effect-test.ts'
import { layerBox } from '../engine/render.ts'
import type { Engine } from '../engine/skia.ts'
import { FORMATS, formatOf, GIF_RATES } from '../export/format.ts'
import { soundFiles } from '../export/sound.ts'
import { exportVideo } from '../export/export.ts'
import { brokenUses } from '../engine/broken.ts'
import { reviewProject } from './check.ts'
import { look } from './look.ts'

export type Part = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
export type Context = { signal?: AbortSignal; progress?(done: number, total: number): void }
export type Tool = { description: string; input: z.ZodRawShape; readOnly: boolean; run(e: Engine, args: never, ctx: Context): Promise<Part[]> }

const say = (text: string): Part[] => [{ type: 'text', text }]
const tool = <S extends z.ZodRawShape>(t: { description: string; input: S; readOnly?: boolean; run(e: Engine, args: z.infer<z.ZodObject<S>>, ctx: Context): Promise<Part[]> }): Tool =>
  ({ readOnly: false, ...t }) as unknown as Tool

const dir = z.string().refine(isAbsolute, 'use a full path starting with /').describe('Full path of the project folder')
const bag = z.record(z.string(), z.unknown())
const Commands = z.array(z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('setProject'), set: bag }),
  z.strictObject({ op: z.literal('addScene'), scene: bag, index: z.int().min(0).optional() }),
  z.strictObject({ op: z.literal('setScene'), scene: z.string(), set: bag }),
  z.strictObject({ op: z.literal('removeScene'), scene: z.string() }),
  z.strictObject({ op: z.literal('moveScene'), scene: z.string(), index: z.int().min(0) }),
  z.strictObject({ op: z.literal('addLayer'), scene: z.string(), layer: bag, index: z.int().min(0).optional().describe('0 is the back. Left out: in front of everything') }),
  z.strictObject({ op: z.literal('setLayer'), layer: z.string(), set: bag }),
  z.strictObject({ op: z.literal('moveLayer'), layer: z.string(), index: z.int().min(0) }),
  z.strictObject({ op: z.literal('removeLayer'), layer: z.string() }),
])).min(1).max(500)

/** One session per project, so edits sent at the same time wait for each other. */
const sessions = new Map<string, Promise<Session>>()
async function open(folder: string): Promise<Session> {
  const key = resolve(folder)
  let s = sessions.get(key)
  if (!s) {
    sessions.set(key, (s = Session.open(key)))
    s.catch(() => sessions.delete(key))
  }
  const session = await s
  await session.refresh()
  return session
}

function checkFonts(folder: string, p: Project) {
  for (const [name, file] of Object.entries(p.fonts)) {
    if (!isAbsolute(file)) assetPath(folder, file)
    else if (!FONT_FOLDERS.some((f) => resolve(file).startsWith(f + sep))) throw new Error(`font "${name}": use a file from the project or from ${FONT_FOLDERS.join(', ')}`)
  }
}

/** Applies commands one at a time so that a bad setting is blamed on the command that brought it in. */
function rehearse(e: Engine, folder: string, p: Project, commands: Command[]) {
  let known = new Set(brokenUses(e, folder, p).map((b) => b.problem))
  commands.forEach((c, i) => {
    try {
      p = applyCommands(p, [c], { by: 'claude' })
      if (c.op === 'setProject' && c.set.fonts) checkFonts(folder, p)
    } catch (err) {
      throw new CommandError(i, err instanceof CommandError ? err.reason : (err as Error).message)
    }
    const broken = brokenUses(e, folder, p), fresh = broken.find((b) => !known.has(b.problem))
    if (fresh) throw new CommandError(i, `${fresh.problem} (${fresh.suggestion})`)
    known = new Set(broken.map((b) => b.problem))
  })
}

const sec = (n: number) => n.toFixed(2)
const yours = (x: { yours: string[] }) => x.yours.length > 0 && `yours: ${x.yours.map((m) => (m === '*' ? 'everything' : m.replace(/^transform\./, ''))).join(', ')}`
const marks = (x: Layer | Scene) => [x.locked && 'LOCKED by the user', yours(x)]
/** A move with its times, and the layer it goes by. */
const moveLine = (m: Layer['moves'][number]) => {
  const other = findMove(m.move)?.params.filter((x) => x.type === 'layer').map((x) => m.params[x.name]).filter(Boolean)
  return `${m.move}${other?.length ? `${m.move === 'zoomTo' ? '' : ' to'} ${other.join(', ')}` : ''}${m.params.back ? ' back' : ''}${m.params.direction === 'out' ? ' out' : ''} ${sec(m.at)}+${sec(m.duration)}`
}
/** What a scene has besides its layers. */
function sceneExtras(p: Project, s: Scene): string[] {
  const x = s.transition, next = p.scenes[p.scenes.indexOf(s) + 1], ph = s.physics
  return [
    ...(s.camera.moves.length ? [`camera: ${s.camera.moves.map(moveLine).join(', ')}`] : []),
    ...(ph ? [`physics from ${sec(ph.at)} s for ${sec(ph.duration)} s, ${ph.walls === 'none' ? 'no floor' : ph.walls === 'box' ? 'floor and walls' : 'floor'}${ph.bursts.length ? `, ${ph.bursts.length} burst${ph.bursts.length > 1 ? 's' : ''} at ${ph.bursts.map((b) => sec(b.at)).join(', ')} s` : ''}`] : []),
    ...(x && next ? [`${x.type} ${sec(x.duration)} s into ${next.id}${x.pairs.length ? ` (${x.pairs.map((y) => `${y.from} becomes ${y.to}`).join(', ')})` : ''}`] : []),
  ]
}
function layerLine(e: Engine, s: Session, l: Layer, scene: Scene): string {
  const box = l.type === 'group' || l.type === 'adjustment' ? null : layerBox(e, s.dir, s.project, scene, l, (l.start + l.end) / 2)?.map(Math.round)
  const what = l.type === 'text' ? `text ${JSON.stringify(l.text)} ${l.font} ${typeof l.size === 'number' ? l.size : 'animated'}px`
    : l.type === 'image' ? `image ${l.asset}` : l.type === 'recording' ? `recording ${l.asset} from ${sec(l.from)} s${l.speed === 1 ? '' : ` at speed ${l.speed}`}` : l.type === 'shape' ? `shape ${l.shape}` : l.type === 'particles' ? `particles ${l.shape}, ${l.mode === 'burst' ? `a burst of ${l.amount}` : `${l.amount} a second`}` : l.type === 'adjustment' ? 'adjustment of everything under it' : `group of ${scene.layers.filter((x) => x.parent === l.id).length}`
  const more = [
    box && `box ${box[0]},${box[1]} to ${box[2]},${box[3]}`, l.parent && `in ${l.parent}`, l.moves.length && `moves: ${l.moves.map(moveLine).join(', ')}`, l.type === 'text' && l.letters.length && 'letters animated one by one', l.type === 'text' && l.along && 'on a path', l.body && `body: ${l.body.type} ${l.body.shape}`, l.behind && 'behind the scenes',
    l.effects.length && `effects: ${l.effects.map((x) => x.effect).join(', ')}`, l.masks.length && `${l.masks.length} masks`, l.matte && `matte: ${l.matte.layer}`,
    l.blend !== 'normal' && l.blend, l.is3D && '3D', !l.motionBlur && 'no motion blur', l.hidden && 'hidden', ...marks(l),
  ].filter(Boolean)
  return `  ${l.id} (${l.name}) ${what} | ${sec(l.start)}-${sec(l.end)} s${more.map((x) => ` | ${x}`).join('')}`
}
function outline(e: Engine, s: Session): string {
  const p = s.project
  let at = 0
  return [
    `${p.name}: ${p.width}x${p.height}, ${p.fps} fps, revision ${s.revision}`,
    `fonts: ${['System', ...Object.keys(p.fonts)].join(', ')}${p.brand.colors.length ? ` | brand colours: ${p.brand.colors.join(', ')}` : ''}`,
    ...[...(p.audio.music ? [['music', p.audio.music] as const] : []), ...p.audio.sounds.map((x) => ['sound', x] as const)].map(([kind, x]) => `${kind} ${x.id} ${x.asset} at project time ${sec(x.at)} s, from ${sec(x.from)} s in the file${x.duration ? ` for ${sec(x.duration)} s` : ''}, volume ${x.volume}${yours(x) ? ` | ${yours(x)}` : ''}`),
    ...(p.markers.length ? [`markers: ${p.markers.toSorted((a, b) => a.t - b.t).map((m) => `${m.name || m.id} ${sec(m.t)} s${yours(m) ? ` (${yours(m)})` : ''}`).join(', ')}`] : []),
    ...(s.request ? [`waiting for the user to allow or refuse: ${JSON.stringify(s.request.label)}`] : []),
    ...(p.scenes.length ? [] : ['no scenes yet']),
    ...(p.overlay.layers.length ? [`scene ${OVERLAY}: the layers across all scenes, project time 0.00-${sec(p.overlay.duration)} s:`, ...p.overlay.layers.map((l) => layerLine(e, s, l, p.overlay))] : []),
    ...p.scenes.flatMap((x) => {
      const from = at
      at += x.duration
      return [`scene ${x.id}${x.name ? ` (${x.name})` : ''}: project time ${sec(from)}-${sec(at)} s${[...sceneExtras(p, x), ...marks(x).filter(Boolean)].map((m) => ` | ${m}`).join('')}. Layers from back to front, times from the scene start, boxes halfway through each layer:`, ...x.layers.map((l) => layerLine(e, s, l, x))]
    }),
  ].join('\n')
}

/** What a move works on decides where it goes. */
const kindOf = ({ kind, id }: CatalogEntry) => { const m = kind === 'move' ? findMove(id) : null; return !m ? kind : 'for' in m ? (m.for === 'camera' ? 'move for the camera' : m.children ? 'move for groups' : 'move for layers') : 'move for letters' }
const describe = (c: CatalogEntry) => `${kindOf(c)} ${c.id}: ${c.description} [${c.tags.join(', ')}]`
const explain = (c: CatalogEntry) => [describe(c), 'Settings:', ...c.params.map((p) =>
  `  ${p.name} (${p.type}${p.choices ? `: ${p.choices.join(' | ')}` : p.min !== undefined ? ` ${p.min} to ${p.max}` : ''}) = ${JSON.stringify(p.default)}. ${p.label}`)].join('\n')

const GUIDE = join(import.meta.dirname, 'guide')
/** Gives the same number on the graphics chip and on the processor. */
const RANDOM = 'float random(float2 p) { float3 q = fract(p.xyx * float3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }'

export const tools: Record<string, Tool> = {
  guide: tool({
    description: 'How to work with this app and make good motion. Read it without a topic first; then the topics it lists.',
    input: { topic: z.string().optional() }, readOnly: true,
    async run(_e, a) {
      const topics = (await readdir(GUIDE)).map((f) => f.replace('.md', '')).filter((t) => t !== 'index').sort()
      if (a.topic !== undefined && !topics.includes(a.topic)) throw new Error(`no topic "${a.topic}". Topics: ${topics.join(', ')}`)
      return say(await readFile(join(GUIDE, `${a.topic ?? 'index'}.md`), 'utf8'))
    },
  }),
  catalog: tool({
    description: 'Find moves for text, layers and the camera, effects, and transitions between scenes, by words such as "bounce", "click" or "light", or pass id for every setting of one. Pass dir to include the project\'s own effects.',
    input: { query: z.string().optional(), id: z.string().optional(), dir: dir.optional() }, readOnly: true,
    async run(e, a) {
      const list = entries(a.dir ? effectsFor(e, a.dir) : undefined)
      if (a.id === undefined) return say(searchCatalog(a.query ?? '', list).map(describe).join('\n') || `nothing matches "${a.query}". Leave query out to see everything`)
      const hit = list.filter((c) => c.id === a.id)
      if (!hit.length) throw new Error(`no move, effect or transition "${a.id}". There are: ${list.map((c) => c.id).join(', ')}`)
      return say(hit.map(explain).join('\n\n'))
    },
  }),
  new_project: tool({
    description: 'Create a project in a new or empty folder.',
    input: { dir, name: z.string().min(1), width: z.int(), height: z.int(), fps: z.number().describe('24, 30 or 60') },
    async run(e, a) {
      const p = newProject({ name: a.name, width: a.width, height: a.height, fps: a.fps })
      await createProject(a.dir, p)
      return say(outline(e, await open(a.dir)))
    },
  }),
  read_project: tool({
    description: 'Outline of a project with its revision, or every value of the layers you name.',
    input: { dir, layers: z.array(z.string()).optional() }, readOnly: true,
    async run(e, a) {
      const s = await open(a.dir)
      if (!a.layers) return say(outline(e, s))
      const all = allLayers(s.project)
      const found = a.layers.map((id) => all.find((l) => l.id === id) ?? fail(`no layer "${id}". Layers: ${all.map((l) => l.id).join(', ')}`))
      return say(`revision ${s.revision}\n${JSON.stringify(found, null, 1)}`)
    },
  }),
  edit: tool({
    description: 'Change a project with a list of commands: all of them are applied, or none. In "set", objects merge and animated values are replaced whole. Change one item of a list (moves, effects, masks) by its id, as in {"moves": {"in": {"at": 0.4}}}, or add one with {"moves": {"new": {"id": "new", "move": "wave"}}}; a list in [] replaces all of it, also what the user added. Transitions, physics and camera moves are set on the scene; layers across all scenes go into scene "overlay"; sound and markers are set with setProject, as in {"markers": {"drop": {"id": "drop", "t": 3, "name": "Drop"}}}. Read guide topics "scenes", "physics" and "sound".',
    input: { dir, revision: z.int().describe('The revision you last read'), label: z.string().min(1).describe('A few words for the undo list'), reason: z.string().optional().describe('Why, in one sentence. The user reads it if the edit touches something they set by hand'), commands: Commands },
    async run(e, a) {
      const s = await open(a.dir), commands = a.commands as Command[]
      if (a.revision === s.revision) rehearse(e, s.dir, s.project, commands)
      await s.edit(commands, { author: 'claude', label: a.label, revision: a.revision, reason: a.reason })
      return say(`saved as revision ${s.revision}`)
    },
  }),
  convert: tool({
    description: 'Turn one move into keyframes that look the same: on the letters of a text, or on the layer (for a group with "each": "children", on its layers). For changes that the settings of the move do not reach. The move is gone afterwards.',
    input: { dir, revision: z.int().describe('The revision you last read'), layer: z.string(), move: z.string().describe('The id of the move on that layer') },
    async run(e, a) {
      const s = await open(a.dir)
      if (a.revision !== s.revision) await s.edit([], { author: 'claude', label: 'Convert', revision: a.revision })
      const made = convertMove(e, s.dir, s.project, a.layer, a.move)
      if (!Array.isArray(made)) return say(`not converted: ${made.refused}`)
      await s.edit(made, { author: 'claude', label: 'Convert to keyframes', revision: a.revision })
      return say(`saved as revision ${s.revision}`)
    },
  }),
  look: tool({
    description: 'See frames: give times, or from, to and count for one labelled sheet. crop takes a layer-style box (x, y is its centre, from the frame centre) to look closer. blur shows motion blur and is slower.',
    input: {
      dir, times: z.array(z.number().min(0)).min(1).max(24).optional(), from: z.number().min(0).optional(), to: z.number().min(0).optional(), count: z.int().min(2).max(24).optional(),
      crop: z.strictObject({ x: z.number(), y: z.number(), width: z.number().min(8), height: z.number().min(8) }).optional(), blur: z.boolean().optional(),
    }, readOnly: true,
    async run(e, a, ctx) {
      const { project: p } = await open(a.dir)
      let times = a.times
      if (!times) {
        const { from, to, count } = a
        if (from === undefined || to === undefined || count === undefined) throw new Error('give times, or from, to and count')
        times = Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1))
      }
      await prepareAll(resolve(a.dir), p, { signal: ctx.signal })
      const seen = look(e, resolve(a.dir), p, times, { crop: a.crop, blur: a.blur ?? false })
      return [{ type: 'image', data: Buffer.from(seen.jpeg).toString('base64'), mimeType: 'image/jpeg' }, ...say(`${seen.times.length} frame${seen.times.length > 1 ? 's' : ''} at ${seen.times.map(sec).join(', ')} s`)]
    },
  }),
  check: tool({
    description: 'Automatic review: unreadable, hidden, cut-off or overlapping text, missing files, dead time, repetition, moves and transitions without enough time, recordings and sounds that end too soon or too late, markers that nothing happens at. Run it before showing work. It cannot judge taste; look can.',
    input: { dir }, readOnly: true,
    async run(e, a, ctx) {
      const s = await open(a.dir)
      await prepareAll(s.dir, s.project, { signal: ctx.signal })
      const sounds = new Map([...(await soundFiles(s.dir, s.project))].map(([asset, x]) => [asset, x?.seconds ?? 0]))
      const found = reviewProject(e, s.dir, s.project, sounds)
      return say(found.map((f) => `${f.level} at ${sec(f.time)} s${f.layer ? ` [${f.layer}]` : ''} (${f.rule}): ${f.problem}. ${f.suggestion}`).join('\n') || 'nothing found')
    },
  }),
  write_effect: tool({
    description: 'Write or replace a custom effect in Skia shader language (SkSL). It is compiled and timed first; a failing one changes nothing. Read guide topic "effects".',
    input: {
      dir, id: z.string().regex(EFFECT_ID, 'start with a small letter; letters and digits only'), name: z.string().min(1), description: z.string().optional(),
      params: z.array(z.strictObject({ name: z.string(), label: z.string(), type: z.enum(['number', 'color']), default: z.union([z.number(), z.string()]), min: z.number().optional(), max: z.number().optional() })),
      reach: z.number().optional().describe('How many pixels beyond the picture it can draw. 0 for pure colour changes. Much faster when given'), sksl: z.string().max(50_000),
    },
    async run(e, a) {
      const s = await open(a.dir)
      if (/fract\s*\(\s*sin\s*\(/.test(a.sksl)) throw new Error(`error in the effect: random numbers from fract(sin(…)) come out different on the graphics chip and the processor, so the app would show another picture than you see. Use this instead: ${RANDOM}`)
      const file = parseEffectFile({ name: a.name, description: a.description, params: a.params, reach: a.reach })
      const { reach: _, ...rest } = file, verdict = await testEffect({ id: a.id, ...rest, sksl: a.sksl })
      if (!verdict.ok) throw new Error(`error in the effect: ${verdict.message}`)
      const folder = join(s.dir, 'effects')
      await mkdir(folder, { recursive: true })
      for (const [ext, text] of [['sksl', a.sksl], ['json', JSON.stringify(file, null, 2)]] as const) {
        await writeFile(join(folder, `${a.id}.${ext}.tmp`), text)
        await rename(join(folder, `${a.id}.${ext}.tmp`), join(folder, `${a.id}.${ext}`))
      }
      const bad = loadProjectEffects(e, s.dir).errors.find((x) => x.id === a.id)
      if (bad) throw new Error(`error in the effect: ${bad.message}`)
      return say(`effect "${a.id}" is ready to use`)
    },
  }),
  import_asset: tool({
    description: 'Copy a picture (png, jpg, webp), a drawing (svg), a screen recording (mov, mp4, m4v, webm), a sound (wav, mp3, m4a) or a font (ttf, otf) into the project and get the path to use. The shapes of an svg go into `scene` as one group that you can edit and animate.',
    input: { dir, file: z.string().refine(isAbsolute, 'use a full path starting with /'), scene: z.string().optional().describe('For an svg: the scene that gets its shapes') },
    async run(e, a) {
      const s = await open(a.dir), svg = /\.svg$/i.test(a.file)
      if (svg && !allScenes(s.project).some((x) => x.id === a.scene)) throw new Error(`an svg needs a scene for its shapes. Scenes: ${allScenes(s.project).map((x) => x.id).join(', ')}`)
      const { path, kind, width, height, seconds, leftOut } = await importAsset(e, s.dir, a.file)
      if (kind === 'drawing') {
        const name = path.split('/').at(-1)!.replace(/\.svg$/i, ''), { commands, id } = svgCommands(s.project, a.scene!, await openDrawing(e, assetPath(s.dir, path)), name)
        await s.edit(commands, { author: 'claude', label: `Add ${name}`, revision: s.revision })
        return say(`${path} (${width} x ${height} px): group "${id}" with ${commands.length - 1} shapes in scene ${a.scene}, revision ${s.revision}${leftOut!.length ? `. Left out: ${leftOut!.join(', ')}` : ''}`)
      }
      if (kind === 'sound') return say(`${path} (${sec(seconds!)} s). Play it with setProject, in audio: as the music, or as one of the sounds`)
      if (kind === 'recording') return say(`${path} (${width} x ${height} px, ${sec(seconds!)} s). Show it with a layer of type "recording"`)
      return say(kind === 'picture' ? `${path} (${width} x ${height} px)` : `${path}. Name it with setProject, for example {"fonts": {"Title": "${path}"}}`)
    },
  }),
  export: tool({
    description: 'Render the finished video with motion blur. The ending of the name decides: .mp4 to publish, .mov (ProRes 4444) for editing, .gif (loops, no sound), .png for one picture. Never replaces a file. It draws without the graphics chip: seconds for a picture, minutes for a simple video, over an hour for a rich one (glass, grain or focus blur in full frame). For those, ask the user to press Export in the app, which is many times faster.',
    input: { dir, out: z.string().refine((f) => isAbsolute(f) && formatOf(f) !== null, `use a full path ending in ${FORMATS.map((f) => `.${f}`).join(', ')}`), transparent: z.boolean().optional().describe('mov and png: see-through where no layer is, without scene backgrounds'), width: z.int().min(16).optional().describe('gif: 960 when left out'), fps: z.literal(GIF_RATES).optional().describe('gif: 15 when left out'), at: z.number().min(0).optional().describe('png: project time in seconds') },
    async run(_e, a, ctx) {
      const s = await open(a.dir)
      await access(dirname(a.out)).catch(() => fail(`no folder ${dirname(a.out)}`))
      const r = await exportVideo(s.dir, a.out, { signal: ctx.signal, onProgress: ctx.progress, clear: a.transparent, at: a.at, gif: { width: a.width ?? 960, fps: a.fps ?? 15 } })
      return say(`${r.path}: ${r.frames === 1 ? 'one frame' : `${r.frames} frames, ${sec(r.seconds)} s`}`)
    },
  }),
}
function fail(message: string): never {
  throw new Error(message)
}
