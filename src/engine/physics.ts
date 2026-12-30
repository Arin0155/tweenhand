import RAPIER from '@dimforge/rapier2d-deterministic-compat'

await RAPIER.init()

export const STEP = 1 / 120
/** Physics is steadiest when things are about one unit big. */
const UNIT = 100
export const MAX_SECONDS = 20

export type Box = { cx: number; cy: number; hw: number; hh: number }
/** Movement away from the resting place, one value per STEP. Rotation is in degrees. */
export type Track = { x: Float32Array; y: Float32Array; rotation: Float32Array }
export type DropOptions = {
  gravity: number; bounce: number; friction: number; spin: number
  /** Height of the floor in the boxes' own coordinates. */
  floor: number
  /** How far above their resting place the boxes begin, and how much that varies. 0 and 0 lets them fall from rest. */
  height: number; spread: number
}

export function simulateDrop(boxes: Box[], o: DropOptions, seconds: number, random: (box: number, key: string) => number): Track[] {
  const steps = Math.ceil(Math.min(seconds, MAX_SECONDS) / STEP) + 1
  const world = new RAPIER.World({ x: 0, y: o.gravity / UNIT })
  try {
    world.timestep = STEP
    world.createCollider(RAPIER.ColliderDesc.cuboid(1e4, 10).setTranslation(0, o.floor / UNIT + 10).setFriction(o.friction).setRestitution(o.bounce))
    const start = boxes.map((b, i) => ({ x: b.cx, y: b.cy - o.height - random(i, 'height') * o.spread }))
    const bodies = boxes.map((b, i) => {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(start[i]!.x / UNIT, start[i]!.y / UNIT)
          .setAngvel(((random(i, 'spin') * 2 - 1) * o.spin * Math.PI) / 180).setCcdEnabled(true).setAngularDamping(0.4),
      )
      world.createCollider(RAPIER.ColliderDesc.cuboid(Math.max(b.hw, 1) / UNIT, Math.max(b.hh, 1) / UNIT).setFriction(o.friction).setRestitution(o.bounce), body)
      return body
    })
    const tracks = boxes.map((): Track => ({ x: new Float32Array(steps), y: new Float32Array(steps), rotation: new Float32Array(steps) }))
    for (let n = 0; n < steps; n++) {
      if (n > 0) world.step()
      bodies.forEach((body, i) => {
        const at = body.translation(), t = tracks[i]!, b = boxes[i]!
        t.x[n] = at.x * UNIT - b.cx
        t.y[n] = at.y * UNIT - b.cy
        const turn = (body.rotation() * 180) / Math.PI, before = n ? t.rotation[n - 1]! : 0
        t.rotation[n] = turn + 360 * Math.round((before - turn) / 360) // Rapier wraps at 180; keep it continuous
      })
    }
    return tracks
  } finally {
    world.free()
  }
}

export function trackAt(t: Track, seconds: number): { x: number; y: number; rotation: number } {
  const at = Math.min(t.x.length - 1, Math.max(0, seconds / STEP)), i = Math.floor(at), j = Math.min(i + 1, t.x.length - 1), f = at - i
  const mix = (a: Float32Array) => a[i]! + (a[j]! - a[i]!) * f
  return { x: mix(t.x), y: mix(t.y), rotation: mix(t.rotation) }
}
