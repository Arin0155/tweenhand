import type { LayerMove, Param } from '../types.ts'
import { cardStack } from './cardStack.ts'
import { cursor } from './cursor.ts'
import { drawOn } from './drawOn.ts'
import { fade } from './fade.ts'
import { flip } from './flip.ts'
import { follow } from './follow.ts'
import { loop } from './loop.ts'
import { pop } from './pop.ts'
import { press } from './press.ts'
import { slide } from './slide.ts'
import { wiggle } from './wiggle.ts'
import { wipe } from './wipe.ts'
import { zoomTo } from './zoomTo.ts'

const TURNS: Param[] = [
  { name: 'direction', label: 'Direction', type: 'choice', default: 'in', choices: ['in', 'out'] },
  { name: 'ease', label: 'Easing: auto, a name, or a curve', type: 'ease', default: 'auto' },
]
const EACH: Param[] = [
  { name: 'each', label: 'On a group: move it as a whole, or its layers in turn', type: 'choice', default: 'layer', choices: ['layer', 'children'] },
  { name: 'order', label: 'Order', type: 'choice', default: 'forward', choices: ['forward', 'backward', 'center', 'edges', 'random'] },
  { name: 'overlap', label: 'Overlap (0 one by one, 1 together)', type: 'number', default: 0.8, min: 0, max: 1 },
]
export const layerMoves: LayerMove[] = [
  fade, slide, pop, flip, wipe, drawOn, wiggle, loop, follow, cursor, press, cardStack, zoomTo,
].map((m) => ({ ...m, params: [...m.params, ...(m.steady ? [] : TURNS.map((c) => (c.name === 'ease' ? { ...c, default: m.defaults?.ease ?? c.default } : c))), ...(m.for === 'camera' || m.alone ? [] : m.children ? EACH.slice(1) : EACH)] }))
