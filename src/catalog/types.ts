import type { Canvas, Image } from 'canvaskit-wasm'
import type { Mat } from '../engine/matrix.ts'
import type { Box, Track } from '../engine/physics.ts'
import type { Engine, Scope } from '../engine/skia.ts'
import type { TextLayout } from '../engine/text.ts'

export type Param = {
  name: string
  label: string
  /** A `text` says which words, such as "1,3-4"; a `string` is any text. A colour whose default is null can be left out. A `layer` is the id of a layer in the same scene, or empty while none is chosen; a `path` is SVG path data. */
  type: 'number' | 'color' | 'choice' | 'boolean' | 'text' | 'string' | 'ease' | 'layer' | 'path'
  default: unknown
  min?: number
  max?: number
  choices?: string[]
}
export type Highlight = { amount: number; color: string; padX: number; padY: number; radius: number }
/** How one unit of text differs from its resting look. Offsets are pixels and degrees. */
export type UnitState = {
  x: number; y: number; scale: number; rotation: number; skewX: number
  opacity: number; blur: number; weight: number | null
  /** `passing` colours leave nothing behind when their move is over. */
  color: { to: string; amount: number; passing?: boolean } | null
  /** Pushes what comes after it in the same line, in pixels. */
  tracking: number
  /** Drawn in the middle of the unit's own place instead of the unit; '' draws nothing. */
  show: string | null
  outline: number; outlineWidth: number; highlight: Highlight | null; clipToLine: boolean; caret: string | null
  /** A caret in front of the unit, also while the unit itself cannot be seen. */
  caretBefore: string | null
  /** The point it turns and scales about, when not the middle of its capitals. */
  pivot?: { x: number; y: number }
}
export type UnitInfo = {
  index: number
  /** The unit's own characters, all characters of the text without its spaces, the place of this unit's first one in them, and the whole text. */
  char: string
  chars: string[]
  at: number
  text: string
  count: number
  /** 0 hidden or moved, 1 at rest. Order, overlap and easing are already applied; springs may pass 1. */
  progress: number
  /** 0..1 through the whole move, not eased. */
  overall: number
  /** Seconds since the move began, and how long it lasts. */
  time: number
  duration: number
  /** From `prepare`, with the centre of the unit's own ink. */
  track: Track | undefined
  pivot: { x: number; y: number }
  layout: TextLayout
  /** The unit's own box and its line. */
  box: { x: number; width: number }
  line: { x: number; width: number; top: number; bottom: number }
  weight: number
  // biome-ignore lint: settings are checked against `params` before they get here
  params: any
  random(key: string): number
  /** The same for every unit. */
  chance(key: string): number
}
export type Move = {
  id: string
  name: string
  description: string
  tags: string[]
  params: Param[]
  /** Replaces the common defaults for unit, order, overlap or ease. */
  defaults?: { unit?: 'char' | 'word' | 'line'; order?: string; overlap?: number; ease?: string }
  /** Common settings that make no sense for it. They always have these values, and nobody can change them. */
  fixed?: Partial<Record<'unit' | 'order' | 'direction', string>> & { overlap?: number }
  /** What is wrong when it is used on these words, or null. */
  // biome-ignore lint: settings are checked against `params` before they get here
  needs?(text: string, params: any): string | null
  /** For a move that changes the words: what the chosen ones were and will be, and how far it is, 0..1. Null leaves them. */
  // biome-ignore lint: settings are checked against `params` before they get here
  phrase?(o: { text: string; time: number; duration: number; params: any }): { before: string; after: string; mix: number } | null
  /** Works out whole paths ahead of time. The result is kept, so it must depend only on what it is given. */
  // biome-ignore lint: settings are checked against `params` before they get here
  prepare?(o: { boxes: Box[]; floor: number; seconds: number; params: any; random(unit: number, key: string): number }): Track[]
  evaluate(u: UnitInfo): Partial<UnitState>
}

