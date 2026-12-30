import { reletter } from './letters.ts'
import { allScenes, OVERLAY, parseProject, type Layer, type Project, type Scene } from './schema.ts'

export type Command =
  | { op: 'setProject'; set: Partial<Pick<Project, 'name' | 'width' | 'height' | 'fps' | 'fonts' | 'brand' | 'seed'>> & { audio?: object; markers?: object } }
  | { op: 'addScene'; scene: unknown; index?: number }
  | { op: 'setScene'; scene: string; set: object }
  | { op: 'removeScene'; scene: string }
  | { op: 'moveScene'; scene: string; index: number }
  | { op: 'addLayer'; scene: string; layer: unknown; index?: number }
  | { op: 'setLayer'; layer: string; set: object }
  | { op: 'moveLayer'; layer: string; index: number }
  | { op: 'removeLayer'; layer: string }
export type Author = 'claude' | 'user'

export class CommandError extends Error {
  index: number
  reason: string
  constructor(index: number, reason: string) {
    super(`command ${index}: ${reason}`)
    this.index = index
    this.reason = reason
  }
}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Objects merge; arrays, animated values and fills of another kind are replaced whole. An object given for a list changes its items by id; one that brings its own id is added. */
function merge(old: unknown, set: unknown): unknown {
  if (Array.isArray(old) && isPlain(set)) {
    const has = (id: string) => old.some((x) => x.id === id), added = Object.entries(set).filter(([id]) => !has(id))
    for (const [id, x] of added) if (!isPlain(x) || x.id !== id) fail(`there is no "${id}" in this list`)
    return [...old.map((x) => (isPlain(x) && Object.hasOwn(set, x.id as string) ? merge(x, set[x.id as string]) : x)), ...added.map(([, x]) => x)]
  }
  if (!isPlain(old) || !isPlain(set) || Object.hasOwn(set, 'keys') || Object.hasOwn(old, 'keys') || 'bezier' in set || isPlain(set.spring) || ('kind' in set && set.kind !== old.kind)) return set
  const out: Record<string, unknown> = { ...old }
  for (const [k, v] of Object.entries(set)) out[k] = merge(old[k], v)
  return out
}

const insert = <T>(list: T[], item: T, index = list.length) => [...list.slice(0, index), item, ...list.slice(index)]
const forbid = (set: object, keys: string[]) => {
  const bad = keys.find((k) => k in set)
  if (bad) throw new Error(`"${bad}" cannot be changed here`)
}

