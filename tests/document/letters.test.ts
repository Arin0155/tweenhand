import { applyCommands } from '../../src/document/commands.ts'
import { reletter } from '../../src/document/letters.ts'
import type { LetterKeys, TextLayer } from '../../src/document/schema.ts'
import { scene } from '../helpers/image.ts'

type Marked = LetterKeys & { mark: string }
const marked = (s: string) => [...s].map((mark, i) => ({ id: `c${i}`, mark })) as Marked[]
const marks = (l: LetterKeys[]) => (l as Marked[]).map((x) => x.mark).join('')

test('changing words keeps the animation of the letters that stay', () => {
  const l = reletter('Ship it', 'Shop it now', marked('Shipit'))
  expect(marks(l)).toBe('Shhpitttt') // new letters copy the nearest one before them
  expect(new Set(l.map((x) => x.id)).size).toBe(9)
  expect(l.map((x) => x.id)).toEqual(expect.arrayContaining(['c0', 'c1', 'c3', 'c4', 'c5']))
})
test('letters put in front copy the first one', () => expect(marks(reletter('it', 'Ship it', marked('it')))).toBe('iiiiit'))
test('emptying the text and writing again does not throw', () => {
  expect(reletter('', 'New', [])).toHaveLength(0)
  expect(reletter('Old', '', marked('Old'))).toHaveLength(0)
})
test('a very long text is quick', () => {
  const long = 'abcdefghij '.repeat(1500), began = performance.now()
  expect(reletter(long, `${[...long].reverse().join('')}x`, marked(long.replace(/ /g, '')))).toHaveLength(15001)
  expect(performance.now() - began).toBeLessThan(1500)
})
test('a command that changes the words takes the letters along, unless it brings its own', () => {
  const p = scene([{ type: 'text', text: 'Ab', letters: [{ id: 'a', x: 1 }, { id: 'b', x: 2 }] }]), letters = (set: object) => (applyCommands(p, [{ op: 'setLayer', layer: 'l0', set }]).scenes[0]!.layers[0] as TextLayer).letters.map((x) => x.x)
  expect(letters({ text: 'Abc' })).toEqual([1, 2, 2])
  expect(letters({ text: 'b' })).toEqual([2])
  expect(letters({ text: 'Abc', letters: [] })).toEqual([])
  expect(letters({ size: 20 })).toEqual([1, 2])
})
