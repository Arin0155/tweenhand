import { boolean, color, type Move, number } from '../types.ts'

export const typing: Move = {
  id: 'typing', name: 'Typing', tags: ['typewriter', 'prompt', 'search', 'input', 'caret', 'code', 'ui', 'human'],
  description: 'Types like a person, now quicker, now slower, with a caret that blinks before and after. For search fields, prompts and chat. Direction out deletes from the end.',
  params: [number('rhythm', 'Unevenness', 0.5, 0, 1), boolean('caret', 'Show a caret', true), number('blink', 'Blink every (s)', 1.06, 0.1, 10), color('color', 'Caret colour', '#3b82f6')],
  defaults: { overlap: 0, ease: 'linear' },
  evaluate({ index, count, time, duration, params, chance }) {
    const out = params.direction === 'out'
    /** When the nth key is struck. */
    const struck = (n: number) => ((n + chance(`key${n}`) * params.rhythm * 0.95) / count) * duration
    const done = (n: number) => (out ? time < struck(count - 1 - n) : time >= struck(n)), on = done(index), last = on && (index === count - 1 || !done(index + 1))
    const idle = time < 0 ? -time : time - duration, lit = params.caret && (idle < 0 || idle % params.blink < params.blink / 2) ? params.color : null
    return { opacity: on ? 1 : 0, caret: last ? lit : null, caretBefore: index === 0 && !on ? lit : null }
  },
}
