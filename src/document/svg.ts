import { freshId, idsOf } from './arrange.ts'
import type { Command } from './commands.ts'
import type { Project } from './schema.ts'

/** a, b, c, d, e, f as SVG writes them. */
type Matrix = [number, number, number, number, number, number]
/** A path after a matrix, as path data, with its left, top, right and bottom. Null when it cannot be read. */
export type MovePath = (path: string, m: number[]) => { path: string; box: number[] } | null
/** One group and one shape for each element, around the middle of the file's page. */
export type Drawing = { layers: Record<string, unknown>[]; width: number; height: number; leftOut: string[] }

const SHAPES = 500, STEPS = 20_000, DEEP = 100
const fail = (why: string): never => { throw new Error(why) }

// ---------- the text of the file
type Tag = { name: string; at: Record<string, string>; inside: Tag[]; text: string }
const bare = (name: string) => name.replace(/^svg:/, '')
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s: string) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w+));/gi, (all, ten, hex, name) => {
  const code = ten ? Number(ten) : hex ? parseInt(hex, 16) : null
  return code === null ? (NAMED[name] ?? all) : code <= 0x10ffff ? String.fromCodePoint(code) : ''
})
/** Reads the tags. No entities of the file's own, and nothing outside of the text. */
function tags(text: string): Tag {
  if (text.length > 2e6) fail('the SVG is larger than 2 MB')
  const top: Tag = { name: '', at: {}, inside: [], text: '' }, open = [top]
  const until = (s: string, from: number) => { const n = text.indexOf(s, from); return n < 0 ? fail('the SVG is damaged: a tag never ends') : n + s.length }
  for (let i = 0; i < text.length; ) {
    const start = text.indexOf('<', i), here = open.at(-1)!
    if (here.name === 'style') here.text += text.slice(i, start < 0 ? undefined : start)
    if (start < 0) break
    if (text.startsWith('<!--', start)) i = until('-->', start)
    else if (text.startsWith('<![CDATA[', start)) {
      i = until(']]>', start)
      here.text += text.slice(start + 9, i - 3)
    } else if (text.startsWith('<?', start)) i = until('?>', start)
    else if (/^<!doctype/i.test(text.slice(start, start + 9))) {
      const end = until('>', start)
      if (text.slice(start, end).includes('[')) fail('the SVG defines entities of its own, which are not read')
      i = end
    } else {
      let end = start + 1
      for (let quote = ''; ; end++) {
        const ch = text[end] ?? fail('the SVG is damaged: a tag never ends')
        if (quote ? ch === quote : ch === '>') { if (!quote) break; quote = '' } else if (!quote && (ch === '"' || ch === "'")) quote = ch
      }
      const body = text.slice(start + 1, end), name = bare(/^\/?([^\s/]*)/.exec(body)![1]!)
      if (body.startsWith('/')) { if (open.length > 1) open.pop() }
      else {
        const tag: Tag = { name, at: {}, inside: [], text: '' }
        for (const m of body.slice(name.length).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) tag.at[m[1]!] = decode(m[2] ?? m[3]!)
        here.inside.push(tag)
        if (!body.endsWith('/')) open.push(tag)
      }
      i = end + 1
    }
  }
  return top.inside.find((x) => x.name === 'svg') ?? fail('this is not an SVG')
}

