import type { LetterKeys } from './schema.ts'

const letters = new Intl.Segmenter('en', { granularity: 'grapheme' }), spelled = new Map<string, string[]>()
/** The characters that can be seen, in the order in which the layout counts them. */
export function characters(text: string): string[] {
  let all = spelled.get(text)
  if (!all) {
    if (spelled.size > 500) spelled.clear()
    spelled.set(text, (all = [...letters.segment(text)].map((x) => x.segment).filter((x) => /\S/.test(x))))
  }
  return all
}

/** Which characters of `a` stay in `b`: for each one of `b` its place in `a`, or -1. */
function stay(a: string[], b: string[]): number[] {
  let head = 0, tail = 0
  while (head < Math.min(a.length, b.length) && a[head] === b[head]) head++
  while (tail < Math.min(a.length, b.length) - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++
  const n = a.length - head - tail, m = b.length - head - tail, out = b.map((_, j) => (j < head ? j : j >= b.length - tail ? j - b.length + a.length : -1))
  // Comparing every letter with every other takes too long for whole pages that were rewritten.
  if (n * m > 4e6 || !n || !m) return out
  const longest = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) longest[i]![j] = a[head + i] === b[head + j] ? longest[i + 1]![j + 1]! + 1 : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!)
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[head + i] === b[head + j]) out[head + j++] = head + i++
    else if (longest[i + 1]![j]! >= longest[i]![j + 1]!) i++
    else j++
  }
  return out
}

/** The animation of each letter after the words changed. Letters that stay keep theirs; new ones copy the nearest one before them. */
export function reletter(before: string, after: string, own: LetterKeys[]): LetterKeys[] {
  if (!own.length) return []
  const b = characters(after), from = stay(characters(before), b).map((i) => (own[i] ? i : -1)), taken = new Set(own.map((x) => x.id))
  // When nothing stays, the new words come in the way the old ones did.
  const none = from.every((i) => i < 0), first = from.find((i) => i >= 0) ?? 0
  let last = first, n = 0
  const fresh = () => {
    while (taken.has(`c${n}`)) n++
    taken.add(`c${n}`)
    return `c${n}`
  }
  return from.map((i, j) => {
    if (i >= 0) return own[(last = i)]!
    if (none && own[j]) return own[j]!
    return { ...own[none ? own.length - 1 : last]!, id: fresh() }
  })
}
