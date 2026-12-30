import type { Files, Frames } from '../../engine/skia.ts'

function ask(method: 'GET' | 'HEAD', route: 'file' | 'list' | 'frames', path: string, more = ''): XMLHttpRequest {
  const x = new XMLHttpRequest()
  // Drawing needs the file now, so this request blocks the worker, never the window.
  x.open(method, `/${route}?path=${encodeURIComponent(path)}${more}`, false)
  x.responseType = 'arraybuffer'
  x.send()
  return x
}

/** Files as the window may see them. Answers are kept until `forget` says that something changed. */
export function windowFiles(): Files & { forget(paths: string[]): void } {
  const stamps = new Map<string, number>(), lists = new Map<string, string[]>(), films = new Map<string, Frames>()
  const remember = <T,>(known: Map<string, T>, key: string, find: () => T): T => {
    if (!known.has(key)) known.set(key, find())
    return known.get(key)!
  }
  return {
    read(path) {
      const x = ask('GET', 'file', path)
      if (x.status === 200) return new Uint8Array(x.response as ArrayBuffer)
      // A picture of a recording that is gone: they are being made again.
      for (const [key, f] of films) if (path.startsWith(`${f.folder}/`)) films.delete(key)
      return null
    },
    stamp: (path) => remember(stamps, path, () => ((x) => (x.status === 200 ? Number(x.getResponseHeader('x-stamp')) : 0))(ask('HEAD', 'file', path))),
    list: (folder) => remember(lists, folder, () => ((x) => (x.status === 200 ? JSON.parse(new TextDecoder().decode(x.response as ArrayBuffer)) : []))(ask('GET', 'list', folder))),
    frames(path, fps) {
      const key = `${fps}/${path}`
      if (!films.has(key)) {
        const x = ask('GET', 'frames', path, `&fps=${fps}`), found = x.status === 200 ? (JSON.parse(new TextDecoder().decode(x.response as ArrayBuffer)) as Frames | null) : null
        // Asked again each time until they are ready.
        if (!found) return null
        films.set(key, found)
      }
      return films.get(key)!
    },
    forget(paths) {
      for (const p of paths) {
        stamps.delete(p)
        for (const key of films.keys()) if (key.slice(key.indexOf('/') + 1) === p) films.delete(key)
        lists.delete(p)
        lists.delete(p.slice(0, p.lastIndexOf('/')))
      }
    },
  }
}
