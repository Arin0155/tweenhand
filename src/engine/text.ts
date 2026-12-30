import type { Path, Typeface, TypefaceFontProvider } from 'canvaskit-wasm'
import type { Project, TextLayer } from '../document/schema.ts'
import { assetPath } from '../document/paths.ts'
import { valueAt } from './animate.ts'
import { type Mat, multiply, rotate, translate } from './matrix.ts'
import type { Engine } from './skia.ts'

export type Glyph = { id: number; typeface: Typeface; x: number; y: number; width: number; char: number; word: number; line: number
  /** The drawn shape's left, top, right, bottom, measured from x, y. */
  ink: [number, number, number, number] }
export type Line = { baseline: number; top: number; bottom: number; x: number; width: number }
/** The box runs from the top of the first line's capitals to the last baseline. */
export type TextLayout = { glyphs: Glyph[]; width: number; height: number; size: number; capHeight: number; lines: Line[]; missing: string[]; fontMissing: boolean }

export const SYSTEM_FONT = '/System/Library/Fonts/SFNS.ttf'
const EMOJI = ['Emoji fallback', '/System/Library/Fonts/Apple Color Emoji.ttc'] as const
const SCRIPTS = ['Script fallback', '/System/Library/Fonts/Supplemental/Arial Unicode.ttf'] as const
const MAIN = 'Main'
const KEEP = 300

type Cache = { layouts: Map<string, { layout: TextLayout; faces: Typeface[] }>; providers: Map<string, TypefaceFontProvider> }
const caches = new WeakMap<Engine, Cache>()
function cacheOf(e: Engine): Cache {
  let c = caches.get(e)
  if (!c) caches.set(e, (c = { layouts: new Map(), providers: new Map() }))
  return c
}

/** Drops the oldest layouts. Only safe between frames, since drawing holds on to them. */
export function trimLayouts(e: Engine) {
  const { layouts } = cacheOf(e)
  for (const [key, old] of layouts) {
    if (layouts.size <= KEEP) break
    for (const f of old.faces) f.delete()
    layouts.delete(key)
  }
}

export function fontPath(dir: string, p: Project, name: string): string | null {
  if (name === 'System') return SYSTEM_FONT
  const file = p.fonts[name]
  return file === undefined ? null : file.startsWith('/') ? file : assetPath(dir, file)
}

/** Tells apart two states of one font file. */
const fontIds = new WeakMap<ArrayBuffer, number>()
let nextFont = 0
function fontId(e: Engine, file: string): number {
  const bytes = e.fontBytes(file)
  if (!bytes) return -1
  if (!fontIds.has(bytes)) fontIds.set(bytes, nextFont++)
  return fontIds.get(bytes)!
}

function provider(e: Engine, file: string, extra: readonly (readonly [string, string])[]): TypefaceFontProvider {
  const { providers } = cacheOf(e), key = [file, fontId(e, file), ...extra.map((x) => x[0])].join('|')
  let made = providers.get(key)
  if (!made) {
    made = e.ck.TypefaceFontProvider.Make()
    for (const [family, path] of [[MAIN, file], ...extra] as const) {
      const bytes = e.fontBytes(path)
      if (bytes) made.registerFont(bytes, family)
    }
    providers.set(key, made)
  }
  return made
}

const words = new Intl.Segmenter('en', { granularity: 'grapheme' })
const utf8 = new TextEncoder()

