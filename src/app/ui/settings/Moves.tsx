import { useContext } from 'react'
import { allMoves, findMove, layerMoves } from '../../../catalog/index.ts'
import type { Layer, Scene } from '../../../document/schema.ts'
import { in3D } from '../../../engine/camera.ts'
import { chain } from '../../../engine/motion.ts'
import { AddMenu, Section } from '../fields.tsx'
import { addTo } from '../library/add.ts'
import { newId } from '../library/give.ts'
import { command, list, ownTime, TargetContext } from '../setting.ts'
import { attempt, change, get, project, set } from '../state.ts'
import { convertOf } from '../worker.ts'
import { byName, Use } from './Use.tsx'

const titleOf = (move: string) => findMove(move)?.name ?? move
/** Puts keyframes in the place of a move, and shows them in the timeline. */
const convert = (l: Layer, id: string, title: string) => attempt(async () => {
  const made = await convertOf(project()!, l.id, id)
  if ('refused' in made) return set({ message: `${title} cannot become keyframes: ${made.refused}.` })
  await change(made, `Keyframes for ${title} of ${list([l])}`)
  set({ open: new Set([...get().open, l.id]), only: new Map([...get().only].filter(([x]) => x !== l.id)) })
})

export function Moves({ l }: { l: Layer }) {
  const fits = [...(l.type === 'text' ? allMoves : []), ...layerMoves.filter((m) => m.for === 'layer' && (!m.children || l.type === 'group'))].toSorted(byName)
  const put = (moves: Layer['moves'], label: string) => void change([command('layer', l, { moves })], label)
  return (
    <Section title="Moves" add={<AddMenu tip="Add a move" options={fits.map((m) => [m.id, m.name])} onPick={(id) => void addTo([l], { kind: 'move', id, name: titleOf(id) })} />}>
      {l.moves.length === 0 && <p className="hint">A move animates {l.type === 'text' ? 'the letters, the words or the whole layer' : 'the layer'}. Add one with the plus.</p>}
      {l.moves.map((m, i) => {
        const title = titleOf(m.move), all = l.moves, remove = () => put(all.filter((x) => x !== m), `Remove ${title} from ${list([l])}`)
        return (
          <Use
            key={m.id} base={`moves.${m.id}`} title={title} params={findMove(m.move)?.params ?? null} mine={l.yours.includes(`moves.${m.id}`)} time={m} onRemove={remove}
            onUp={i > 0 ? () => put([...all.slice(0, i - 1), m, all[i - 1]!, ...all.slice(i + 1)], `Reorder moves of ${list([l])}`) : undefined}
            more={{
              'Convert to keyframes': () => convert(l, m.id, title),
              Duplicate: () => put([...all.slice(0, i + 1), { ...m, id: newId(all, m.move), at: m.at + m.duration }, ...all.slice(i + 1)], `Copy ${title} of ${list([l])}`),
              Remove: remove,
            }}
          />
        )
      })}
    </Section>
  )
}

/** What the camera of a scene does by itself. */
export function CameraMoves({ scene }: { scene: Scene }) {
  const target = useContext(TargetContext), { moves } = scene.camera, put = (next: object[], label: string) => void change([command('scene', scene, { camera: { moves: next } })], label)
  const add = (id: string) => {
    const to = scene.layers.findLast((l) => in3D(chain(scene, l))), at = Number(Math.min(scene.duration, Math.max(0, ownTime(target, scene))).toFixed(4))
    if (!to) return set({ message: 'The camera only sees 3D layers. Turn on 3D for the layer that it should go to first.' })
    put([...moves, { id: newId(moves, id), move: id, at, params: { to: to.id } }], `Add ${titleOf(id)} to the camera`)
  }
  return (
    <Section title="Camera moves" add={<AddMenu tip="Add a camera move" options={layerMoves.filter((m) => m.for === 'camera').map((m) => [m.id, m.name])} onPick={add} />}>
      {moves.length === 0 && <p className="hint">Lets the camera go to a layer by itself. Add a move with the plus.</p>}
      {moves.map((m) => <Use key={m.id} base={`camera.moves.${m.id}`} title={titleOf(m.move)} params={findMove(m.move)?.params ?? null} mine={scene.yours.includes(`camera.moves.${m.id}`)} time={m} onRemove={() => put(moves.filter((x) => x !== m), `Remove ${titleOf(m.move)} from the camera`)} />)}
    </Section>
  )
}
