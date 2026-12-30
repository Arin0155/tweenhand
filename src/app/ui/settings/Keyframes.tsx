import { useRef } from 'react'
import { EASES } from '../../../catalog/params.ts'
import { applyCommands, type Command } from '../../../document/commands.ts'
import { type Key, keyAt } from '../../../document/keys.ts'
import { settingUnit, spell } from '../../../document/labels.ts'
import { type KeyRef, mapPicked } from '../../../document/picked.ts'
import { allLayers, type Anim, type Ease, type Project } from '../../../document/schema.ts'
import { valueOf } from '../../../document/settings.ts'
import { applyEase } from '../../../engine/animate.ts'
import { countKeys, pickedLayers } from '../curves/pick.ts'
import { Num, Section } from '../fields.tsx'
import { list, made, reasonOf } from '../setting.ts'
import { change, commit, project, set, useApp } from '../state.ts'

const same = (a: Ease, b: Ease) => JSON.stringify(a) === JSON.stringify(b)
const shape = (e: Ease) => `M${Array.from({ length: 41 }, (_, i) => `${((i / 40) * 34).toFixed(1)} ${(26 - applyEase(e, i / 40, 0.6) * 22).toFixed(1)}`).join('L')}`
const SHAPES = Object.entries(EASES).map(([name, ease]) => ({ name, ease, d: shape(ease) }))

/** Time, value and easing of the selected keyframes. */
export function PickedKeys() {
  const picked = useApp((s) => s.picked), p = useApp(project)!, changing = useApp((s) => s.draft !== null), base = useRef<{ p: Project; picked: KeyRef[] }>(null)
  // While a field is dragged, everything counts from where it began.
  if (!changing || !base.current) base.current = { p, picked }
  if (!picked.length) return null
  const layers = new Map(allLayers(p).map((l) => [l.id, l])), n = countKeys(picked.length), whose = list(pickedLayers(picked))
  const keys = picked.map((r) => ({ r, l: layers.get(r.layer)!, a: valueOf(layers.get(r.layer), r.path) as Anim<number | string> })).map(({ r, l, a }) => ({ ...keyAt(a, r.t, p.fps)!, at: l.start + r.t, unit: settingUnit(r.path), last: (a as { keys: { t: number }[] }).keys.at(-1)!.t - r.t < 1e-6 }))
  const put = (label: string, make: (k: Key<number | string>, i: number) => Key<number | string>, save: boolean) => {
    const from = base.current!, commands: Command[] = mapPicked(from.p, from.picked, make)
    try {
      applyCommands(from.p, commands)
    } catch (e) {
      return reasonOf(e)
    }
    set({ draft: { commands, label: `${label} of ${n} of ${whose}` }, picked: from.picked.map((r, i) => ({ ...r, t: make({ t: r.t, v: 0, ease: 'linear' }, i).t })) })
    if (save) void commit()
    return null
  }
  const starts = picked.map((r) => layers.get(r.layer)!.start), together = keys.every((k) => Math.abs(k.at - keys[0]!.at) < 1e-4), numbers = keys.every((k) => typeof k.v === 'number' && k.unit === keys[0]!.unit)
  const time = made('Time', 's', keys.map((k) => k.at), (make, save) => put('Time', (k, i) => ({ ...k, t: Math.round((make(i) as number) * p.fps) / p.fps - starts[i]! }), save))
  const value = made('Value', keys[0]!.unit, keys.map((k) => k.v), (make, save) => put('Value', (k, i) => ({ ...k, v: make(i) as number }), save))
  const eases = keys.map((k) => k.ease), springs = eases.flatMap((e) => (typeof e === 'object' && 'spring' in e ? [e.spring] : []))
  const spring = (name: string, part: 'stiffness' | 'damping') => made(name, '', springs.map((s) => s[part]), (make, save) => put(name, (k, i) => ({ ...k, ease: { spring: { ...springs[i]!, [part]: make(i) as number } } }), save))
  const at = keys.map((k) => k.at)
  return (
    <Section title={keys.length === 1 ? 'Selected keyframe' : `${keys.length} keyframes`}>
      {!together && <p className="hint">From {Math.min(...at).toFixed(2)} to {Math.max(...at).toFixed(2)} s</p>}
      {(together || numbers) && <div className="pair">{together && <Num s={time} step={0.01} min={0} keys={false} />}{numbers && <Num s={value} keys={false} />}</div>}
      <div className="eases" role="group" aria-label="Easing to the next keyframe">
        {SHAPES.map((x) => (
          <button type="button" key={x.name} className="ease" aria-pressed={eases.every((e) => same(e, x.ease))} onClick={() => void change(mapPicked(p, picked, (k) => ({ ...k, ease: x.ease })), `Easing “${spell(x.name)}” for ${n} of ${whose}`)}>
            <svg viewBox="-3 -8 40 40" aria-hidden="true"><path d={x.d} /></svg><span>{spell(x.name)}</span>
          </button>
        ))}
      </div>
      {springs.length === keys.length && <div className="pair"><Num s={spring('Stiffness', 'stiffness')} min={1} max={5000} keys={false} /><Num s={spring('Damping', 'damping')} min={0.1} max={500} step={0.1} keys={false} /></div>}
      {keys.every((k) => k.last) && <p className="hint">{keys.length === 1 ? 'This is the last keyframe, so its easing starts to count when another one follows.' : 'These are last keyframes, so their easing starts to count when others follow.'}</p>}
    </Section>
  )
}
