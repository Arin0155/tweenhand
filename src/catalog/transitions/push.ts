import { choice, number, type Transition } from '../types.ts'

const WAYS: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }
export const push: Transition = {
  id: 'push', name: 'Push', tags: ['slide', 'move', 'swipe', 'carousel', 'ui'],
  description: 'The next scene pushes the old one out of the frame. Good between steps of one story.',
  params: [choice('to', 'Pushes to the', Object.keys(WAYS)), number('gap', 'Gap between them (px)', 0, 0, 4000)],
  draw(x, { to, gap }) {
    const [dx, dy] = WAYS[to]!, wide = (x.w + gap * x.k) * dx, high = (x.h + gap * x.k) * dy
    x.c.drawImage(x.from, wide * x.progress, high * x.progress)
    x.c.drawImage(x.to, wide * (x.progress - 1), high * (x.progress - 1))
  },
}