export function layoutText(e: Engine, dir: string, p: Project, l: TextLayer, t: number, weightOverride?: number): TextLayout {
  const { ck } = e, size = Math.max(0.01, valueAt(l.size, t)), weight = Math.round(weightOverride ?? valueAt(l.weight, t)), tracking = valueAt(l.tracking, t)
  const wanted = fontPath(dir, p, l.font), fontMissing = !wanted || !e.fontBytes(wanted), file = fontMissing ? SYSTEM_FONT : wanted
  const key = JSON.stringify([l.text, file, fontId(e, file), fontMissing, size.toFixed(3), weight, tracking.toFixed(3), l.leading, l.align, l.width])
  const { layouts } = cacheOf(e), hit = layouts.get(key)
  if (hit) return hit.layout

  const gap = (tracking / 1000) * size
  const shape = (text: string, extra: readonly (readonly [string, string])[]) => {
    const style = new ck.ParagraphStyle({
      textAlign: ck.TextAlign.Left,
      textStyle: {
        color: ck.BLACK, fontSize: size, letterSpacing: gap,
        fontFamilies: [MAIN, ...extra.map((x) => x[0])],
        fontVariations: [{ axis: 'wght', value: weight }, { axis: 'opsz', value: size }],
      },
    })
    const b = ck.ParagraphBuilder.MakeFromFontProvider(style, provider(e, file, extra))
    b.addText(text)
    const para = b.build()
    b.delete()
    para.layout(l.width ?? 1e6)
    return para
  }

  const faces: Typeface[] = [], glyphs: Glyph[] = [], lines: Line[] = [], missing = new Set<string>()
  let char = -1, word = -1, up = size * 0.9, down = size * 0.22
  for (const hard of l.text.split('\n')) {
    let extra: (readonly [string, string])[] = []
    let para = shape(hard, extra)
    for (const fallback of [SCRIPTS, EMOJI]) {
      if (!para.unresolvedCodepoints().length || !e.files.stamp(fallback[1])) continue
      para.delete()
      // Emoji first: the script font holds plain black versions of some of them.
      extra = [fallback, ...extra]
      para = shape(hard, extra)
    }
    for (const c of para.unresolvedCodepoints()) missing.add(String.fromCodePoint(c))

    // Skia reports positions in UTF-8 bytes; map each byte to its visible character and word.
    const charAt: number[] = [], wordAt: number[] = []
    let inWord = false
    for (const { segment } of words.segment(hard)) {
      const space = /^\s+$/.test(segment)
      if (!space) {
        char++
        if (!inWord) word++
      }
      inWord = !space
      for (let i = utf8.encode(segment).length; i > 0; i--) {
        charAt.push(space ? -1 : char)
        wordAt.push(word)
      }
    }
    const shaped = para.getShapedLines()
    if (!shaped.length) lines.push({ baseline: 0, top: 0, bottom: 0, x: 0, width: 0 })
    for (const line of shaped) {
      if (!extra.length) [up, down] = [line.baseline - line.top, line.bottom - line.baseline]
      const row = lines.length
      let width = 0
      for (const run of line.runs) {
        faces.push(run.typeface)
        const font = new ck.Font(run.typeface, size), ink = font.getGlyphBounds(run.glyphs)
        font.delete()
        run.glyphs.forEach((id, i) => {
          const x = run.positions[2 * i]!, c = charAt[run.offsets[i]!] ?? -1
          if (c < 0) return
          // Skia puts half the letter spacing on each side; keep it only between letters.
          const g = { id, typeface: run.typeface, x: x - gap / 2, y: 0, width: run.positions[2 * i + 2]! - x - gap, char: c, word: wordAt[run.offsets[i]!]!, line: row, ink: [ink[4 * i]!, ink[4 * i + 1]!, ink[4 * i + 2]!, ink[4 * i + 3]!] as Glyph['ink'] }
          glyphs.push(g)
          width = Math.max(width, g.x + g.width)
        })
      }
      lines.push({ baseline: 0, top: 0, bottom: 0, x: 0, width })
    }
    para.delete()
  }

  let capHeight = size * 0.72
  const first = glyphs[0]
  if (first) {
    const font = new ck.Font(first.typeface, size), h = font.getGlyphIDs('H')
    if (h[0]) capHeight = -font.getGlyphBounds(h)[1]! || capHeight
    font.delete()
  }
  const width = l.width ?? Math.max(0, ...lines.map((x) => x.width)), share = { left: 0, center: 0.5, right: 1 }[l.align]
  lines.forEach((x, i) => {
    x.baseline = capHeight + i * l.leading * size
    x.top = x.baseline - up
    x.bottom = x.baseline + down
    x.x = (width - x.width) * share
  })
  for (const g of glyphs) {
    g.x += lines[g.line]!.x
    g.y = lines[g.line]!.baseline
  }
  const layout = { glyphs, width, height: lines.at(-1)!.baseline, size, capHeight, lines, missing: [...missing], fontMissing }
  layouts.set(key, { layout, faces })
  return layout
}

