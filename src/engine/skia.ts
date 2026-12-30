import type { Canvas, CanvasKit, GrDirectContext, Image, Surface } from 'canvaskit-wasm'

export type Scope = { use<T extends { delete(): void }>(o: T): T }

/** Frees everything made inside, newest first, even when drawing throws. */
export function withScope<R>(job: (s: Scope) => R): R {
  const made: { delete(): void }[] = []
  try {
    return job({ use: (o) => (made.push(o), o) })
  } finally {
    for (const o of made.reverse()) 'dispose' in o ? (o as Surface).dispose() : o.delete() // delete() alone would leak a surface's pixels
  }
}

/** The pictures of a recording, one for each frame of the project, in two sizes: full/000000.jpg and half/000000.jpg. */
export type Frames = { folder: string; fps: number; count: number; width: number; height: number; seconds: number }

/** How the engine reads from disk, which differs between Node and the app's window. */
export type Files = {
  read(path: string): Uint8Array | null
  /** Changes when the file changes; 0 when there is no file. */
  stamp(path: string): number
  /** Names in a folder, or [] when there is none. */
  list(folder: string): string[]
  /** The pictures of a recording, or null while they are not ready. */
  frames(path: string, fps: number): Frames | null
}
export type Engine = {
  ck: CanvasKit
  files: Files
  /** The graphics chip, or null when drawing on the processor. */
  chip: GrDirectContext | null
  /** Bytes of a font file, or null when it cannot be read as a font. The same object until the file changes. */
  fontBytes(path: string): ArrayBuffer | null
  /** A picture, or a half, a quarter, … of it that is still at least `scale` of its full size: shrinking further from there keeps fine lines even. */
  image(path: string, scale?: number): Image | null
  /** One picture of a recording, scaled as `image` does. Null while there is none. */
  frame(frames: Frames, n: number, scale: number): Image | null
  /** Runs `job` on a reusable transparent surface. */
  withSurface<R>(w: number, h: number, job: (s: Surface, c: Canvas) => R): R
  /** A new surface, for the caller to dispose of. */
  makeSurface(w: number, h: number): Surface
}

/** Pictures of recordings that are kept in memory. */
const SHOTS = 8

