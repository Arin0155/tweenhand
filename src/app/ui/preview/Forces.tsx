import type { Command } from '../../../document/commands.ts'
import { setAt } from '../../../document/keys.ts'
import { allScenes, type Layer, type Scene, sceneStart } from '../../../document/schema.ts'
import { setPath, setPaths } from '../../../document/settings.ts'
import { isKeyed } from '../../../engine/animate.ts'
import { cameraDistance } from '../../../engine/camera.ts'
import { project as through } from '../../../engine/matrix.ts'
import { drag } from '../drag.ts'
import { change, draft, get, project, set, shownZoom, useApp } from '../state.ts'
import { currentScene } from '../timeline/edit.ts'
import { ownPlace } from './geometry.ts'

/** Drags something of the physics. `to` gives the new settings for a distance in frame pixels. */
function pull(e: React.PointerEvent, scene: Scene, what: string, cursor: string, to: (dx: number, dy: number) => Record<string, unknown>) {
  if (e.button !== 0) return
  e.stopPropagation()
  const k = shownZoom()
  drag(e, { cursor, move: (dx, dy) => draft([{ op: 'setScene', scene: scene.id, set: to(dx / k, dy / k) }], `Move ${what}`) })
}

/** The floor, the walls and the bursts of the scene that is on screen. */
export function Forces() {
  const on = useApp((s) => s.forces && !s.playing), p = useApp(project)!, scene = useApp(currentScene), px = 1 / useApp(shownZoom), x = scene?.physics
  if (!on || !scene || !x) return null
  const w = p.width / 2, h = p.height / 2, floor = x.floor ?? h, sides = [['left', x.left ?? -w, 'the left wall'], ['right', x.right ?? w, 'the right wall']] as const
  return (
    <g>
      {x.walls === 'box' && sides.map(([key, at, name]) => (
        <g key={key}>
          <line className="force" x1={at} x2={at} y1={-h} y2={h} />
          <rect className="grip" data-force={key} x={at - 6 * px} y={-h} width={12 * px} height={2 * h} style={{ cursor: 'ew-resize' }} onPointerDown={(e) => pull(e, scene, name, 'ew-resize', (dx) => setPath(`physics.${key}`, Math.round(at + dx)))} />
        </g>
      ))}
      {x.walls !== 'none' && (
        <g>
          <line className="force" x1={-w} x2={w} y1={floor} y2={floor} />
          <rect className="grip" data-force="floor" x={-w} y={floor - 6 * px} width={2 * w} height={12 * px} style={{ cursor: 'ns-resize' }} onPointerDown={(e) => pull(e, scene, 'the floor', 'ns-resize', (_, dy) => setPath('physics.floor', Math.round(floor + dy)))} />
        </g>
      )}
      {x.bursts.map((b, i) => (
        <g key={b.id}>
          <circle className="reach" cx={b.x} cy={b.y} r={b.radius} />
          <circle className="knob" cx={b.x} cy={b.y} r={5 * px} />
          <circle className="grip" data-force={b.id} cx={b.x} cy={b.y} r={11 * px} style={{ cursor: 'move' }} onPointerDown={(e) => pull(e, scene, `burst ${i + 1}`, 'move', (dx, dy) => setPaths([[`physics.bursts.${b.id}.x`, Math.round(b.x + dx)], [`physics.bursts.${b.id}.y`, Math.round(b.y + dy)]]))} />
        </g>
      ))}
    </g>
  )
}

/** Puts the camera's focus where a layer stands now, and opens the lens if everything was sharp. */
export function focusOn(l: Layer) {
  const s = get(), p = project(s)!, q = s.quads.find((x) => x.id === l.id), scene = allScenes(p).find((x) => x.layers.some((y) => y.id === l.id))!
  if (!q) return set({ message: 'This layer cannot be seen at this moment. Move the playhead to where it is on screen.' })
  const [x0, y0, x1, y1] = q.box, away = through(ownPlace(q), (x0 + x1) / 2, (y0 + y1) / 2)[3], { focus, aperture } = scene.camera
  const commands: Command[] = [{ op: 'setScene', scene: scene.id, set: { camera: {
    focus: setAt(focus, s.t - sceneStart(p, scene.id), Math.round((away - 1) * cameraDistance(p)), p.fps),
    ...(!isKeyed(aperture) && aperture === 0 && { aperture: Math.round(p.width / 32) }),
  } } }]
  void change(commands, `Focus on “${l.name || l.id}”`)
}
