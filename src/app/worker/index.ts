import type { CanvasKit, Surface } from 'canvaskit-wasm'
import init from 'canvaskit-wasm/full'
import wasm from '../../../node_modules/canvaskit-wasm/bin/full/canvaskit.wasm?url'
import { entries, unitTimes } from '../../catalog/index.ts'
import { FRAMES, SAMPLE_SCALE, sampleProject, sampleTime } from '../../catalog/samples.ts'
import { allLayers, allScenes, type Project, sceneStart } from '../../document/schema.ts'
import { brokenUses } from '../../engine/broken.ts'
import { convertBody, convertMove } from '../../engine/convert.ts'
import { effectsFor, loadProjectEffects } from '../../engine/effects.ts'
import { drawFrame, frameSize, layerQuads, renderFrame } from '../../engine/render.ts'
import { createEngine, type Engine } from '../../engine/skia.ts'
import { carets, layoutText } from '../../engine/text.ts'
import type { FromWorker, ToWorker } from '../bridge.ts'
import { windowFiles } from './files.ts'
import { player } from './player.ts'

const say = (m: FromWorker, move: Transferable[] = []) => postMessage(m, { transfer: move })
const files = windowFiles(), ck = await (init as unknown as (o: object) => Promise<CanvasKit>)({ locateFile: () => wasm })
const CHIP_MEMORY = 512e6

let engine: Engine | null = null, canvas: OffscreenCanvas, screen: { surface: Surface; w: number; h: number } | null = null
let dir = '', project: Project | null = null, view = { scale: 1, blurSamples: 1 }, t = 0
let editing: string | null = null
let playing: ReturnType<typeof player> | null = null, stale = false, waiting = false
/** When the chip was lost in the last minute. An effect that brings it down does so again each time it is drawn. */
let lost: number[] = [], tired = false
const LOSSES = 3
const again = () => ((tired = false), connect(), check(), redraw())

function connect() {
  const context = ck.GetWebGLContext(canvas, { antialias: 0, alpha: 0 }), chip = context ? ck.MakeWebGLContext(context) : null
  if (!chip) return say({ type: 'problem', message: 'The graphics chip is not available, so there is no preview.' })
  chip.setResourceCacheLimitBytes(CHIP_MEMORY)
  engine = createEngine(ck, files, chip)
  screen = null
}

function draw() {
  if (!engine || !project) return
  const began = performance.now(), [w, h] = frameSize(project, view.scale)
  try {
    if (screen?.w !== w || screen.h !== h) {
      screen?.surface.delete()
      canvas.width = w
      canvas.height = h
      const surface = ck.MakeOnScreenGLSurface(engine.chip!, w, h, ck.ColorSpace.SRGB)
      if (!surface) throw new Error(`could not make a ${w}x${h} preview`)
      screen = { surface, w, h }
    }
    // Text that you type in stands still.
    const p = editing ? { ...project, ...withoutMoves(project, editing) } : project
    const l = editing ? allLayers(p).find((x) => x.id === editing) : undefined
    // Drawn on the same kind of surface as an export and then laid on the screen. The screen has no alpha, and what an adjustment erases and paints anew stays black there.
    const { surface: shown } = screen
    engine.withSurface(w, h, (surface) => {
      drawFrame(engine!, surface, dir, p, t, view)
      const picture = surface.makeImageSnapshot()
      shown.getCanvas().drawImage(picture, 0, 0)
      shown.flush()
      picture.delete()
    })
    say({ type: 'drawn', t, clock: playing && { t: playing.clock(performance.now()), at: Date.now() }, quads: playing ? [] : layerQuads(engine, dir, p, t), carets: l?.type === 'text' ? carets(layoutText(engine, dir, p, l, t - sceneStart(p, allScenes(p).find((s) => s.layers.includes(l))!.id) - l.start), l.text) : [], ms: performance.now() - began })
  } catch (e) {
    say({ type: 'problem', message: `This frame could not be drawn: ${(e as Error).message}` })
  }
}

function withoutMoves({ scenes, overlay }: Project, id: string): Pick<Project, 'scenes' | 'overlay'> {
  const still = (s: Project['overlay']) => ({ ...s, layers: s.layers.map((l) => (l.id === id ? { ...l, moves: [] } : l)) })
  return { scenes: scenes.map(still), overlay: still(overlay) }
}

