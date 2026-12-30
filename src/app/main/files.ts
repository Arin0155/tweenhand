import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { FONT_FOLDERS } from '../../document/assets.ts'
import { framesOf, recordingsFolder } from '../../document/recordings.ts'
import type { Recorder } from './recorder.ts'

const WINDOW = join(import.meta.dirname, '../renderer')
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' }
const POLICY = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "connect-src 'self'", "img-src 'self' blob: data:", "worker-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')

const within = (file: string, folder: string) => file === folder || file.startsWith(folder + sep)
const answer = (status: number, text: string) => new Response(text, { status })

/** Answers the window's requests: its own pages, and files of the open project, the font folders and the pictures of recordings. */
export async function serve(req: Request, project: string | null, recorder?: Pick<Recorder, 'lost'>): Promise<Response> {
  const url = new URL(req.url)
  if (url.host !== 'bundle') return answer(404, 'no such place')
  const route = url.pathname.slice(1)
  if (route !== 'file' && route !== 'list' && route !== 'frames') {
    const file = resolve(WINDOW, decodeURIComponent(route) || 'index.html')
    if (!within(file, WINDOW)) return answer(403, 'not allowed')
    const body = await readFile(file).catch(() => null)
    return body ? new Response(body, { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': POLICY } }) : answer(404, 'no such page')
  }
  const asked = resolve(url.searchParams.get('path') ?? '/'), real = await realpath(asked).catch(() => null)
  // Compared after following links, so that a link inside a project cannot lead out of it.
  const allowed = await Promise.all([...(project ? [project] : []), ...(route === 'file' ? [recordingsFolder()] : []), ...FONT_FOLDERS].map((f) => realpath(f).catch(() => f)))
  if (!allowed.some((f) => within(real ?? asked, f)) && !(real === null && ((project && within(asked, project)) || (route === 'file' && within(asked, recordingsFolder()))))) return answer(403, 'not allowed')
  if (route === 'frames') return Response.json(real && framesOf(real, Number(url.searchParams.get('fps'))))
  if (route === 'list') return Response.json(real ? await readdir(real).catch(() => []) : [])
  const info = real ? await stat(real) : null
  if (!info?.isFile() && within(asked, recordingsFolder())) void recorder?.lost(asked)
  if (!info?.isFile()) return answer(404, 'no such file')
  return new Response(req.method === 'HEAD' ? null : await readFile(real!), { headers: { 'content-type': extname(real!).toLowerCase() === '.svg' ? TYPES['.svg']! : 'application/octet-stream', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'x-stamp': String(info.mtimeMs) } })
}