// ---------- values
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi
const numbers = (s = '') => (s.match(NUMBER) ?? []).map(Number)
const UNITS: Record<string, number> = { pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, rem: 16 }
/** A length in pixels. A share is one of `whole`. */
function length(s: string | undefined, whole: number, otherwise = 0): number {
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(%|[a-z]*)\s*$/i.exec(s ?? '')
  if (!m) return otherwise
  return Number(m[1]) * (m[2] === '%' ? whole / 100 : (UNITS[m[2]!.toLowerCase()] ?? 1))
}
const portion = (s: string | undefined, otherwise = 1) => Math.min(1, Math.max(0, length(s, 1, otherwise)))
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
]
const on = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
const SAME: Matrix = [1, 0, 0, 1, 0, 0]
function matrix(s = ''): Matrix {
  let all = SAME
  for (const [, what, inside] of s.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = numbers(inside), turn = ((n[0] ?? 0) * Math.PI) / 180, [cx, cy] = [n[1] ?? 0, n[2] ?? 0]
    const next: Matrix | null = what === 'matrix' && n.length === 6 ? (n as Matrix) : what === 'translate' ? [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0] : what === 'scale' ? [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]
      : what === 'rotate' ? times(times([1, 0, 0, 1, cx, cy], [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), 0, 0]), [1, 0, 0, 1, -cx, -cy])
      : what === 'skewX' ? [1, 0, Math.tan(turn), 1, 0, 0] : what === 'skewY' ? [1, Math.tan(turn), 0, 1, 0, 0] : null
    if (next) all = times(all, next)
  }
  return all
}
const COLORS = new Map(('aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32').match(/\w+ \w+/g)!.map((x) => x.split(' ') as [string, string]))
const byte = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
/** As #rrggbb, or #rrggbbaa when it can be seen through. Null for what is no colour. */
function colour(s: string, opacity: number): string | null {
  const v = s.trim().toLowerCase(), named = COLORS.get(v), short = /^#([0-9a-f]{3,4})$/.exec(v)?.[1], hex = named ?? (short ? [...short].map((x) => x + x).join('') : /^#([0-9a-f]{6}(?:[0-9a-f]{2})?)$/.exec(v)?.[1])
  const parts = /^(rgb|hsl)a?\(([^)]*)\)$/.exec(v), list = parts?.[2]!.split(/[\s,/]+/).filter(Boolean) ?? []
  let rgb = hex?.slice(0, 6), alpha = hex?.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1
  if (list.length >= 3) {
    alpha = portion(list[3])
    if (parts![1] === 'rgb') rgb = list.slice(0, 3).map((x) => byte(length(x, 255))).join('')
    else {
      const h = length(list[0], 360), sat = portion(list[1]), light = portion(list[2]), k = (n: number) => (((n + h / 30) % 12) + 12) % 12
      rgb = [0, 8, 4].map((n) => byte(255 * (light - sat * Math.min(light, 1 - light) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))))).join('')
    }
  } else if (v === 'transparent') [rgb, alpha] = ['000000', 0]
  return rgb === undefined ? null : `#${rgb}${alpha * opacity < 1 ? byte(alpha * opacity * 255) : ''}`
}