/** Runs a job with a path, or gives null when it is not one that a line can stand on. */
function onPath<T>(e: Engine, d: string, job: (path: Path) => T): T | null {
  const path = e.ck.Path.MakeFromSVGString(d)
  if (!path) return null
  try {
    return path.isEmpty() ? null : job(path)
  } finally {
    path.delete()
  }
}
/** Width and height of a path that begins at 0, 0. */
export const pathSize = (e: Engine, d: string): [number, number] | null => onPath(e, d, (path) => { const b = path.computeTightBounds(); return [b[2]!, b[3]!] })
/**
 * Where a path takes each letter of a text, from its straight place, before any move. Null for letters that the path has no room for,
 * and as a whole when the text has no path. Letters stand on it with the middle of their baseline. `xs` are their places when not those of the layout.
 */
export function alongPath(e: Engine, layout: TextLayout, l: TextLayer, t: number, xs: number[] | null): (Mat | null)[] | null {
  if (!l.along) return null
  const { offset } = l.along
  return onPath(e, valueAt(l.along.path, t), (path) => {
    const walk = new e.ck.ContourMeasureIter(path, false, 1), way = walk.next()
    walk.delete()
    if (!way) return null
    const length = way.length(), closed = way.isClosed(), base = layout.lines[0]!.baseline
    const from = valueAt(offset, t) * length + (length - layout.width) * { left: 0, center: 0.5, right: 1 }[l.align]
    const out = layout.glyphs.map((g, i): Mat | null => {
      const mid = (xs?.[i] ?? g.x) + g.width / 2, at = from + mid
      // Once round is enough: on a closed path what is longer would lie on top of the beginning.
      if (closed ? mid < (layout.width - length) / 2 || mid > (layout.width + length) / 2 : at < 0 || at > length) return null
      const [x, y, dx, dy] = way.getPosTan(closed ? ((at % length) + length) % length : at) as unknown as [number, number, number, number]
      return multiply(translate(x, y), rotate('z', (Math.atan2(dy, dx) * 180) / Math.PI), translate(-mid, -base))
    })
    way.delete()
    return out
  })
}

export type Caret = { x: number; top: number; bottom: number }
/** Where the text cursor stands before each unit of the text, and after the last one, measured from the top left of the text's box. */
export function carets(layout: TextLayout, text: string): Caret[] {
  const out: Caret[] = [], space = layout.size * 0.25
  let char = 0, row = 0
  for (const hard of text.split('\n')) {
    const line = layout.lines[row]!
    let now: Caret = { x: line.x, top: line.top, bottom: line.bottom }
    for (const { segment } of words.segment(hard)) {
      const blank = /^\s+$/.test(segment), own = blank ? [] : layout.glyphs.filter((g) => g.char === char)
      if (!blank) char++
      let next = blank ? { ...now, x: now.x + space } : now
      if (own.length) {
        row = own[0]!.line
        const { top, bottom } = layout.lines[row]!
        now = { x: Math.min(...own.map((g) => g.x)), top, bottom }
        next = { ...now, x: Math.max(...own.map((g) => g.x + g.width)) }
      }
      for (let i = 0; i < segment.length; i++) out.push(now)
      now = next
    }
    out.push(now)
    row++
  }
  return out
}
