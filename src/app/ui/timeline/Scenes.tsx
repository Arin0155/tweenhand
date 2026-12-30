import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { allTransitions } from '../../../catalog/transitions/index.ts'
import { shortestScene } from '../../../document/arrange.ts'
import { applyCommands, type Command } from '../../../document/commands.ts'
import { projectDuration, type Project, type Scene, sceneStart } from '../../../document/schema.ts'
import { drag } from '../drag.ts'
import { Icon, IconButton } from '../icons.tsx'
import { attempt, change, commit, draft, get, project, set, useApp } from '../state.ts'
import { grab } from '../worker.ts'
import { addScene, currentScene, cutName, goToScene, openCut, sceneName, toggleAcross } from './edit.ts'
import { Rename } from './Rename.tsx'

const HEIGHT = 42, WAIT = 500, MOST = 12

/** All scenes in a row, each as wide as it is long. */
export function Scenes() {
  const p = useApp(project)!, now = useApp((s) => currentScene(s)?.id), film = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0), [line, setLine] = useState<number | null>(null)
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(e!.contentRect.width))
    watch.observe(film.current!)
    return () => watch.disconnect()
  }, [])
  const total = Math.max(projectDuration(p), 0.01), places = () => [...film.current!.querySelectorAll('.sc')].map((el) => el.getBoundingClientRect())
  const press = (e: React.PointerEvent, s: Scene) => {
    let to: number | null = null
    drag(e, {
      move(_dx, _dy, m) {
        const all = places(), n = all.findIndex((r) => m.clientX < r.x + r.width / 2)
        to = n < 0 ? all.length : n
        setLine((all[to]?.x ?? all.at(-1)!.right + 3) - film.current!.getBoundingClientRect().x - 2.5)
      },
      end() {
        setLine(null)
        const from = p.scenes.indexOf(s), index = to === null ? from : to > from ? to - 1 : to
        if (index !== from) void change([{ op: 'moveScene', scene: s.id, index }], `Move “${nameOf(p, s)}”`)
      },
      click: () => goToScene(s.id), cancel: () => setLine(null),
    })
  }
  const pull = (e: React.PointerEvent, s: Scene, click?: () => void) => {
    const px = width / total, least = shortestScene(s, p.fps), length = (duration: number): Command[] => [{ op: 'setScene', scene: s.id, set: { duration } }]
    let to = s.duration
    e.stopPropagation()
    drag(e, {
      cursor: 'ew-resize', click,
      move(dx) {
        to = Math.max(1, Math.round((s.duration + dx / px) * p.fps)) / p.fps
        draft(length(Math.max(least, to)), `Length of “${nameOf(p, s)}”`)
      },
      end() {
        void commit()
        if (to < least) attempt(() => applyCommands(p, length(to))) // says which layer is in the way
      },
    })
  }
  const across = useMemo(() => JSON.stringify(p.overlay.layers), [p.overlay.layers])
  return (
    <>
    <div className="scenes">
      <div className="sh"><span>Scenes</span><IconButton icon="plus" tip="Add a scene" onClick={() => attempt(addScene)} /></div>
      <div className="film" ref={film}>
        {p.scenes.map((s, i) => (
          <Fragment key={s.id}>
            <SceneTile p={p} s={s} across={across} on={s.id === now} width={(width * s.duration) / total} onPress={(e) => press(e, s)} onPull={(e) => pull(e, s)} />
            {i < p.scenes.length - 1 && <Cut p={p} s={s} onPull={(e) => pull(e, s, () => openCut(s.id))} />}
          </Fragment>
        ))}
        <Position total={total} />
        {line !== null && <i className="land" style={{ left: line }} />}
      </div>
    </div>
    <Across p={p} />
    </>
  )
}
const nameOf = (p: Project, s: Scene) => sceneName(p, s.id)
/** The mark between two scenes: what leads from one to the other, or a plus. It lies on the edge of a scene, so dragging it moves that. */
function Cut({ p, s, onPull }: { p: Project; s: Scene; onPull(e: React.PointerEvent): void }) {
  const on = useApp((x) => x.cut === s.id), take = useApp((x) => x.carried?.cut === s.id), use = s.transition, name = use && (allTransitions.find((x) => x.id === use.type)?.name ?? use.type)
  return (
    <button
      type="button" className={`cut ${use ? '' : 'empty'} ${on ? 'on' : ''} ${take ? 'take' : ''}`} data-cut={s.id} aria-pressed={on} title={use ? `${name}, ${use.duration.toFixed(2)} s` : 'Add a transition'}
      aria-label={use ? `Transition from ${cutName(p, s.id)}: ${name}` : `Add a transition from ${cutName(p, s.id)}`} onPointerDown={onPull} onClick={(e) => e.detail === 0 && openCut(s.id)}
    ><Icon name={use ? 'through' : 'plus'} /></button>
  )
}
/** The layers that stay while the scenes change. */
function Across({ p }: { p: Project }) {
  const on = useApp((s) => s.across), names = p.overlay.layers.map((l) => l.name || l.id)
  if (!p.scenes.length) return null
  return (
    <button type="button" className={`across ${on ? 'on' : ''}`} aria-pressed={on} title={on ? 'Back to the scene under the playhead' : 'Show the layers that stay on screen through every cut and transition'} onClick={toggleAcross}>
      <span className="sh">Across all scenes</span>
      <span className="alane">{names.length > 0 && <b>{names.join(', ')}</b>}</span>
    </button>
  )
}
function Position({ total }: { total: number }) {
  const t = useApp((s) => s.t)
  return <i className="pos" style={{ left: `${(t / total) * 100}%` }} />
}

