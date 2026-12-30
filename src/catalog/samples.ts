import { newProject, parseProject, type Project } from '../document/schema.ts'
import { cursorShape } from './cursor.ts'
import { allEffects } from './effects/index.ts'
import type { CatalogEntry } from './index.ts'
import { layerMoves } from './layer-moves/index.ts'
import { newLayer } from './particles.ts'

const W = 960, H = 448, LENGTH = 1.6
/** Pictures in one sample, from its beginning to its end. */
export const FRAMES = 16
/** Samples are drawn at this part of their size, so that a blur of 20 px looks as it does in a video. */
export const SAMPLE_SCALE = 0.25
/** The picture that a sample shows while it stands still: the one that says most. */
export const poster = (kind: CatalogEntry['kind'], id: string) => (kind !== 'move' ? 8 : ({ lineReveal: 3, trackingExpand: 2, physicsDrop: 9, highlightSweep: 8, colorShift: 8, fade: 8, slide: 3, pop: 4, flip: 2, wipe: 6, drawOn: 9, wiggle: 6, loop: 4, follow: 8, typing: 7, animator: 3, counter: 4, scramble: 5, wordSwap: 9, cursor: 8, press: 2, cardStack: 4, zoomTo: 9 }[id] ?? 5))
export const sampleTime = (n: number) => (n * LENGTH) / FRAMES

/** Effects that stand still show best when they come and go: the setting that does it. */
const RISING: Record<string, string> = { blur: 'amount', directionalBlur: 'length', zoomBlur: 'amount', glow: 'intensity', shadow: 'opacity', grain: 'amount', colorSplit: 'amount', adjust: 'amount', displace: 'amount', pixelate: 'size' }
const SHOWN: Record<string, Record<string, unknown>> = {
  typewriter: { caret: true }, colorShift: { color: '#ff7d47' }, highlightSweep: { color: '#e2491a' },
  lightSweep: { position: { keys: [{ t: 0.1, v: -0.1 }, { t: 1.3, v: 1.1 }] }, intensity: 1, color: '#ff7d47' }, grain: { amount: 0.5, size: 4 }, shadow: { opacity: 0.9 },
  adjust: { tint: '#ff7d47', amount: 0.8 }, displace: { amount: 50, size: 120, speed: 1 }, pixelate: { size: 30 }, pointGradient: { drift: 1 },
  typing: { color: '#ff7d47' }, animator: { y: 70, rotation: -40, scale: 0.4, color: '#ff7d47', overlap: 0.85 }, wordSwap: { words: '3', list: 'today' }, press: { depth: 0.22 }, cardStack: { offsetX: 26, offsetY: -30 },
  slide: { distance: 260 }, wiggle: { x: 60, y: 40, rotation: 8 }, loop: { length: 0.55 },
}
function effectParams(id: string): Record<string, unknown> {
  const shown = SHOWN[id] ?? {}, key = RISING[id]
  if (!key) return shown
  const param = allEffects.find((x) => x.id === id)!.params.find((p) => p.name === key)!, top = shown[key] ?? param.default, none = Math.max(0, param.min!)
  return { ...shown, [key]: { keys: [{ t: 0, v: none }, { t: 0.5, v: top }, { t: 1, v: top }, { t: 1.5, v: none }] } }
}
const films = (scenes: object[]): Project => parseProject({ ...newProject({ name: 'Sample', width: W, height: H, fps: 30 }), scenes })
const film = (layers: object[], camera: object = {}): Project => films([{ id: 'sample', name: 'Sample', duration: LENGTH, background: { kind: 'solid', color: '#1b1b1f' }, camera, layers }])
const keys = (...at: [number, number][]) => ({ keys: at.map(([t, v]) => ({ t, v, ease: { bezier: [0.65, 0, 0.35, 1] } })) })
/** A card with a button, or what a move needs to show itself: a line to draw, or a dot to go after. */
function layerSample(id: string): Project {
  const use = (params: object = {}) => [{ id: 'x', move: id, at: 0.1, duration: 1.1, params: { ...SHOWN[id], ...params } }]
  if (id === 'drawOn') return film([{ type: 'shape', id: 'sample-line', name: 'Line', shape: 'path', path: 'M0 110L90 200L280 0', width: 280, height: 200, fill: null, stroke: { width: 44, color: '#ffffff' }, moves: use() }])
  if (id === 'follow') return film([3, 2, 1, 0].map((n) => ({ type: 'shape', shape: 'ellipse', id: `sample-dot-${n}`, name: 'Dot', width: 150 - n * 24, height: 150 - n * 24, fill: { kind: 'solid', color: n ? '#ffffff' : '#8d8d99' },
    transform: { x: n ? -300 : keys([0.1, -300], [0.9, 300]), opacity: 1 - n * 0.22 }, moves: n ? use({ layer: 'sample-dot-0', delay: n * 0.12 }) : [] })))
  if (id === 'cardStack') return film([{ type: 'group', id: 'sample-cards', name: 'Cards', moves: use() },
    ...['#8d8d99', '#c9c9d2', '#ffffff'].map((color, i) => ({ type: 'shape', id: `sample-card-${i}`, name: 'Card', parent: 'sample-cards', width: 230, height: 290, radius: 28, transform: { x: (i - 1) * 270 }, fill: { kind: 'solid', color } }))])
  const own = id !== 'cursor' && id !== 'zoomTo'
  return film([
    { type: 'group', id: 'sample-card', name: 'Card', transform: id === 'loop' ? { y: keys([0, 0], [0.275, -60], [0.55, 0]) } : {}, is3D: id === 'zoomTo', moves: own ? use() : [] },
    { type: 'shape', id: 'sample-back', name: 'Back', parent: 'sample-card', width: 520, height: 290, radius: 36, fill: { kind: 'solid', color: '#ffffff' } },
    ...[-75, -25].map((y, i) => ({ type: 'shape', id: `sample-bar-${i}`, name: 'Bar', parent: 'sample-card', width: 380 - i * 120, height: 26, radius: 13, transform: { x: -40 - i * 60, y }, fill: { kind: 'solid', color: '#c9c9d2' } })),
    { type: 'shape', id: 'sample-button', name: 'Button', parent: 'sample-card', width: 180, height: 64, radius: 32, transform: { x: -140, y: 72 }, fill: { kind: 'solid', color: '#4b4b57' } },
    ...(id === 'cursor' ? [cursorShape({ id: 'sample-cursor', transform: { x: 330, y: 40, scaleX: 3, scaleY: 3 }, moves: use({ to: 'sample-button' }) })] : []),
  ], id === 'zoomTo' ? { moves: use({ to: 'sample-button' }) } : {})
}