export function createEngine(ck: CanvasKit, files: Files, chip: GrDirectContext | null): Engine {
  const fonts = new Map<string, { stamp: number; bytes: ArrayBuffer | null }>()
  const images = new Map<string, { stamp: number; sizes: Image[] }>()
  const pool = new Map<string, Surface[]>(), used = new Set<string>()
  const shots = new Map<string, Image>()
  let depth = 0

  function makeSurface(w: number, h: number): Surface {
    const s = chip ? ck.MakeRenderTarget(chip, w, h) : ck.MakeSurface(w, h)
    if (!s) throw new Error(`could not make a ${w}x${h} drawing surface`)
    return s
  }
  function withSurface<R>(w: number, h: number, job: (s: Surface, c: Canvas) => R): R {
    const key = `${w}x${h}`, free = pool.get(key) ?? []
    pool.set(key, free)
    const s = free.pop() ?? makeSurface(w, h)
    used.add(key)
    depth++
    const c = s.getCanvas(), saved = c.save()
    c.clear(ck.TRANSPARENT)
    try {
      return job(s, c)
    } finally {
      c.restoreToCount(saved)
      free.push(s)
      if (--depth === 0) {
        // A frame is done. Sizes it had no use for would otherwise pile up until memory runs out.
        for (const [size, old] of pool)
          if (!used.has(size)) {
            for (const x of old) x.dispose()
            pool.delete(size)
          }
        used.clear()
      }
    }
  }
  function half(from: Image): Image {
    const w = Math.ceil(from.width() / 2), h = Math.ceil(from.height() / 2), small = makeSurface(w, h)
    small.getCanvas().drawImageRectOptions(from, ck.XYWHRect(0, 0, from.width(), from.height()), ck.XYWHRect(0, 0, w, h), ck.FilterMode.Linear, ck.MipmapMode.None)
    const image = small.makeImageSnapshot()
    small.dispose()
    return image
  }

  return {
    ck,
    files,
    chip,
    withSurface,
    makeSurface,
    frame(f, n, scale) {
      const steps = scale < 1 ? Math.min(6, Math.floor(Math.log2(1 / Math.max(scale, 1e-6)))) : 0, name = `${f.folder}/${steps ? 'half' : 'full'}/${String(n).padStart(6, '0')}.jpg`, key = `${name}/${steps}`
      let shot = shots.get(key) ?? null
      if (!shot) {
        const bytes = files.read(name)
        shot = bytes && ck.MakeImageFromEncoded(bytes)
        for (let i = 1; shot && i < steps && Math.max(shot.width(), shot.height()) > 1; i++) {
          const large = shot
          shot = half(large)
          large.delete()
        }
        if (!shot) return null
      }
      // The one that was used last stands at the end.
      shots.delete(key)
      shots.set(key, shot)
      for (const [old, x] of shots) {
        if (shots.size <= SHOTS) break
        x.delete()
        shots.delete(old)
      }
      return shot
    },
    fontBytes(path) {
      const stamp = files.stamp(path), old = fonts.get(path)
      if (old?.stamp === stamp) return old.bytes
      let bytes: ArrayBuffer | null = null
      const b = stamp ? files.read(path) : null
      if (b) {
        bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer
        const face = ck.Typeface.MakeTypefaceFromData(bytes)
        if (!face) bytes = null
        face?.delete()
      }
      fonts.set(path, { stamp, bytes })
      return bytes
    },
    image(path, scale = 1) {
      const stamp = files.stamp(path)
      let known = images.get(path)
      if (known?.stamp !== stamp) {
        for (const x of known?.sizes ?? []) x.delete()
        const bytes = stamp ? files.read(path) : null, full = bytes && ck.MakeImageFromEncoded(bytes)
        images.set(path, (known = { stamp, sizes: full ? [full] : [] }))
      }
      const { sizes } = known!
      if (!sizes.length) return null
      const n = scale < 1 ? Math.min(12, Math.floor(Math.log2(1 / Math.max(scale, 1e-6)))) : 0
      while (sizes.length <= n && Math.max(sizes.at(-1)!.width(), sizes.at(-1)!.height()) > 1) sizes.push(half(sizes.at(-1)!))
      return sizes[Math.min(n, sizes.length - 1)]!
    },
  }
}

export function rgbaInfo(ck: CanvasKit, width: number, height: number, alpha: 'Unpremul' | 'Premul' | 'Opaque' = 'Unpremul') {
  return { width, height, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType[alpha], colorSpace: ck.ColorSpace.SRGB }
}

function encode(e: Engine, rgba: Uint8Array, w: number, h: number, format: 'PNG' | 'JPEG', quality: number): Uint8Array {
  return withScope((s) => {
    const image = e.ck.MakeImage(rgbaInfo(e.ck, w, h), rgba, w * 4)
    if (!image) throw new Error('could not encode the image')
    const bytes = s.use(image).encodeToBytes(e.ck.ImageFormat[format], quality)
    if (!bytes) throw new Error('could not encode the image')
    return bytes
  })
}
export const encodePng = (e: Engine, rgba: Uint8Array, w: number, h: number) => encode(e, rgba, w, h, 'PNG', 100)
export const encodeJpeg = (e: Engine, rgba: Uint8Array, w: number, h: number, quality = 85) => encode(e, rgba, w, h, 'JPEG', quality)
/** Moves path data by an SVG matrix (a, b, c, d, e, f) and measures it. Null when it cannot be read or is empty. */
export const mover = (ck: CanvasKit) => (text: string, [a, b, c, d, e, f]: number[]): { path: string; box: number[] } | null => withScope((s) => {
  const read = ck.Path.MakeFromSVGString(text)
  if (!read) return null
  const made = new ck.PathBuilder()
  made.addPath(s.use(read), a!, c!, e!, b!, d!, f!, 0, 0, 1)
  const path = s.use(made.detachAndDelete())
  return path.isEmpty() ? null : { path: path.toSVGString(), box: [...path.computeTightBounds()] }
})