function applyOne(p: Project, c: Command, by: Author): unknown {
  const open = (s: Scene) => (by === 'claude' && s.locked ? fail(`scene "${s.id}" is locked by the user`) : s)
  const findScene = (id: string): Scene => open(allScenes(p).find((s) => s.id === id) ?? fail(`no scene "${id}". Scenes: ${allScenes(p).map((s) => s.id).join(', ')}`))
  const sceneOf = (id: string): Scene => open(allScenes(p).find((s) => s.layers.some((l) => l.id === id)) ?? fail(`no layer "${id}"`))
  const bringsMarks = (x: unknown): boolean => isPlain(x) && ('yours' in x || 'locked' in x || (Array.isArray(x.layers) && x.layers.some(bringsMarks)))
  if (by === 'claude' && bringsMarks('set' in c ? c.set : 'layer' in c ? c.layer : 'scene' in c ? c.scene : null)) fail('only the user can set "yours" and "locked"; leave them out')
  const anywhere = (x: unknown): boolean => (Array.isArray(x) ? x.some(anywhere) : isPlain(x) && ('yours' in x || Object.values(x).some(anywhere)))
  if (by === 'claude' && c.op === 'setProject' && (anywhere(c.set.audio) || anywhere(c.set.markers))) fail('only the user can set "yours"; leave it out')
  const guard = (layers: Layer[]) => {
    const l = by === 'claude' && layers.find((x) => x.locked)
    if (l) fail(`layer "${l.id}" is locked by the user`)
  }
  const swap = (s: Scene, next: unknown) => (s === p.overlay ? { ...p, overlay: next } : { ...p, scenes: p.scenes.map((x) => (x === s ? next : x)) })
  if ('scene' in c && c.scene === OVERLAY && (c.op === 'removeScene' || c.op === 'moveScene' || (c.op === 'setScene' && ['duration', 'background', 'transition'].some((k) => k in c.set))))
    fail('the layers across all scenes always last as long as the video, and have no background or transition of their own')

  switch (c.op) {
    case 'setProject':
      forbid(c.set, ['version', 'scenes', 'overlay'])
      return merge(p, c.set)
    case 'addScene':
      return { ...p, scenes: insert<unknown>(p.scenes, c.scene, c.index) }
    case 'setScene': {
      forbid(c.set, ['id', 'layers'])
      const s = findScene(c.scene), to = (c.set as { transition?: unknown }).transition
      // The settings of one kind of transition mean nothing to another.
      const other = isPlain(to) && s.transition && to.type !== undefined && to.type !== s.transition.type
      const next = merge(other ? { ...s, transition: { ...s.transition, params: {} } } : s, c.set) as Scene, late = s.layers.filter((l) => l.end === s.duration && l.start >= next.duration).sort((a, b) => b.start - a.start)[0]
      if (late) fail(`“${late.name || late.id}” begins at ${Number(late.start.toFixed(2))} s, so this scene cannot end before that. Move or delete that layer first`)
      const layers = s.layers.map((l) => (l.end === s.duration ? { ...l, end: next.duration } : l))
      return swap(s, { ...next, layers })
    }
    case 'removeScene': {
      const s = findScene(c.scene)
      guard(s.layers)
      return { ...p, scenes: p.scenes.filter((x) => x !== s) }
    }
    case 'moveScene': {
      const s = findScene(c.scene)
      return { ...p, scenes: insert(p.scenes.filter((x) => x !== s), s, c.index) }
    }
    case 'addLayer': {
      const s = findScene(c.scene)
      return swap(s, { ...s, layers: insert<unknown>(s.layers, c.layer, c.index) })
    }
    case 'setLayer': {
      forbid(c.set, ['id', 'type'])
      const s = sceneOf(c.layer)
      const change = (l: Layer) => {
        guard([l])
        const next = merge(l, c.set) as Layer
        // The letters that stay keep their animation when the words change.
        return l.type === 'text' && next.type === 'text' && l.letters.length && !('letters' in c.set) && typeof next.text === 'string' ? { ...next, letters: reletter(l.text, next.text, l.letters) } : next
      }
      return swap(s, { ...s, layers: s.layers.map((l) => (l.id === c.layer ? change(l) : l)) })
    }
    case 'moveLayer': {
      const s = sceneOf(c.layer), l = s.layers.find((x) => x.id === c.layer)!
      guard([l])
      return swap(s, { ...s, layers: insert(s.layers.filter((x) => x !== l), l, c.index) })
    }
    case 'removeLayer': {
      const s = sceneOf(c.layer)
      const gone = new Set([c.layer])
      for (let before = 0; before !== gone.size; ) {
        before = gone.size
        for (const l of s.layers) if (l.parent && gone.has(l.parent)) gone.add(l.id)
      }
      guard(s.layers.filter((l) => gone.has(l.id)))
      const left = s.layers.filter((l) => !gone.has(l.id))
      const user = left.find((l) => l.matte && gone.has(l.matte.layer))
      if (user) fail(`layer "${user.matte!.layer}" is the matte of "${user.id}"; change that first`)
      return swap(s, { ...s, layers: left })
    }
    default:
      return fail(`unknown op "${(c as { op?: string }).op}"`)
  }
}
function fail(message: string): never {
  throw new Error(message)
}

export function applyCommands(p: Project, cmds: Command[], o: { by: Author } = { by: 'user' }): Project {
  const one = (cur: Project, c: Command, i: number) => {
    try {
      return parseProject(applyOne(cur, c, o.by))
    } catch (e) {
      throw new CommandError(i, (e as Error).message)
    }
  }
  let now = p
  for (let i = 0; i < cmds.length; ) {
    // Changes to layers one after another, as when many are dragged or pasted, are checked together: checking the whole project takes the most time.
    const { op } = cmds[i]!
    let end = i
    if (op === 'setLayer' || op === 'addLayer') while (cmds[end]?.op === op) end++
    let next: Project | null = null
    if (end > i + 1)
      try {
        next = parseProject(cmds.slice(i, end).reduce((cur, c) => applyOne(cur, c, o.by) as Project, now))
      } catch {} // One by one it becomes clear which command is wrong.
    now = next ?? cmds.slice(i, Math.max(end, i + 1)).reduce((cur, c, n) => one(cur, c, i + n), now)
    i = Math.max(end, i + 1)
  }
  return now
}
