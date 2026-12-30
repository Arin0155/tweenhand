import { useContext } from 'react'
import type { Command } from '../../../document/commands.ts'
import { allScenes, type Layer, type Scene } from '../../../document/schema.ts'
import { in3D } from '../../../engine/camera.ts'
import { chain } from '../../../engine/motion.ts'
import { Choice, Num, NumAt, Section, Switch } from '../fields.tsx'
import { IconButton } from '../icons.tsx'
import { newId } from '../library/give.ts'
import { command, list, ownTime, type Setting, TargetContext, useSetting } from '../setting.ts'
import { attempt, change, get, project, select, set, useApp } from '../state.ts'
import { convertOf } from '../worker.ts'

/** A wall that stands at the edge of the frame until it is moved. */
function Wall({ path, edge, label }: { path: string; edge: number; label: string }) {
  const s = useSetting(path, { unit: 'px' }), at = (s.value ?? edge) as number
  return <Num s={{ ...s, value: at, values: [at] }} label={label} keys={false} />
}

/** What falls in a scene, where it stops, and what pushes it. */
export function ScenePhysics({ scene }: { scene: Scene }) {
  const target = useContext(TargetContext), { p } = target, s = useSetting('physics'), walls = useSetting('physics.walls'), shown = useApp((x) => x.forces), x = scene.physics
  const put = (bursts: object[], label: string) => void change([command('scene', scene, { physics: { bursts } })], label)
  const burst = () => {
    const at = Number(Math.min(scene.duration, Math.max(0, ownTime(target, scene))).toFixed(4))
    put([...x!.bursts, { id: newId(x!.bursts, 'burst'), at }], 'Add a burst')
    set({ forces: true })
  }
  return (
    <Section title="Physics">
      <Switch s={s} label="On" on={x !== null} set={(on) => void s.write(on ? {} : null)} />
      {!x && <p className="hint">Lets layers and letters fall, bounce and push each other. Then make a layer loose in its own settings.</p>}
      {x && (
        <>
          <button type="button" className="tb" aria-pressed={shown} onClick={() => set({ forces: !shown })}>{shown ? 'Hide the floor and the walls' : 'Show the floor and the walls'}</button>
          <div className="pair"><NumAt path="physics.at" label="Start" min={0} step={0.01} keys={false} /><NumAt path="physics.duration" label="Length" min={0.05} max={20} step={0.1} keys={false} /></div>
          <div className="pair"><NumAt path="physics.gravityX" step={10} keys={false} /><NumAt path="physics.gravityY" step={10} keys={false} /></div>
          <Choice s={walls} options={[['none', 'None'], ['floor', 'Floor'], ['box', 'Box']]} />
          {x.walls !== 'none' && <Wall path="physics.floor" edge={p.height / 2} label="Floor" />}
          {x.walls === 'box' && <div className="pair"><Wall path="physics.left" edge={-p.width / 2} label="Left" /><Wall path="physics.right" edge={p.width / 2} label="Right" /></div>}
          {x.bursts.map((b, i) => {
            const at = `physics.bursts.${b.id}`, name = `Burst ${i + 1}`
            return (
              <div className="use" key={b.id}>
                <div className="uh"><strong>{name}</strong><span className="acts"><IconButton icon="minus" tip={`Remove burst ${i + 1}`} onClick={() => put(x.bursts.filter((y) => y !== b), 'Remove a burst')} /></span></div>
                <NumAt path={`${at}.at`} name={`${name} time`} label="Time" min={0} step={0.01} keys={false} />
                <div className="pair"><NumAt path={`${at}.x`} name={`${name} X`} label="X" keys={false} /><NumAt path={`${at}.y`} name={`${name} Y`} label="Y" keys={false} /></div>
                <div className="pair"><NumAt path={`${at}.force`} name={`${name} force`} label="Force" step={10} keys={false} /><NumAt path={`${at}.radius`} name={`${name} reach`} label="Reach" min={1} keys={false} /></div>
              </div>
            )
          })}
          <button type="button" className="link" title="Pushes everything near it away, once" onClick={burst}>Add a burst</button>
        </>
      )}
    </Section>
  )
}

