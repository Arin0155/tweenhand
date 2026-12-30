import { choice, clamp01, type LayerMove } from '../types.ts'
import { uncovered } from './wipe.ts'

export const drawOn: LayerMove = {
  id: 'drawOn', name: 'Draw on', for: 'layer', tags: ['line', 'stroke', 'trim', 'path', 'draw', 'underline', 'arrow', 'check'],
  description: 'Draws the line of a shape from one end to the other, as with a pen, and lets its fill come up behind it. Layers without a line are wiped in.',
  params: [choice('from', 'From', ['start', 'end', 'middle'])],
  defaults: { ease: 'smooth' },
  evaluate({ progress, params, hasLine }) {
    const p = clamp01(progress)
    if (!hasLine) return { clip: uncovered({ start: 'left', end: 'right' }[params.from as 'start'] ?? 'middle', p) }
    return params.from === 'middle' ? { trimStart: 0.5 - p / 2, trimEnd: 0.5 + p / 2 } : params.from === 'end' ? { trimStart: 1 - p } : { trimEnd: p }
  },
}