/** Draws at most once per screen refresh, and always the newest wish. */
function wake() {
  if (waiting) return
  waiting = true
  requestAnimationFrame((now) => {
    waiting = false
    if (playing) {
      const due = playing.due(now)
      if (due === null) {
        playing = null
        say({ type: 'ended' })
      } else if (due !== t || stale) {
        t = due
        stale = false
        draw()
      }
      wake()
    } else if (stale) {
      stale = false
      draw()
    }
  })
}
/** Looks for what is missing, a moment after the last change, so that it never slows a drag down. */
let checking: ReturnType<typeof setTimeout> | undefined
function check() {
  clearTimeout(checking)
  checking = setTimeout(() => {
    if (playing) return check()
    const p = project, e = engine
    if (!e || !p) return
    say({
      type: 'checked', effects: entries(effectsFor(e, dir)).filter((x) => x.kind === 'effect'), errors: loadProjectEffects(e, dir).errors,
      units: Object.fromEntries(allLayers(p).flatMap((l) => l.type !== 'text' || !l.moves.length ? [] : l.moves.map((m) => [`${l.id}/${m.id}`, { duration: m.duration, units: unitTimes(l, layoutText(e, dir, p, l, 0), m, p.seed) }]))),
      broken: brokenUses(e, dir, p).map((b) => ({ ...b, problem: b.problem.replace(/^layer "[^"]*": /, '') })),
    })
  }, 150)
}
const redraw = () => ((stale = true), wake())

/** Draws samples for the library one after the other, and lets the preview go first between two pictures. */
let sampling = Promise.resolve()
const pause = (ms = 0) => new Promise<void>((done) => setTimeout(done, ms))
async function sample({ id, kind, name }: Extract<ToWorker, { type: 'sample' }>) {
  try {
    const p = sampleProject(kind, name), [width, height] = frameSize(p, SAMPLE_SCALE), all = new Uint8Array(width * height * 4 * FRAMES)
    for (let n = 0; n < FRAMES; n++) {
      do await pause(playing || !engine ? 100 : 0)
      while (playing || !engine)
      all.set(renderFrame(engine, dir, p, sampleTime(n), { scale: SAMPLE_SCALE }), n * width * height * 4)
    }
    say({ type: 'sampled', id, frames: FRAMES, width, height, rgba: all.buffer }, [all.buffer])
  } catch (e) {
    say({ type: 'problem', id, message: (e as Error).message })
  }
}

/** How many steps a way across the frame is drawn in. */
const WAY = 24
function answer(id: number, job: (e: Engine, p: Project) => void) {
  if (!engine || !project) return say({ type: 'problem', id, message: 'The preview is not ready yet. Try again in a moment.' })
  try {
    job(engine, project)
  } catch (e) {
    say({ type: 'problem', id, message: (e as Error).message })
  }
}

function receive(m: ToWorker) {
  switch (m.type) {
    case 'start':
      canvas = m.canvas
      dir = m.dir
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault() // asks for the context back
        engine?.chip?.releaseResourcesAndAbandonContext()
        engine = null
        lost = [...lost.filter((at) => performance.now() - at < 60_000), performance.now()]
      })
      canvas.addEventListener('webglcontextrestored', () => {
        if (lost.length <= LOSSES) return again()
        tired = true
        say({ type: 'tired', message: 'The graphics chip stopped several times within a minute, so the preview is paused. An effect may be too much for it: undo your last change, or try again.' })
      })
      connect()
      return redraw()
    case 'project':
      project = m.project
      if (tired) return again()
      check()
      return redraw()
    case 'view':
      view = { scale: m.scale, blurSamples: m.blurSamples }
      return redraw()
    case 'show':
      t = m.t
      return redraw()
    case 'editing':
      editing = m.layer
      return redraw()
    case 'play':
      if (project) playing = player(project, m.from, m.loop, performance.now())
      return wake()
    case 'stop':
      playing = null
      return
    case 'changed':
      files.forget(m.paths)
      if (tired) return again()
      check()
      return redraw()
    case 'again':
      return again()
    case 'sample':
      sampling = sampling.then(() => sample(m))
      return
    case 'path': {
      const path = ck.Path.MakeFromSVGString(m.path)
      say({ type: 'cmds', id: m.id, cmds: path && path.toCmds().slice() })
      return path?.delete()
    }
    case 'convert':
      return answer(m.id, (e) => say({ type: 'converted', id: m.id, made: m.move === null ? convertBody(e, dir, m.project, m.layer) : convertMove(e, dir, m.project, m.layer, m.move) }))
    case 'way':
      return answer(m.id, (e, p) => say({ type: 'way', id: m.id, points: Array.from({ length: WAY + 1 }, (_, i) => layerQuads(e, dir, p, m.from + ((m.to - m.from) * i) / WAY).find((q) => q.id === m.layer)?.anchor).filter((x) => x !== undefined) }))
    case 'grab': {
      const p = m.project ?? project
      if (!engine || !p) return say({ type: 'problem', id: m.id, message: 'there is nothing to draw yet' })
      try {
        const rgba = renderFrame(engine, dir, p, m.t, m), [width, height] = frameSize(p, m.scale)
        return say({ type: 'grabbed', id: m.id, width, height, rgba: rgba.buffer as ArrayBuffer }, [rgba.buffer as ArrayBuffer])
      } catch (e) {
        return say({ type: 'problem', id: m.id, message: (e as Error).message })
      }
    }
    case 'lose': {
      const x = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
      x.loseContext()
      setTimeout(() => x.restoreContext(), 100)
    }
  }
}

// Loading takes a moment, and messages that came before the end of it would be lost. So the window waits for this.
onmessage = (e: MessageEvent<ToWorker>) => receive(e.data)
say({ type: 'ready' })
