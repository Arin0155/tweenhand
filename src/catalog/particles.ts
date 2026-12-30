import type { ParticleLayer } from '../document/schema.ts'
import type { CatalogEntry } from './index.ts'

type Look = Partial<Omit<ParticleLayer, 'id' | 'type'>>
/** Particles that are ready to use. `layer` gives the settings for a frame of that size; everything can be changed afterwards. */
export type ReadyParticles = { id: string; name: string; tags: string[]; description: string; layer(width: number, height: number): Look }
export const readyParticles: ReadyParticles[] = [
  {
    id: 'confetti', name: 'Confetti', tags: ['party', 'celebrate', 'success', 'launch', 'burst', 'paper'],
    description: 'One burst of paper from the bottom, which turns over as it falls. For a launch or a success.',
    layer: (w, h) => ({
      mode: 'burst', shape: 'confetti', amount: 220, life: 4.5, lifeSpread: 0.3, width: w * 0.25, height: h * 0.02, speed: h * 2.6, speedSpread: 0.5, angle: -90, spread: 75, gravity: h * 1.5, drag: 1.6, drift: h * 0.04, driftTime: 1.6,
      size: h * 0.026, sizeEnd: h * 0.026, sizeSpread: 0.35, opacityIn: 0, opacityOut: 0.15, spin: 260, colors: ['#ff5c8a', '#ffd166', '#3a86ff', '#06d6a0', '#ffffff'], warm: false, transform: { y: h * 0.42 } as never,
    }),
  },
  {
    id: 'dust', name: 'Dust', tags: ['air', 'ambient', 'depth', 'cinematic', 'soft', 'background'],
    description: 'Fine specks that hang in the air and drift. Quiet life for a background.',
    layer: (w, h) => ({
      mode: 'stream', shape: 'dot', amount: 14, life: 8, lifeSpread: 0.4, width: w * 1.1, height: h * 1.1, speed: h * 0.012, speedSpread: 0.8, angle: -90, spread: 360, gravity: 0, drag: 0, drift: h * 0.05, driftTime: 7,
      size: h * 0.0055, sizeEnd: h * 0.0055, sizeSpread: 0.7, opacityIn: 0.3, opacityOut: 0.4, spin: 0, colors: ['#ffffffb0', '#ffffff70', '#ffe9c4a0'], warm: true,
    }),
  },
  {
    id: 'sparks', name: 'Sparks', tags: ['fire', 'energy', 'electric', 'impact', 'hot', 'streak'],
    description: 'Hot streaks that fly out and fall. Put it where something hits or lights up.',
    layer: (_w, h) => ({
      mode: 'stream', shape: 'streak', amount: 90, life: 0.9, lifeSpread: 0.6, width: h * 0.05, height: h * 0.05, speed: h * 1.1, speedSpread: 0.6, angle: -90, spread: 110, gravity: h * 1.6, drag: 0.8, drift: 0, driftTime: 3,
      size: h * 0.006, sizeEnd: 0, sizeSpread: 0.4, opacityIn: 0, opacityOut: 0.4, spin: 0, colors: ['#fff3c4', '#ffc857', '#ff8a3d'], warm: true,
    }),
  },
  {
    id: 'snow', name: 'Snow', tags: ['winter', 'fall', 'soft', 'weather', 'calm'],
    description: 'Flakes that fall over the whole frame and sway.',
    layer: (w, h) => ({
      mode: 'stream', shape: 'dot', amount: 45, life: 9, lifeSpread: 0, width: w * 1.2, height: h * 0.04, speed: h * 0.16, speedSpread: 0.4, angle: 90, spread: 12, gravity: 0, drag: 0, drift: h * 0.05, driftTime: 4,
      size: h * 0.012, sizeEnd: h * 0.012, sizeSpread: 0.6, opacityIn: 0, opacityOut: 0.1, spin: 0, colors: ['#ffffff', '#ffffffb0'], warm: true, transform: { y: h * -0.52 } as never,
    }),
  },
  {
    id: 'bubbles', name: 'Bubbles', tags: ['water', 'playful', 'rise', 'soap', 'light', 'float'],
    description: 'Clear bubbles that rise from below, sway and grow a little.',
    layer: (w, h) => ({
      mode: 'stream', shape: 'ring', amount: 5, life: 7, lifeSpread: 0.3, width: w, height: h * 0.04, speed: h * 0.2, speedSpread: 0.4, angle: -90, spread: 10, gravity: 0, drag: 0, drift: h * 0.04, driftTime: 3,
      size: h * 0.05, sizeEnd: h * 0.075, sizeSpread: 0.6, opacityIn: 0.05, opacityOut: 0.06, spin: 0, colors: ['#ffffff', '#bfe9ff'], warm: true, transform: { y: h * 0.55 } as never,
    }),
  },
]

/** Layers that the library can add. */
export const newLayers: CatalogEntry[] = [
  ...readyParticles.map(({ id, name, tags, description }): CatalogEntry => ({ kind: 'layer', id, name, tags: ['particles', ...tags], description, params: [] })),
  { kind: 'layer', id: 'adjustment', name: 'Adjustment layer', tags: ['effect', 'grade', 'colour', 'all', 'over'], description: 'An empty layer whose effects change everything under it.', params: [] },
]
/** What such a layer is made of, for a frame of that size. */
export function newLayer(id: string, width: number, height: number): Record<string, unknown> {
  const found = readyParticles.find((x) => x.id === id)
  if (!found) return { type: 'adjustment', name: 'Adjustment' }
  const tidy = (v: unknown): unknown => (typeof v === 'number' ? Number(v.toFixed(2)) : typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)])) : v)
  return { type: 'particles', name: found.name, ...(tidy(found.layer(width, height)) as object) }
}
