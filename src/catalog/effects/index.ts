import type { EffectUse } from '../../document/schema.ts'
import { isKeyed, valueAt } from '../../engine/animate.ts'
import { checkParam } from '../params.ts'
import type { Effect } from '../types.ts'
import { blur, directionalBlur, zoomBlur } from './blur.ts'
import { adjust, colorSplit, flowGradient, pointGradient } from './colour.ts'
import { glass, glow, lightSweep, shadow } from './light.ts'
import { displace, grain, pixelate, ripple } from './texture.ts'

export const allEffects: Effect[] = [blur, directionalBlur, zoomBlur, glow, shadow, glass, lightSweep, adjust, grain, colorSplit, ripple, displace, pixelate, flowGradient, pointGradient]

/** Null when fine, otherwise what is wrong and what would be right. */
export function checkEffectUse(list: Effect[], use: EffectUse): string | null {
  const fx = list.find((x) => x.id === use.effect)
  if (!fx) return `no effect "${use.effect}". Effects: ${list.map((x) => x.id).join(', ')}`
  for (const [name, v] of Object.entries(use.params)) {
    const p = fx.params.find((x) => x.name === name)
    if (!p) return `effect "${fx.id}" has no setting "${name}". Settings: ${fx.params.map((x) => x.name).join(', ')}`
    const values = isKeyed(v as string) ? (v as unknown as { keys: { v: unknown }[] }).keys.map((k) => k.v) : [v]
    for (const one of values) {
      const wrong = checkParam(p, one)
      if (wrong) return `effect "${fx.id}" setting "${name}" ${wrong}`
    }
  }
  return null
}

/** The effect's settings at one moment, defaults filled in. Springs and overshooting curves stop at a setting's limits. */
export function effectValues(fx: Effect, use: EffectUse, t: number): Record<string, unknown> {
  return Object.fromEntries(fx.params.map((p) => {
    const v = use.params[p.name] as Parameters<typeof valueAt<number | string>>[0] | undefined
    const now = v === undefined ? p.default : typeof v === 'boolean' ? v : valueAt(v, t)
    return [p.name, typeof now === 'number' ? Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, now)) : now]
  }))
}