const convert = (l: Layer) => attempt(async () => {
  const name = `“${l.name || l.id}”`, made = await convertOf(project()!, l.id, null)
  if ('refused' in made) return set({ message: `${name} cannot become keyframes: ${made.refused}.` })
  await change(made, `Keyframes for the fall of ${name}`)
  set({ open: new Set([...get().open, l.id]), only: new Map([...get().only].filter(([x]) => x !== l.id)) })
})
/** How the selected layers take part in the physics of their scene. */
export function Body() {
  const { p, items: all } = useContext(TargetContext), items = all as Layer[], s = useSetting('body', { name: 'In physics' }), shape = useSetting('body.shape')
  const sceneOf = (l: Layer) => allScenes(p).find((x) => x.layers.some((y) => y.id === l.id))!, scenes = [...new Set(items.map(sceneOf))], bodies = items.map((l) => l.body), one = items.length === 1 ? items[0]! : null
  const kinds = bodies.map((b) => b?.type ?? 'none'), mixed = kinds.some((k) => k !== kinds[0]), kind = mixed ? null : kinds[0]!, deep = items.some((l) => in3D(chain(sceneOf(l), l)))
  if (deep && bodies.every((b) => !b)) return <Section title="Physics"><p className="hint">Physics works on flat layers. Turn 3D off to let this one fall or push others.</p></Section>
  const write = (v: unknown) => {
    const commands: Command[] = items.map((l) => command('layer', l, { body: v === 'none' ? null : { type: v } }))
    // Nothing would happen in a scene without physics.
    if (v !== 'none') commands.push(...scenes.filter((x) => !x.physics).map((x) => command('scene', x, { physics: {} })))
    void change(commands, v === 'none' ? `Take ${list(items)} out of physics` : `Make ${list(items)} ${v}`)
    return null
  }
  const role: Setting = { ...s, value: kind, mixed, write }, off = scenes.some((x) => !x.physics)
  return (
    <Section title="Physics">
      <Choice s={role} options={[['none', 'Takes no part'], ['loose', 'Loose'], ['fixed', 'Fixed']]} />
      {kind === 'none' && <p className="hint">A loose layer falls, bounces and is pushed. A fixed one stays on its way and pushes the others.</p>}
      {off && kind !== 'none' && <button type="button" className="link" onClick={() => void change(scenes.filter((x) => !x.physics).map((x) => command('scene', x, { physics: {} })), 'Turn physics on')}>Physics is off in this scene. Turn it on</button>}
      {bodies.every(Boolean) && (
        <>
          <Choice s={shape} options={[['box', 'Box'], ['circle', 'Circle'], ...(items.every((l) => l.type === 'text') ? [['letters', 'Single letters'] as [string, string]] : [])]} />
          <div className="pair"><NumAt path="body.bounce" min={0} max={1} keys={false} /><NumAt path="body.friction" min={0} max={5} keys={false} /></div>
          {kind === 'loose' && (
            <>
              <div className="pair"><NumAt path="body.pushX" tip="Speed at the start, in pixels a second" step={10} keys={false} /><NumAt path="body.pushY" tip="Speed at the start, in pixels a second" step={10} keys={false} /></div>
              <div className="pair"><NumAt path="body.spin" tip="Turning at the start, in degrees a second" keys={false} /><NumAt path="body.weight" min={0.01} max={1000} step={0.1} keys={false} /></div>
              <div className="pair"><NumAt path="body.spring" tip="Pulls it back to where its keyframes have it. Then it feels no gravity" min={0} max={5000} step={10} keys={false} />{items.every((l) => l.body!.spring > 0) && <NumAt path="body.damping" min={0} max={500} keys={false} />}</div>
            </>
          )}
          <NumAt path="body.attract" tip="Pulls loose layers towards it. Below 0 it pushes them away" step={100} keys={false} />
          {!off && scenes.length === 1 && <button type="button" className="link" onClick={() => (select([]), set({ forces: true }))}>Show the floor and the walls</button>}
          {one && kind === 'loose' && !off && <button type="button" className="tb" title="Puts keyframes in the place of its fall, so that you can change them" onClick={() => convert(one)}>Convert to keyframes</button>}
        </>
      )}
    </Section>
  )
}
