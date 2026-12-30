import { choice, type Transition } from '../types.ts'
import { dissolve, middle } from './helpers.ts'

/** The engine carries the paired layers over; this is what happens to the rest. */
export const matchMove: Transition = {
  id: 'matchMove', name: 'Match move', tags: ['morph', 'shared', 'magic move', 'continuity', 'product', 'keynote'],
  description: 'Layers of the old scene become layers of the next one: place, size, turn and colour go over smoothly. Pair them on the scene; everything else fades.',
  params: [choice('rest', 'Everything else', ['fade', 'blur'])],
  draw: (x, { rest }) => (rest === 'blur' ? dissolve(x, middle(x.progress, 0.5), 60 * Math.sin(Math.PI * x.progress)) : dissolve(x, x.progress)),
}
