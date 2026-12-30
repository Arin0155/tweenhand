import { EaseSchema, type Ease } from '../document/schema.ts'
import type { Param } from './types.ts'

/** Named easings, so nobody has to remember curve numbers. */
export const EASES: Record<string, Ease> = {
  linear: 'linear',
  smooth: { bezier: [0.65, 0, 0.35, 1] },
  glide: { bezier: [0.16, 1, 0.3, 1] },
  snappy: { bezier: [0.2, 0.9, 0.1, 1] },
  accelerate: { bezier: [0.7, 0, 0.84, 0] },
  overshoot: { bezier: [0.34, 1.56, 0.64, 1] },
  bouncy: { spring: { stiffness: 320, damping: 15, mass: 1 } },
  soft: { spring: { stiffness: 120, damping: 18, mass: 1 } },
}

export function checkParam(p: Param, v: unknown): string | null {
  switch (p.type) {
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'must be a number'
      return v < (p.min ?? -Infinity) || v > (p.max ?? Infinity) ? `must be between ${p.min} and ${p.max}` : null
    case 'color': return (v === null && p.default === null) || typeof v === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ? null : 'must be a colour like #rrggbb'
    case 'choice': return p.choices!.includes(v as string) ? null : `must be one of ${p.choices!.join(', ')}`
    case 'boolean': return typeof v === 'boolean' ? null : 'must be true or false'
    case 'text': return typeof v === 'string' && /^[\d,\s-]*$/.test(v) ? null : 'must be word numbers such as "1,3-4"'
    case 'string': return typeof v === 'string' && v.length <= 2000 ? null : 'must be text'
    case 'layer': return typeof v === 'string' ? null : 'must be the id of a layer'
    case 'path': return typeof v === 'string' ? null : 'must be SVG path data'
    case 'ease': return v === 'auto' || (typeof v === 'string' && v in EASES) || EaseSchema.safeParse(v).success ? null : `must be auto, ${Object.keys(EASES).join(', ')}, or a bezier or spring`
  }
}

export function withDefaults(params: Param[], given: object): Record<string, unknown> {
  const out: Record<string, unknown> = Object.fromEntries(params.map((p) => [p.name, p.default]))
  for (const [name, v] of Object.entries(given)) {
    const p = params.find((x) => x.name === name)
    if (!p) throw new Error(`no setting "${name}". Settings: ${params.map((x) => x.name).join(', ')}`)
    const wrong = checkParam(p, v)
    if (wrong) throw new Error(`setting "${name}" ${wrong}`)
    out[name] = v
  }
  return out
}
