import { boolean, color, type Move } from '../types.ts'

export const typewriter: Move = {
  id: 'typewriter', name: 'Typewriter', tags: ['typing', 'code', 'terminal', 'cursor', 'caret', 'ui'],
  description: 'Characters switch on one by one with no fade. An optional caret leads them. Good for prompts, code and form fields.',
  params: [boolean('caret', 'Show a caret', false), color('caretColor', 'Caret colour', '#ffffff')],
  defaults: { overlap: 0, ease: 'linear' },
  evaluate: ({ progress, params }) => ({
    opacity: progress > 0 ? 1 : 0, caret: params.caret && progress > 0 && progress < 1 ? params.caretColor : null,
  }),
}
