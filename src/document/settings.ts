const isBag = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads a path such as "transform.x" or "moves.in.params.height"; the parts of a list go by id. */
export const valueOf = (from: object | undefined, path: string): unknown =>
  path.split('.').reduce<unknown>((v, k) => (Array.isArray(v) ? v.find((x) => x.id === k) : isBag(v) ? v[k] : undefined), from)

/** What a "set" command needs to change that one path. It names nothing else, so whatever others change meanwhile stays. */
export const setPath = (path: string, value: unknown): Record<string, unknown> => path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as Record<string, unknown>
/** The same for several paths at once. */
export const setPaths = (changes: [path: string, value: unknown][]): Record<string, unknown> => changes.reduce((all, [path, value]) => join(all, setPath(path, value)), {})
const join = (a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> =>
  ({ ...a, ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, isBag(a[k]) && isBag(v) ? join(a[k], v) : v])) })

const isList = (v: unknown): v is { id: string }[] => Array.isArray(v) && v.every((x) => isBag(x) && typeof x.id === 'string')
/** Only what differs between two versions of the same thing, as a "set" command takes it. */
export function difference(a: object, b: object): Record<string, unknown> {
  const old = a as Record<string, unknown>, out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(b)) {
    const was = old[k]
    if (JSON.stringify(was) === JSON.stringify(v)) continue
    if (isList(was) && isList(v) && was.length === v.length && v.every((x, i) => x.id === was[i]!.id))
      out[k] = Object.fromEntries(v.map((x, i) => [x.id, difference(was[i]!, x)] as const).filter(([, d]) => Object.keys(d).length))
    else out[k] = isBag(was) && isBag(v) && !('keys' in was) && !('keys' in v) && was.kind === v.kind ? difference(was, v) : v
  }
  return out
}
