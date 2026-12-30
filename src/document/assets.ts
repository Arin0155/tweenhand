import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { type Engine, mover } from '../engine/skia.ts'
import { freeSpace, lacking, probeSound, RESERVE, SOUNDS } from './ffmpeg.ts'
import { probe, RECORDINGS } from './recordings.ts'
import { type Drawing, readSvg } from './svg.ts'

/** The only places outside a project that fonts may come from. */
export const FONT_FOLDERS = ['/System/Library/Fonts', '/Library/Fonts', join(homedir(), 'Library/Fonts')]
export const PICTURES = ['.png', '.jpg', '.jpeg', '.webp'], FONTS = ['.ttf', '.otf'], DRAWINGS = ['.svg']

export type Imported = { path: string; kind: 'picture' | 'font' | 'drawing' | 'recording' | 'sound'; width?: number; height?: number; /** Of a recording or a sound. */ seconds?: number; /** What a drawing holds that cannot be used. */ leftOut?: string[] }
/** The shapes of an SVG file. Throws with a reason when there are none to use. */
export async function openDrawing(e: Pick<Engine, 'ck'>, file: string): Promise<Drawing> {
  const info = await lstat(file)
  if (!info.isFile()) throw new Error('only ordinary files can be read')
  if (info.size > 2e6) throw new Error('the SVG is larger than 2 MB')
  return readSvg(await readFile(file, 'utf8'), mover(e.ck))
}
/** Copies a picture, a drawing, a recording, a sound or a font into a project's assets folder, never over a file that is there. Gives the path to use in the project. */
export async function importAsset(e: Pick<Engine, 'ck' | 'image' | 'fontBytes'>, dir: string, file: string): Promise<Imported> {
  const ext = extname(file).toLowerCase(), name = basename(file), kind = PICTURES.includes(ext) ? 'picture' : DRAWINGS.includes(ext) ? 'drawing' : RECORDINGS.includes(ext) ? 'recording' : SOUNDS.includes(ext) ? 'sound' : 'font', all = [...PICTURES, ...DRAWINGS, ...RECORDINGS, ...SOUNDS, ...FONTS]
  const info = await lstat(file).catch(() => null)
  if (!info) throw new Error(`no file at ${file}`)
  if (!info.isFile() || name.startsWith('.')) throw new Error('only ordinary, visible files can be imported')
  if (!all.includes(ext)) throw new Error(`only ${all.join(', ')} files can be imported`)
  if (kind !== 'recording' && kind !== 'sound' && info.size > 100e6) throw new Error('the file is larger than 100 MB')
  const picture = kind === 'picture' ? e.image(file) : null
  const drawing = kind === 'drawing' ? await openDrawing(e, file) : null
  if (kind === 'picture' ? !picture : kind === 'font' && !e.fontBytes(file)) throw new Error(`${name} cannot be read as a ${kind}`)
  const film = kind === 'recording' ? await probe(file) : null, sound = kind === 'sound' ? await probeSound(file) : null, free = film ? await freeSpace(dir) : 0
  if (film && free < info.size + RESERVE) throw lacking(free, info.size + RESERVE)
  const stem = name.slice(0, -ext.length).replace(/[^\w.-]+/g, '-')
  await mkdir(join(dir, 'assets'), { recursive: true })
  for (let n = 1; ; n++) {
    const path = `assets/${stem}${n > 1 ? `-${n}` : ''}${ext}`
    try {
      await copyFile(file, join(dir, path), constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw err
    }
    return { path, kind, ...(picture && { width: picture.width(), height: picture.height() }), ...(sound && { seconds: sound.seconds }), ...(film && { width: film.width, height: film.height, seconds: film.seconds }), ...(drawing && { width: drawing.width, height: drawing.height, leftOut: drawing.leftOut }) }
  }
}