function SceneTile({ p, s, across, on, width, onPress, onPull }: { p: Project; s: Scene; /** What lies over or under every scene. */ across: string; on: boolean; width: number; onPress(e: React.PointerEvent): void; onPull(e: React.PointerEvent): void }) {
  const broken = useApp((x) => x.broken), problems = broken.filter((b) => b.scene === s.id).map((b) => b.problem)
  const [renaming, setRenaming] = useState(false), name = nameOf(p, s), each = (HEIGHT * p.width) / p.height, count = Math.min(MOST, Math.ceil(width / each)), tall = useRef<HTMLDivElement>(null)
  // Everything that changes how the scene looks. The rest of the project does not matter.
  const key = useMemo(() => JSON.stringify([p.width, p.height, p.fonts, p.seed, { ...s, name: '', yours: [] }]) + across, [p, s, across])
  useEffect(() => {
    let gone = false
    const draw = async () => {
      // Playing comes first.
      if (get().playing) return void (timer = setTimeout(draw, WAIT))
      for (const [i, canvas] of [...tall.current!.querySelectorAll('canvas')].entries()) {
        const at = sceneStart(p, s.id) + ((i + 0.5) / count) * s.duration, g = await grab({ project: p, t: at, scale: (HEIGHT * 2) / p.height, blurSamples: 1 }).catch(() => null)
        if (gone || !g) return
        canvas.width = g.width
        canvas.height = g.height
        canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(g.rgba), g.width, g.height), 0, 0)
      }
    }
    let timer = setTimeout(draw, WAIT)
    return () => ((gone = true), clearTimeout(timer))
  }, [key, count])
  return (
    <div className={`sc ${on ? 'on' : ''}`} data-scene={s.id} style={{ flexGrow: s.duration }} onPointerDown={onPress} onContextMenu={(e) => (e.preventDefault(), set({ menu: { x: e.clientX, y: e.clientY, scene: s.id } }))} onDoubleClick={() => setRenaming(true)}>
      <div className="pics" ref={tall}>{Array.from({ length: count }, (_, i) => <canvas key={i} style={{ width: each }} />)}</div>
      {renaming ? <Rename value={name} label="Name of the scene" onDone={(v) => (setRenaming(false), v !== null && void change([{ op: 'setScene', scene: s.id, set: { name: v } }], `Name of “${name}”`))} />
        : <button type="button" aria-pressed={on} onClick={(e) => e.detail === 0 && goToScene(s.id)}>{name}</button>}
      {problems.length > 0 && <span role="img" className="bad" aria-label={problems.join('. ')} title={problems.join('\n')}><Icon name="warn" /></span>}
      <i className="side end" title="Drag to change the length" onPointerDown={onPull} />
    </div>
  )
}
