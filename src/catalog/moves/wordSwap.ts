import { choice, type Move, number } from '../types.ts'

const listed = (list: string) => list.split(',').map((x) => x.trim()).filter(Boolean)
export const wordSwap: Move = {
  id: 'wordSwap', name: 'Word swap', tags: ['replace', 'rotate', 'headline', 'cycle', 'flip', 'words', 'saas'],
  description: 'Swaps the chosen words for others, one after the other, and the rest of the line makes room. It ends on the last of them.',
  params: [{ name: 'list', label: 'Swaps them for (with commas)', type: 'string', default: '' }, choice('style', 'How', ['roll', 'fade', 'blur']), number('hold', 'Part of the time each one stands still', 0.6, 0, 0.95)],
  fixed: { unit: 'word', order: 'forward', overlap: 1, direction: 'in' },
  defaults: { ease: 'smooth' },
  needs: (text, { list }) => (!listed(list).length ? 'has no words in its "list" to swap to' : text ? null : 'has no words to swap; look at its "words"'),
  phrase({ text, time, duration, params }) {
    const all = [text, ...listed(params.list)], steps = all.length - 1
    if (!steps || time <= 0) return null
    const at = Math.min(steps, (time / duration) * steps + 1e-9), n = Math.min(steps - 1, Math.floor(at))
    return { before: all[n]!, after: all[n + 1]!, mix: Math.min(1, Math.max(0, (at - n - params.hold) / (1 - params.hold))) }
  },
  evaluate: () => ({}),
}
