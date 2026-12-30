import { createContext, useContext, useRef } from 'react'
import type { Param } from '../../catalog/types.ts'
import { checkParam } from '../../catalog/params.ts'
import { applyCommands, type Command, CommandError } from '../../document/commands.ts'
import { keyAt, setAt, toggleKey } from '../../document/keys.ts'
import { describeNumber, describePath, describeValue, settingUnit, type Unit } from '../../document/labels.ts'
import { allLayers, allScenes, type Anim, type Layer, type Marker, type Project, type Scene, sceneStart, type Sound } from '../../document/schema.ts'
import { setPath, valueOf } from '../../document/settings.ts'
import { holds } from '../../document/yours.ts'
import { isKeyed, valueAt } from '../../engine/animate.ts'
import { change, commit, draft, get, project, useApp } from './state.ts'

type Owner = Layer | Scene | Project
/** What the fields of a panel read and change, at which moment of the project. */
export type Target = { kind: 'layer' | 'scene' | 'project'; items: Owner[]; p: Project; t: number }
export const TargetContext = createContext<Target>(null!)

export const idOf = (x: Owner) => ('id' in x ? x.id : '')
export function command(kind: Target['kind'], x: Owner, set: object): Command {
  return kind === 'layer' ? { op: 'setLayer', layer: idOf(x), set } : kind === 'scene' ? { op: 'setScene', scene: idOf(x), set } : { op: 'setProject', set }
}
/** The project time as the layer or scene counts it. */
export function ownTime({ kind, p, t }: Omit<Target, 'items'>, x: Owner): number {
  if (kind === 'project') return 0
  const scene = kind === 'scene' ? (x as Scene) : allScenes(p).find((s) => s.layers.some((l) => l.id === idOf(x)))!
  return t - sceneStart(p, scene.id) - (kind === 'layer' ? (x as Layer).start : 0)
}

export type Setting = {
  name: string
  unit: Unit
  /** The value at the playhead, of the first item when they differ. */
  // biome-ignore lint: one type for every kind of setting; the fields know what they show
  value: any
  /** The value of every item at the playhead. */
  values: unknown[]
  mixed: boolean
  animated: boolean
  /** There is a keyframe at the playhead. */
  keyed: boolean
  /** You changed it by hand, so Claude has to ask. */
  mine: boolean
  /** Shows a change, and saves it when asked. Gives the reason when the value cannot be used. */
  write(v: unknown, save?: boolean): string | null
  writeEach(make: (index: number) => unknown, save: boolean): string | null
  /** Changes the stored value itself, not the one of this moment. */
  // biome-ignore lint: see value
  put(make: (raw: any, time: number, index: number) => unknown, save: boolean): string | null
  toggleKey(): void
  giveBack(): void
}
type Options = { name?: string; unit?: Unit; fallback?: unknown; param?: Param }

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
export const list = (items: Owner[]) => (items.length === 1 ? `“${items[0]!.name || idOf(items[0]!)}”` : `${items.length} layers`)
const REASONS: [RegExp, string][] = [[/Too big: expected \w+ to be <=?([\d.]+)/, 'at most $1'], [/Too small: expected \w+ to be >=([\d.]+)/, 'at least $1'], [/Too small: expected \w+ to be >([\d.]+)/, 'more than $1']]
/** Why a command was refused, in words for a person. */
export function reasonOf(e: unknown): string {
  const text = (e instanceof CommandError ? e.reason : (e as Error).message).split('\n')[0]!.replace(/^[\w.-]+: /, ''), found = REASONS.find(([r]) => r.test(text))
  return found ? `It has to be ${text.replace(found[0], found[1])}` : text
}

