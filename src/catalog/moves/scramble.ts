import { choice, type Move, number } from '../types.ts'

/** Narrow, usual and wide ones. A letter flickers through others of its own width, so that they do not lie on each other. */
const SETS = { letters: ['fijlrt', 'abcdeghknopqsuvxyz', 'mw'], numbers: ['1', '023456789', '023456789'], symbols: ['!/:;', '#&$*+=<>?', '%@'] }
const width = (char: string) => (/[fijlrtIJ1.,:;'!|()[\]-]/.test(char) ? 0 : /[mwMW@%]/.test(char) ? 2 : 1)
export const scramble: Move = {
  id: 'scramble', name: 'Scramble', tags: ['decode', 'glitch', 'hacker', 'random', 'cipher', 'tech', 'ai'],
  description: 'Every letter flickers through others, and then they settle one by one. Letters keep their places, so the line does not move.',
  params: [choice('set', 'Flickers through', Object.keys(SETS)), number('speed', 'Changes a second', 20, 1, 60)],
  defaults: { ease: 'linear' },
  evaluate({ progress, time, duration, params, char, random }) {
    if (progress >= 1) return {}
    if (params.direction === 'out' ? time >= duration : time < 0) return { opacity: 0 }
    const set = SETS[params.set as keyof typeof SETS][width(char)]!, now = set[Math.floor(random(`tick${Math.floor(time * params.speed)}`) * set.length)]!
    return { show: char === char.toLowerCase() ? now : now.toUpperCase() }
  },
}