/** Two scenes with one shape in each: a button that becomes a card. */
function cutSample(id: string): Project {
  const half = LENGTH / 2, solid = (color: string) => ({ kind: 'solid', color })
  return films([
    { id: 'sample', name: 'Sample', duration: half, background: solid('#1b1b1f'), transition: { type: id, duration: LENGTH * 0.62, params: {}, pairs: id === 'matchMove' ? [{ from: 'sample-button', to: 'sample-card' }] : [] },
      layers: [{ type: 'shape', id: 'sample-button', name: 'Button', width: 260, height: 96, radius: 48, transform: { x: -230, y: 90 }, fill: solid('#ffffff') }, { type: 'shape', id: 'sample-bar', name: 'Bar', width: 420, height: 44, radius: 22, transform: { x: -150, y: -80 }, fill: solid('#6b6b78') }] },
    { id: 'sample-next', name: 'Next', duration: half, background: solid('#8d8d99'), layers: [{ type: 'shape', id: 'sample-card', name: 'Card', width: 460, height: 300, radius: 36, transform: { x: 170 }, fill: solid('#ffffff') }] },
  ])
}

/** A pane that passes in front of something, since glass alone shows nothing. */
const glassSample = (): Project => film([
  ...(['#ffffff', '#8d8d99'] as const).map((color, i) => ({ type: 'shape', shape: 'ellipse', id: `sample-dot-${i}`, name: 'Dot', width: 250 - i * 90, height: 250 - i * 90, transform: { x: i ? 190 : -150, y: i ? 70 : -30 }, fill: { kind: 'solid', color } })),
  { type: 'text', id: 'sample-text', name: 'Text', text: 'Ship it now', size: 130, weight: 800, fill: { kind: 'solid', color: '#6b6f80' } },
  { type: 'shape', id: 'sample-pane', name: 'Pane', width: 380, height: 270, radius: 60, transform: { x: keys([0, -330], [LENGTH, 330]) }, effects: [{ id: 'x', effect: 'glass', params: { bend: 70, edge: 70, blur: 10 } }] },
])

/** A short film that shows what a transition, a move or an effect does: of three words, or of a card for moves of layers. */
export function sampleProject(kind: CatalogEntry['kind'], id: string): Project {
  if (kind === 'transition') return cutSample(id)
  const fresh = kind === 'layer' ? newLayer(id, W, H) : {}, seen = (v: unknown) => Math.max(Number(v), 12)
  if (kind === 'layer') return film([
    ...(id === 'adjustment' ? [{ type: 'text', id: 'sample-text', name: 'Text', text: 'Ship it now', size: 150, weight: 800, fill: { kind: 'solid', color: '#ffffff' } }] : []),
    // Fine specks would vanish on a card this small.
    { id: 'sample-new', ...fresh, ...(fresh.type === 'particles' && { size: seen(fresh.size), ...(fresh.sizeEnd !== 0 && { sizeEnd: seen(fresh.sizeEnd) }) }), ...(id === 'adjustment' && { effects: [{ id: 'x', effect: 'adjust', params: { tint: '#ff7d47', amount: { keys: [{ t: 0, v: 0 }, { t: 0.6, v: 0.9 }] } } }] }) },
  ])
  if (kind === 'move' && layerMoves.some((x) => x.id === id)) return layerSample(id)
  if (id === 'glass') return glassSample()
  const card = kind === 'effect' && !['lightSweep', 'colorSplit', 'shadow', 'glow'].includes(id)
  return parseProject({
    ...newProject({ name: 'Sample', width: W, height: H, fps: 30 }),
    scenes: [{ id: 'sample', name: 'Sample', duration: LENGTH, background: { kind: 'solid', color: id === 'shadow' && kind === 'effect' ? '#5a6172' : '#1b1b1f' }, layers: [
      { type: 'group', id: `sample-${kind}-${id}`, name: 'Sample', effects: kind === 'effect' ? [{ id: 'x', effect: id, params: effectParams(id) }] : [] },
      ...(card ? [{ type: 'shape', id: 'sample-card', name: 'Card', parent: `sample-${kind}-${id}`, width: W, height: H, fill: { kind: 'linear', stops: [{ at: 0, color: '#33343c' }, { at: 1, color: '#6b6f80' }] } }] : []),
      { type: 'text', id: `sample-text-${id}`, name: 'Text', parent: `sample-${kind}-${id}`, text: id === 'counter' ? '$12,480' : 'Ship it now', size: 150, weight: 800, tracking: -20, fill: { kind: 'solid', color: id === 'lightSweep' ? '#5b5f70' : '#ffffff' }, moves: kind === 'move' ? [{ id: 'x', move: id, at: 0.1, duration: 1.1, params: SHOWN[id] ?? {} }] : [] },
    ] }],
  })
}
