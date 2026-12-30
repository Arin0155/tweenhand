import { type Move, number } from '../types.ts'

/** A number as it is written: which characters are its digits, and how it is grouped. */
type Written = { start: number; end: number; whole: number[]; part: number[]; group: string; value: number; sign: number }
const NUMBER = /\d[\d.,]*\d|\d/g
/** The numbers in a text, with places counted in characters that are not spaces. */
function numbers(chars: string[], text: string): Written[] {
  return [...text.matchAll(NUMBER)].map((found) => {
    const s = found[0], start = [...text.slice(0, found.index).replace(/\s/g, '')].length, marks = [...s.matchAll(/[.,]/g)], last = marks.at(-1)
    // "12,480" is grouped, "1.5" and "2,75" are not, and in "1.234.567" the same mark comes twice.
    const decimal = last && marks.filter((m) => m[0] === last[0]).length === 1 && (marks.length > 1 || last[0] === '.' || s.length - last.index !== 4) ? last.index : s.length
    const digits = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i).filter((i) => /\d/.test(s[i]!)).map((i) => start + i)
    const before = chars[start - 1], sign = before && /[-−]/.test(before) && !/[\p{L}\d]/u.test(chars[start - 2] ?? ' ') ? start - 1 : -1
    const value = Number(`${s.slice(0, decimal).replace(/\D/g, '')}.${s.slice(decimal + 1) || 0}`)
    return { start, end: start + s.length, whole: digits(0, decimal), part: digits(decimal + 1, s.length), group: marks.find((m) => m.index < decimal)?.[0] ?? '', value: sign >= 0 ? -value : value, sign }
  })
}

export const counter: Move = {
  id: 'counter', name: 'Number counter', tags: ['count', 'stats', 'metric', 'price', 'percent', 'roll up', 'data'],
  description: 'Counts to the number written in the text and keeps its format, such as $12,480.50 or 4.8. Nothing around it moves.',
  params: [number('from', 'Counts from', 0, -1e12, 1e12)],
  fixed: { unit: 'char', order: 'forward', overlap: 1 },
  needs: (text) => (/\d/.test(text) ? null : 'has no number to count to; write one in the text'),
  evaluate({ progress, params, layout, text, chars, at }) {
    if (progress === 1) return {}
    const n = numbers(chars, text).find((x) => at < x.end && (at >= x.start || chars.slice(at, x.start).every((c) => !/[\p{L}\d]/u.test(c)) && sameWord(layout, at, x.start)))
    if (!n) return {}
    const now = params.from + (n.value - params.from) * progress, [whole, part = ''] = Math.abs(now).toFixed(n.part.length).split('.') as [string, string?]
    const below = now < 0 && Number(`${whole}.${part}`) > 0, extra = whole.length - n.whole.length, first = n.whole[Math.max(0, -extra)]!
    if (at === n.sign && !below) return { show: '' }
    // What stands before the number stays next to its first digit.
    if (at < n.start) return { x: place(layout, first) - place(layout, n.start) }
    if (at < first) return { show: '' }
    const i = n.whole.indexOf(at)
    if (i < 0) return n.part.includes(at) ? { show: part[n.part.indexOf(at)]! } : {}
    if (at !== first) return { show: whole[i + extra]! }
    // The first digit also takes what there is no place for: more digits, and a minus.
    const more = whole.slice(0, Math.max(0, extra) + 1), rest = whole.length - more.length
    const grouped = n.group ? [...more].map((d, k) => d + (k < more.length - 1 && (more.length - 1 - k + rest) % 3 === 0 ? n.group : '')).join('') : more
    return { show: `${below && n.sign < 0 ? '-' : ''}${grouped}` }
  },
}
const place = (layout: { glyphs: { char: number; x: number }[] }, char: number) => layout.glyphs.find((g) => g.char === char)?.x ?? 0
const sameWord = (layout: { glyphs: { char: number; word: number }[] }, a: number, b: number) => layout.glyphs.find((g) => g.char === a)?.word === layout.glyphs.find((g) => g.char === b)?.word
