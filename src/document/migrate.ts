import { OVERLAY, ProjectError } from './schema.ts'

const VERSION = 2
type Bag = Record<string, unknown>
const isBag = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (v: unknown): Bag[] => (Array.isArray(v) ? v.filter(isBag) : [])
/** How old a project file is; null when it does not say. */
export const versionOf = (data: unknown): number | null => (isBag(data) && typeof data.version === 'number' ? data.version : null)

/** Brings the content of an older project file to the present format. What is wrong with it is said later, by parseProject. */
export function migrate(data: unknown): unknown {
  const version = versionOf(data)
  if (version !== null && version > VERSION) throw new ProjectError(`this project uses version ${version}; this app reads up to version ${VERSION}. Open it with a newer Tweenhand`)
  return version === 1 && isBag(data) ? { ...freed(data), version: 2 } : data
}
/** Version 2 keeps the name "overlay" for the layers across all scenes. */
function freed(p: Bag): Bag {
  const scenes = list(p.scenes), layers = scenes.flatMap((s) => list(s.layers)), ids = new Set([...scenes, ...layers].map((x) => x.id))
  if (!ids.has(OVERLAY)) return p
  let n = 2
  while (ids.has(`${OVERLAY}-${n}`)) n++
  const name = (id: unknown) => (id === OVERLAY ? `${OVERLAY}-${n}` : id)
  return { ...p, scenes: scenes.map((s) => ({ ...s, id: name(s.id), layers: list(s.layers).map((l) => ({
    ...l, id: name(l.id), ...('parent' in l && { parent: name(l.parent) }), ...(isBag(l.matte) && { matte: { ...l.matte, layer: name(l.matte.layer) } }),
  })) })) }
}