/** One setting of everything that is selected. With several paths they are read and written as one. */
export function useSetting(path: string | string[], o: Options = {}): Setting {
  const target = useContext(TargetContext), effects = useApp((s) => s.effects), { kind, items, p } = target, paths = [path].flat(), first = paths[0]!
  const read = (x: Owner, at: string) => {
    const raw = valueOf(x, at) as Anim<number | string> | undefined
    return raw === undefined ? (o.fallback as Anim<number | string>) : raw
  }
  const all = items.flatMap((x) => paths.map((at) => ({ x, at, raw: read(x, at), time: ownTime(target, x) })))
  const values = all.map(({ raw, time }) => (isKeyed(raw) ? valueAt(raw, time) : raw)), animated = all.some((a) => isKeyed(a.raw))
  const name = o.name ?? describePath(p, idOf(items[0]!), first, effects), unit = o.unit ?? settingUnit(first)
  const say = (v: unknown) => (typeof v === 'number' ? describeNumber(v, unit) : describeValue(first, v))

  const label = (from: unknown, next: Project) => {
    const who = kind === 'project' || /^(moves|effects)\./.test(first) ? '' : ` of ${list(items)}`, x = items[0]!, time = ownTime(target, x)
    const after = kind === 'layer' ? allLayers(next).find((l) => l.id === idOf(x)) : kind === 'scene' ? allScenes(next).find((s) => s.id === idOf(x)) : next
    const to = read(after ?? x, first), now = say(isKeyed(to) ? valueAt(to, time) : to)
    if (now === 'changed' || first === 'text') return `${name}${who}`
    return isKeyed(to) ? `${name}${who} ${now} at ${describeNumber(time, 's')}` : `${name}${who} ${all.length === 1 ? `${from} to` : 'to'} ${now}`
  }
  const put: Setting['put'] = (make, save) => {
    const commands = all.map(({ x, at, raw, time }, i) => command(kind, x, setPath(at, make(raw, time, i)))), saved = get().shared!.project
    try {
      const next = applyCommands(project()!, commands), id = idOf(items[0]!)
      const was = kind === 'layer' ? allLayers(saved).find((l) => l.id === id) : kind === 'scene' ? allScenes(saved).find((s) => s.id === id) : saved
      const from = read(was ?? items[0]!, first)
      draft(commands, label(say(isKeyed(from) ? 0 : from), next))
    } catch (e) {
      return reasonOf(e)
    }
    if (save) void commit()
    return null
  }
  const writeEach: Setting['writeEach'] = (make, save) => {
    const wrong = o.param && all.map((_, i) => checkParam(o.param!, make(i))).find((x) => x !== null)
    return wrong ? `It ${wrong}` : put((raw, time, i) => setAt(raw, time, make(i), p.fps), save)
  }
  // Sounds and markers are parts of the project that keep their own marks.
  const owners = kind === 'project' ? paths.flatMap((at) => {
    const [, base, own] = /^(audio\.music|audio\.sounds\.[^.]+|markers\.[^.]+)\.(.+)$/.exec(at) ?? [], x = base && (valueOf(p, base) as Sound | Marker | undefined)
    return x ? [{ yours: x.yours, paths: [own!], give: (yours: string[]) => command(kind, p, setPath(`${base}.yours`, yours)) }] : []
  }) : (items as (Layer | Scene)[]).map((x) => ({ yours: x.yours, paths, give: (yours: string[]) => command(kind, x, { yours }) }))
  const covers = (m: string, paths: string[]) => m !== '*' && paths.some((at) => holds(m, at) || holds(at, m))
  return {
    name, unit, value: values[0], values, mixed: values.some((v) => !same(v, values[0])), animated,
    keyed: animated && all.every((a) => keyAt(a.raw, a.time, p.fps)),
    mine: owners.some((x) => x.yours.some((m) => covers(m, x.paths))),
    write: (v, save = true) => writeEach(() => v, save), writeEach, put,
    toggleKey() {
      const on = !all.every((a) => keyAt(a.raw, a.time, p.fps))
      const commands = all.filter((a) => (keyAt(a.raw, a.time, p.fps) === undefined) === on).map(({ x, at, raw, time }) => command(kind, x, setPath(at, toggleKey(raw, time, p.fps))))
      void change(commands, `${on ? 'Add' : 'Remove'} a keyframe: ${name}`)
    },
    giveBack() {
      void change(owners.map((x) => x.give(x.yours.filter((m) => !covers(m, x.paths)))), `Let Claude change ${name.toLowerCase()}`)
    },
  }
}
/** A setting that has no path of its own. */
export const made = (name: string, unit: Unit, values: unknown[], writeEach: Setting['writeEach']): Setting =>
  ({ name, unit, value: values[0], values, mixed: values.some((v) => !same(v, values[0])), animated: false, keyed: false, mine: false, writeEach, write: (v, save = true) => writeEach(() => v, save), put: () => null, toggleKey() {}, giveBack() {} })
/** The playhead for fields: while it plays, they keep the values of the moment it began. */
export function useStill(): number {
  const now = useApp((s) => (s.playing ? null : s.t)), still = useRef(0)
  if (now !== null) still.current = now
  return still.current
}
/** A part of a setting that is stored as a whole, such as one colour of a gradient. */
export function part(s: Setting, name: string, unit: Unit, now: unknown, make: (raw: unknown, v: unknown, time: number) => unknown): Setting {
  return { ...s, name, unit, value: now, values: s.values.map(() => now), animated: false, keyed: false, mine: false, write: (v, save = true) => s.put((raw, time) => make(raw, v, time), save), writeEach: (f, save) => s.put((raw, time, i) => make(raw, f(i), time), save) }
}