/** How a layer differs from what its settings say. Offsets are pixels and degrees; neutral is 0, or 1 for sizes and opacity. */
export type LayerState = {
  x: number; y: number; scaleX: number; scaleY: number; rotation: number; rotateX: number; rotateY: number; opacity: number; blur: number
  /** The part of its line that is drawn, 0..1. */
  trimStart: number; trimEnd: number
  /** The part of its own box that shows: left, top, right, bottom, 0..1. */
  clip: [number, number, number, number]
}
export type LayerInfo = Pick<UnitInfo, 'progress' | 'overall' | 'time' | 'duration' | 'index' | 'count' | 'params' | 'random'> & {
  /** It is a shape with a line that can be drawn. */
  hasLine: boolean
  /** The layer's own x and y, with what earlier moves have added. */
  own: { x: number; y: number }
  /** Where another layer's anchor is, or a point of its box given as shares of its size, `t` seconds after the move began. Measured as this
   * layer's own x and y are. Null when there is no such layer, or when that layer goes by this one. */
  whereIs(layer: string, t: number, point?: [number, number]): { x: number; y: number } | null
}
export type LayerMove = Omit<Move, 'evaluate' | 'prepare' | 'defaults'> & {
  for: 'layer' | 'camera'
  defaults?: { ease?: string }
  /** It goes on instead of coming or going, so it has no direction and no easing. */
  steady?: boolean
  /** It only makes sense for one layer, or only for the layers of a group. */
  alone?: boolean
  children?: boolean
  /** The part of its length in which `progress` runs. */
  share?: number
  /** Another layer that it presses, and when, in seconds from its beginning. */
  // biome-ignore lint: settings are checked against `params` before they get here
  touches?(params: any, duration: number): { layer: string; at: number } | null
  /** How long after its end it still changes something, in seconds. */
  // biome-ignore lint: settings are checked against `params` before they get here
  after?(params: any): number
  evaluate(u: LayerInfo): Partial<LayerState>
  /** Plays the layer's keyframes at another time: from seconds since the move began to seconds since the layer began. */
  // biome-ignore lint: settings are checked against `params` before they get here
  time?(t: number, params: any): number
}

export const number = (name: string, label: string, value: number, min: number, max: number): Param => ({ name, label, type: 'number', default: value, min, max })
export const color = (name: string, label: string, value: string): Param => ({ name, label, type: 'color', default: value })
export const boolean = (name: string, label: string, value: boolean): Param => ({ name, label, type: 'boolean', default: value })
export const choice = (name: string, label: string, choices: string[], value = choices[0]!): Param => ({ name, label, type: 'choice', default: value, choices })
export const layer = (name: string, label: string): Param => ({ name, label, type: 'layer', default: '' })
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

/** What an effect may use while drawing. All sizes here are output pixels; multiply project pixels by `k`. */
export type EffectDraw = {
  e: Engine
  s: Scope
  /** Empty canvas the effect draws its result on. */
  c: Canvas
  /** The only area worth drawing, as left, top, right, bottom. `c` is already limited to it. */
  clip: Float32Array
  image: Image
  /** What is drawn under the layer so far, for effects that ask for it. */
  behind?: Image
  w: number
  h: number
  k: number
  /** Seconds into the layer. */
  time: number
  seed: number
}
/** How one scene gives way to the next. `view` moves everything of a scene but its background while it is drawn, so that it stays sharp. */
export type Transition = { id: string; name: string; description: string; tags: string[]; params: Param[]
  // biome-ignore lint: settings are checked against `params` before they get here
  view?(side: 'out' | 'in', progress: number, params: any): Mat
  // biome-ignore lint: settings are checked against `params` before they get here
  draw(x: TransitionDraw, params: any): void
}
/** Both pictures fill the frame. `time` is in seconds of the project. */
export type TransitionDraw = Omit<EffectDraw, 'image'> & { from: Image; to: Image; progress: number }
export type Effect = { id: string; name: string; description: string; tags: string[]; params: Param[]
  /** How many project pixels beyond the layer's picture it can draw. Without it the whole frame is processed. */
  // biome-ignore lint: settings are checked against `params` before they get here
  reach?(params: any, width: number, height: number): number
  /** It looks through the layer at what is drawn under it. */
  behind?: true
} & (
  /** `fills` marks a smooth colour field that ignores the picture except its shape, so it can be drawn small and enlarged. */
  | { sksl: string; fills?: boolean }
  // biome-ignore lint: settings are checked against `params` before they get here
  | { draw(x: EffectDraw, params: any): void }
)