// ---------- shapes as paths
function pathOf(x: Tag, w: number, h: number): string | null {
  const n = (k: string, whole: number) => length(x.at[k], whole), middle = Math.hypot(w, h) / Math.SQRT2
  const oval = (cx: number, cy: number, rx: number, ry: number) => (rx > 0 && ry > 0 ? `M${cx - rx} ${cy}a${rx} ${ry} 0 1 1 ${2 * rx} 0a${rx} ${ry} 0 1 1 ${-2 * rx} 0Z` : null)
  switch (x.name) {
    case 'path': return x.at.d ?? null
    case 'rect': {
      const [l, t, rw, rh] = [n('x', w), n('y', h), n('width', w), n('height', h)], rx = Math.min(length(x.at.rx ?? x.at.ry, w), rw / 2), ry = Math.min(length(x.at.ry ?? x.at.rx, h), rh / 2)
      if (!(rw > 0 && rh > 0)) return null
      if (!(rx > 0 && ry > 0)) return `M${l} ${t}h${rw}v${rh}h${-rw}Z`
      const arc = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`
      return `M${l + rx} ${t}h${rw - 2 * rx}${arc(rx, ry)}v${rh - 2 * ry}${arc(-rx, ry)}h${2 * rx - rw}${arc(-rx, -ry)}v${2 * ry - rh}${arc(rx, -ry)}Z`
    }
    case 'circle': return oval(n('cx', w), n('cy', h), n('r', middle), n('r', middle))
    case 'ellipse': return oval(n('cx', w), n('cy', h), n('rx', w), n('ry', h))
    case 'line': return `M${n('x1', w)} ${n('y1', h)}L${n('x2', w)} ${n('y2', h)}`
    case 'polyline': case 'polygon': {
      const p = numbers(x.at.points)
      return p.length < 4 ? null : `M${p.slice(0, p.length - (p.length % 2)).join(' ')}${x.name === 'polygon' ? 'Z' : ''}`
    }
  }
  return null
}
const DRAWN = ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']
const SILENT = ['defs', 'title', 'desc', 'metadata', 'style', 'linearGradient', 'radialGradient', 'clipPath', 'mask', 'filter', 'symbol', 'marker', 'pattern', 'script']
/** What goes from an element to those inside it. */
const HANDED = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-rule', 'fill-opacity', 'stroke-opacity', 'color', 'visibility']
type Look = Record<string, string>
const rules = (s: string): Look => Object.fromEntries(s.split(';').flatMap((x) => { const n = x.indexOf(':'); return n < 0 ? [] : [[x.slice(0, n).trim(), x.slice(n + 1).replace(/!important/i, '').trim()]] }))

/** Reads the shapes, colours and gradients of an SVG. Nothing in it is run, and nothing it points to is opened. */
export function readSvg(text: string, move: MovePath): Drawing {
  const svg = tags(text), byId = new Map<string, Tag>(), css: { on: string; look: Look; weight: number }[] = [], leftOut = new Set<string>(), layers: Record<string, unknown>[] = []
  for (const all = [svg]; all.length; ) {
    const x = all.pop()!
    if (x.at.id && !byId.has(x.at.id)) byId.set(x.at.id, x)
    if (x.name === 'style') for (const [, names, body] of x.text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g))
      for (const on of names!.split(',').map((s) => s.trim())) if (/^[.#]?[\w-]+$/.test(on)) css.push({ on, look: rules(body!), weight: on[0] === '#' ? 2 : on[0] === '.' ? 1 : 0 })
    all.push(...x.inside.toReversed())
  }
  css.sort((a, b) => a.weight - b.weight)
  /** Attributes, then the rules of the file, then the element's own style. */
  const lookOf = (x: Tag): Look => {
    const names = (x.at.class ?? '').split(/\s+/).map((c) => `.${c}`)
    return Object.assign({}, x.at, ...css.filter((r) => r.on === x.name || names.includes(r.on) || r.on === `#${x.at.id}`).map((r) => r.look), rules(x.at.style ?? ''))
  }
  const local = (link: string | undefined) => (link?.trim().startsWith('#') ? byId.get(link.trim().slice(1)) : undefined)

  const view = numbers(svg.at.viewBox), boxed = view.length === 4 && view[2]! > 0 && view[3]! > 0, [vx, vy, vw, vh] = (boxed ? view : [0, 0, length(svg.at.width, 0), length(svg.at.height, 0)]) as [number, number, number, number]
  const sized = (s: string | undefined) => (s?.includes('%') ? 0 : length(s, 0))
  let width = sized(svg.at.width) || (sized(svg.at.height) ? (sized(svg.at.height) * vw) / vh : vw), height = sized(svg.at.height) || (vw ? (width * vh) / vw : 0)
  const fit = boxed ? Math.min(width / vw, height / vh) : 1, page: Matrix = [fit, 0, 0, fit, (width - vw * fit) / 2 - vx * fit, (height - vh * fit) / 2 - vy * fit]

  /** A gradient in shares of the shape's box, which is where the project keeps them. */
  function gradient(g: Tag, m: Matrix, inner: number[], outer: number[], look: Look, opacity: number): unknown {
    const line = [g]
    for (let up: Tag | undefined; (up = local(line.at(-1)!.at.href ?? line.at(-1)!.at['xlink:href'])) && !line.includes(up); ) line.push(up)
    const get = (k: string) => line.find((x) => x.at[k] !== undefined)?.at[k], stopped = line.find((x) => x.inside.some((s) => s.name === 'stop'))
    let last = 0
    const stops = (stopped?.inside ?? []).filter((s) => s.name === 'stop').map((s) => {
      const own = lookOf(s), c = own['stop-color'] ?? '#000'
      return { at: (last = Math.max(last, portion(own.offset, 0))), color: colour(c === 'currentColor' ? (look.color ?? '#000') : c, portion(own['stop-opacity']) * opacity) ?? '#000000' }
    })
    if (stops.length < 2) return stops[0] ? { kind: 'solid', color: stops[0].color } : null
    if ((get('spreadMethod') ?? 'pad') !== 'pad') leftOut.add('repeated gradient')
    const own = get('gradientUnits') === 'userSpaceOnUse', [l, t, r, b] = inner as Matrix, [w, h] = own ? [vw || width, vh || height] : [1, 1]
    const full = times(own ? m : times(m, [r - l, 0, 0, b - t, l, t]), matrix(get('gradientTransform'))), n = (k: string, whole: number, share: number) => length(get(k), whole, whole * share)
    const [L, T, R, B] = outer as Matrix, part = ([x, y]: [number, number]) => [(x - L) / (R - L || 1), (y - T) / (B - T || 1)]
    if (g.name === 'linearGradient') {
      const x1 = n('x1', w, 0), y1 = n('y1', h, 0), x2 = n('x2', w, 1), y2 = n('y2', h, 0), from = on(full, x1, y1), to = on(full, x2, y2)
      // The stripes of a gradient lean with the shape. The same stripes come from a line that stands square on them.
      const side = on([full[0], full[1], full[2], full[3], 0, 0], y1 - y2, x2 - x1), long = Math.hypot(...side) || 1, nx = -side[1] / long, ny = side[0] / long, far = (to[0] - from[0]) * nx + (to[1] - from[1]) * ny
      return { kind: 'linear', from: part(from), to: part([from[0] + nx * far, from[1] + ny * far]), stops }
    }
    const cx = n('cx', w, 0.5), cy = n('cy', h, 0.5), centre = on(full, cx, cy), scale = Math.sqrt(Math.abs(full[0] * full[3] - full[1] * full[2])), radius = n('r', Math.hypot(w, h) / Math.SQRT2, 0.5) * scale
    const long = [Math.hypot(full[0], full[1]), Math.hypot(full[2], full[3])] as const
    if (Math.abs(long[0] / long[1] - 1) > 0.02) leftOut.add('stretched round gradient, drawn round')
    return { kind: 'radial', from: part(centre), to: part([centre[0] + radius, centre[1]]), stops }
  }
  function paint(value: string, look: Look, opacity: number, m: Matrix, inner: number[], outer: number[]): unknown {
    const link = /^url\(\s*["']?([^"')]*)["']?\s*\)\s*(.*)$/.exec(value.trim())
    if (link) {
      const g = local(link[1])
      if (g && /^(linear|radial)Gradient$/.test(g.name)) return gradient(g, m, inner, outer, look, opacity)
      if (g) leftOut.add(g.name)
      return link[2] ? paint(link[2], look, opacity, m, inner, outer) : null
    }
    const c = value === 'none' ? null : colour(value.toLowerCase() === 'currentcolor' ? (look.color ?? '#000') : value, opacity)
    return c && { kind: 'solid', color: c }
  }

  let steps = 0
  function walk(x: Tag, handed: Look, m: Matrix, opacity: number, through: Tag[]) {
    if (++steps > STEPS || through.length > DEEP) fail('the SVG holds too much: groups in groups, or parts that repeat each other')
    if (SILENT.includes(x.name) || x.name.includes(':')) return
    const own = lookOf(x)
    if (own.display === 'none') return
    const look = { ...handed }, seen = opacity * portion(own.opacity)
    for (const k of HANDED) if (own[k] !== undefined && own[k] !== 'inherit') look[k] = own[k]
    for (const k of ['filter', 'mask', 'clip-path']) if (own[k] && own[k] !== 'none') leftOut.add(k)
    const here = times(m, matrix(own.transform)), next = [...through, x]
    if (x.name === 'g' || x.name === 'a' || x === svg) return x.inside.forEach((c) => walk(c, look, here, seen, next))
    if (x.name === 'use') {
      const link = x.at.href ?? x.at['xlink:href'], to = local(link)
      if (!to) return void leftOut.add(link?.trim().startsWith('#') ? 'use of something that is not there' : 'link to another file')
      if (through.includes(to)) fail('a part of the SVG uses itself')
      if (to.name === 'symbol') return void leftOut.add('symbol')
      return walk(to, look, times(here, [1, 0, 0, 1, length(x.at.x, vw), length(x.at.y, vh)]), seen, next)
    }
    if (!DRAWN.includes(x.name)) return void leftOut.add(x.name)
    if (look.visibility === 'hidden' || look.visibility === 'collapse') return
    const d = pathOf(x, vw, vh), before = d && move(d, SAME), after = before && move(d, here)
    if (!before || !after) return
    const [l, t, r, b] = after.box as Matrix, wide = length(look['stroke-width'], vw, 1) * Math.sqrt(Math.abs(here[0] * here[3] - here[1] * here[2]))
    const fill = x.name === 'line' ? null : paint(look.fill ?? '#000', look, portion(look['fill-opacity']), here, before.box, after.box)
    const line = (wide > 0 ? paint(look.stroke ?? 'none', look, portion(look['stroke-opacity']), here, before.box, after.box) : null) as { color?: string; stops?: { color: string }[] } | null
    if (!fill && !line) return
    if (line?.stops) leftOut.add('gradient along a line, drawn in its middle colour')
    if (line && look['stroke-dasharray'] && look['stroke-dasharray'] !== 'none') leftOut.add('dashes')
    if (layers.length >= SHAPES) fail(`the SVG has more than ${SHAPES} shapes`)
    layers.push({
      type: 'shape', shape: 'path', id: `shape-${layers.length + 1}`, name: x.at.id || x.name[0]!.toUpperCase() + x.name.slice(1), path: move(d!, times([1, 0, 0, 1, -l, -t], here))!.path, rule: look['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero',
      width: r - l, height: b - t, transform: { x: (l + r) / 2, y: (t + b) / 2, opacity: seen }, fill,
      stroke: line && { width: wide, color: line.color ?? line.stops![line.stops!.length >> 1]!.color, cap: { round: 'round', square: 'square' }[look['stroke-linecap'] ?? ''] ?? 'butt', join: { round: 'round', bevel: 'bevel' }[look['stroke-linejoin'] ?? ''] ?? 'miter' },
    })
  }
  walk(svg, {}, page, 1, [])
  if (!layers.length) fail('the SVG has no shapes that can be read')
  const place = layers as { width: number; height: number; transform: { x: number; y: number } }[]
  let middle = [width / 2, height / 2] as const
  if (!(width > 0 && height > 0)) {
    const least = (k: 'x' | 'y', s: 'width' | 'height') => Math.min(...place.map((l) => l.transform[k] - l[s] / 2)), most = (k: 'x' | 'y', s: 'width' | 'height') => Math.max(...place.map((l) => l.transform[k] + l[s] / 2))
    const [l, t, r, b] = [least('x', 'width'), least('y', 'height'), most('x', 'width'), most('y', 'height')]
    ;[width, height, middle] = [r - l, b - t, [(l + r) / 2, (t + b) / 2]]
  }
  for (const { transform } of place) { transform.x -= middle[0]; transform.y -= middle[1] }
  return { layers: [{ type: 'group', id: 'group', name: svg.at.id || 'SVG' }, ...layers], width, height, leftOut: [...leftOut] }
}

/** Puts a drawing into a scene as one group, no larger than most of the frame and large enough to be seen. */
export function svgCommands(p: Project, scene: string, d: Drawing, name: string, at: [number, number] = [0, 0], from = 1): { commands: Command[]; id: string } {
  const taken = idsOf(p), id = freshId(taken, 'svg'), size = Math.max(d.width, d.height, 1), k = Math.min(Math.max(1, from / size), (p.width * 0.8) / Math.max(d.width, 1), (p.height * 0.8) / Math.max(d.height, 1))
  const [group, ...shapes] = d.layers
  return { id, commands: [
    { op: 'addLayer', scene, layer: { ...group, id, name, transform: { x: Math.round(at[0]), y: Math.round(at[1]), scaleX: k, scaleY: k } } },
    ...shapes.map((l): Command => ({ op: 'addLayer', scene, layer: { ...l, id: freshId(taken, `${id}-shape`), parent: id } })),
  ] }
}
