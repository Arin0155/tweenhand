import RAPIER from '@dimforge/rapier2d-deterministic-compat'
import { evaluateMoves } from '../catalog/index.ts'
import type { Body, Layer, Physics, Scene } from '../document/schema.ts'
import { seeded } from './animate.ts'
import { in3D } from './camera.ts'
import type { Moment } from './layers.ts'
import { identity, inverse, type Mat, multiply, project, rotate, translate } from './matrix.ts'
import { boxOf, chain, EPS, offset, ownTime, placeOf, turnsOf } from './motion.ts'
import { MAX_SECONDS, STEP, type Track, trackAt } from './physics.ts'
import type { Engine } from './skia.ts'
import { alongPath, layoutText } from './text.ts'

/** Physics is steadiest when things are about one unit big. */
const UNIT = 100
/** How often a thing that moves by itself is looked at. */
const LOOK = 1 / 60
const RAD = Math.PI / 180

/** Middle, half width, half height and turn on the flat frame, from its centre. */
type Pose = [x: number, y: number, hw: number, hh: number, turn: number]
/** One thing in the simulation. `poses` is where the layer's own keyframes and moves put it: once if it stands still, or every LOOK seconds. */
type Thing = { layer: string; letter: number | null; body: Body; from: number; to: number; poses: Pose[] }
type Made = Map<string, Track[]>

/** Where a flat box lands. */
function poseOf(m: Mat, x0: number, y0: number, x1: number, y1: number): Pose {
  const at = (x: number, y: number) => { const [X, Y, , w] = project(m, x, y); return [X / w, Y / w] as const }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, [x, y] = at(cx, cy), l = at(x0, cy), r = at(x1, cy), t = at(cx, y0), b = at(cx, y1)
  return [x, y, Math.hypot(r[0] - l[0], r[1] - l[1]) / 2, Math.hypot(b[0] - t[0], b[1] - t[1]) / 2, Math.atan2(r[1] - l[1], r[0] - l[0]) / RAD]
}
/** The way that leads from where something is by itself to where physics has it. */
const carry = ([x, y, , , turn]: Pose, to: { x: number; y: number; rotation: number }) => multiply(translate(to.x, to.y), rotate('z', to.rotation - turn), translate(-x, -y))

const byItself = (m: Moment): Moment => (m.free ? m : { ...m, free: true })
const worldOf = (m: Moment, l: Layer, last = true) => multiply(identity, ...chain(m.scene, l).slice(0, last ? undefined : -1).map((x) => placeOf(m, x)))

/** The letters of a layer by themselves: the box of their ink, and the way from there to the layer's own space. */
function letters(m: Moment, l: Layer): { ink: [number, number, number, number]; place: Mat }[] {
  if (l.type !== 'text') return []
  const t = ownTime(m, l), layout = layoutText(m.e, m.dir, m.p, l, t), states = evaluateMoves(l, layout, m.t - l.start, m.p.seed, [], t), along = alongPath(m.e, layout, l, t, null)
  return layout.glyphs.map((g, i) => ({ ink: [g.x + g.ink[0], g.y + g.ink[1], g.x + g.ink[2], g.y + g.ink[3]], place: multiply(along?.[i] ?? identity, states[i]!.matrix ?? identity) }))
}
const byLetters = (l: Layer) => l.type === 'text' && l.body?.shape === 'letters'
function posesOf(m: Moment, l: Layer): Pose[] {
  const place = worldOf(m, l)
  if (!byLetters(l)) return [poseOf(place, ...boxOf(m, l))]
  const inside = multiply(place, offset(m, l))
  return letters(m, l).map((x) => poseOf(multiply(inside, x.place), ...x.ink))
}

/** True when a layer never moves by itself. */
function stands(m: Moment, l: Layer): boolean {
  const inside = l.type === 'group' ? m.scene.layers.filter((x) => chain(m.scene, x).includes(l)) : []
  return [...chain(m.scene, l), ...inside].every((x) => !turnsOf(m, x).length && !x.moves.length && !JSON.stringify(x).includes('"keys":'))
}
const works = (scene: Scene, l: Layer) => l.body !== null && l.type !== 'adjustment' && !in3D(chain(scene, l))

function thingsOf(m: Moment, physics: Physics): Thing[] {
  const end = physics.at + Math.min(physics.duration, MAX_SECONDS, m.scene.duration - physics.at)
  return m.scene.layers.filter((l) => works(m.scene, l) && !l.hidden).flatMap((l) => {
    const all = chain(m.scene, l), body = l.body!, from = Math.max(physics.at, ...all.map((x) => x.start)), to = Math.min(...all.map((x) => x.end))
    if (from >= Math.min(to, end)) return []
    const looks = (body.type === 'loose' && !body.spring) || stands(m, l) ? 1 : Math.ceil((Math.min(end, to) - from) / LOOK) + 1
    const poses = Array.from({ length: looks }, (_, n) => posesOf({ ...m, t: from + n * LOOK }, l))
    return poses[0]!.map((_, i): Thing => ({ layer: l.id, letter: byLetters(l) ? i : null, body, from, to, poses: poses.map((x) => x[i] ?? poses[0]![i]!) }))
  })
}
const turned = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180
function poseAt(x: Thing, t: number): Pose {
  const at = Math.min(x.poses.length - 1, Math.max(0, (t - x.from) / LOOK)), i = Math.floor(at), a = x.poses[i]!, b = x.poses[i + 1] ?? a, f = at - i
  return a.map((v, k) => v + (k === 4 ? turned(b[4] - v) : b[k]! - v) * f) as Pose
}

function simulate(things: Thing[], physics: Physics, m: Moment): Made {
  const { at, bursts, walls } = physics, { width, height, seed } = m.p, seconds = Math.min(physics.duration, MAX_SECONDS, m.scene.duration - at), steps = Math.max(1, Math.ceil(seconds / STEP) + 1)
  const world = new RAPIER.World({ x: physics.gravityX / UNIT, y: physics.gravityY / UNIT }), made: Made = new Map()
  try {
    world.timestep = STEP
    // The liveliest of two things that meet decides how they bounce, and the smoothest how they slide. Walls have no say.
    const settle = (c: RAPIER.ColliderDesc, bounce: number, friction: number) => c.setRestitution(bounce).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max).setFriction(friction).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
    const wall = (x: number, y: number, hw: number, hh: number) => world.createCollider(settle(RAPIER.ColliderDesc.cuboid(hw, hh).setTranslation(x, y), 0, 1e3))
    const floor = (physics.floor ?? height / 2) / UNIT, left = (physics.left ?? -width / 2) / UNIT, right = (physics.right ?? width / 2) / UNIT, FAR = 1e4, THICK = 10
    if (walls !== 'none') wall(0, floor + THICK, FAR, THICK)
    if (walls === 'box') wall(left - THICK, 0, THICK, FAR), wall(right + THICK, 0, THICK, FAR), wall(0, -height / 2 / UNIT - THICK, FAR, THICK)
    // What rests may sleep, unless something could come and take its hold away.
    const busy = things.some((x) => x.body.spring || x.body.attract || x.poses.length > 1 || x.to < at + seconds - EPS)
    const all = things.map((x) => {
      const { body } = x, [px, py, hw, hh, turn] = poseAt(x, x.from), isLoose = body.type === 'loose'
      const desc = isLoose ? RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(0.4).setGravityScale(body.spring ? 0 : 1) : RAPIER.RigidBodyDesc.kinematicPositionBased()
      const solid = world.createRigidBody(desc.setTranslation(px / UNIT, py / UNIT).setRotation(turn * RAD).setCanSleep(!busy).setEnabled(false))
      const shape = body.shape === 'circle' ? RAPIER.ColliderDesc.ball(Math.max((hw + hh) / 2, 1) / UNIT) : RAPIER.ColliderDesc.cuboid(Math.max(hw, 1) / UNIT, Math.max(hh, 1) / UNIT)
      const collider = world.createCollider(settle(shape, body.bounce, body.friction).setDensity(body.weight), solid)
      const track: Track = { x: new Float32Array(steps), y: new Float32Array(steps), rotation: new Float32Array(steps) }
      made.set(x.layer, [...(made.get(x.layer) ?? []), track])
      return { x, body, isLoose, solid, collider, track, size: [hw, hh], state: 'waits' as 'waits' | 'in' | 'out' }
    })
    const lively = all.filter((b) => b.isLoose), pulls = all.filter((b) => b.body.attract !== 0)
    for (let n = 0; n < steps; n++) {
      const now = at + n * STEP
      if (n > 0) {
        for (const b of all) if (b.state === 'in' && b.x.poses.length > 1) {
          const [x, y, hw, hh, turn] = poseAt(b.x, now)
          if (!b.isLoose) b.solid.setNextKinematicTranslation({ x: x / UNIT, y: y / UNIT }), b.solid.setNextKinematicRotation(turn * RAD)
          if (Math.abs(hw - b.size[0]!) + Math.abs(hh - b.size[1]!) > 0.25) {
            b.size = [hw, hh]
            if (b.body.shape === 'circle') b.collider.setRadius(Math.max((hw + hh) / 2, 1) / UNIT)
            else b.collider.setHalfExtents({ x: Math.max(hw, 1) / UNIT, y: Math.max(hh, 1) / UNIT })
          }
        }
        const going = bursts.filter((x) => x.at >= now - STEP - EPS && x.at < now - EPS)
        for (const [i, b] of lively.entries()) if (b.state === 'in' && (b.body.spring || pulls.length || going.length)) {
          const p = b.solid.translation(), v = b.solid.linvel(), { spring, damping } = b.body
          let vx = v.x, vy = v.y, spin = b.solid.angvel()
          for (const o of pulls) if (o !== b && o.state === 'in') {
            const c = o.solid.translation(), dx = c.x - p.x, dy = c.y - p.y, d = Math.hypot(dx, dy)
            // Weaker within a hundred pixels, so that nothing shoots through the middle.
            if (d > 1e-6) (vx += ((dx / d) * Math.min(1, d) * o.body.attract * STEP) / UNIT), (vy += ((dy / d) * Math.min(1, d) * o.body.attract * STEP) / UNIT)
          }
          for (const burst of going) {
            const dx = p.x - burst.x / UNIT, dy = p.y - burst.y / UNIT, d = Math.hypot(dx, dy), share = 1 - (d * UNIT) / burst.radius
            if (share <= 0) continue
            const by = (burst.force * share) / UNIT
            ;[vx, vy] = d > 1e-6 ? [vx + (dx / d) * by, vy + (dy / d) * by] : [vx, vy - by]
            spin += (seeded(seed, burst.id, i, 'spin') * 2 - 1) * by
          }
          if (spring) {
            const [hx, hy, , , turn] = poseAt(b.x, now), slow = 1 + STEP * damping + STEP * STEP * spring
            vx = (vx + STEP * spring * (hx / UNIT - p.x)) / slow
            vy = (vy + STEP * spring * (hy / UNIT - p.y)) / slow
            spin = (spin + STEP * spring * turned(turn - b.solid.rotation() / RAD) * RAD) / slow
          }
          b.solid.setLinvel({ x: vx, y: vy }, true), b.solid.setAngvel(spin, true)
        }
      }
      for (const b of all) {
        if (b.state === 'waits' && now >= b.x.from - EPS) {
          b.state = 'in'
          b.solid.setEnabled(true)
          if (b.isLoose) b.solid.setLinvel({ x: b.body.pushX / UNIT, y: b.body.pushY / UNIT }, true), b.solid.setAngvel(b.body.spin * RAD, true)
        }
        if (b.state === 'in' && now >= b.x.to - EPS) (b.state = 'out'), b.solid.setEnabled(false)
      }
      if (n > 0) world.step()
      for (const { solid, track, x } of all) {
        const p = solid.translation(), turn = solid.rotation() / RAD, before = n ? track.rotation[n - 1]! : x.poses[0]![4]
        ;[track.x[n], track.y[n]] = [p.x * UNIT, p.y * UNIT]
        track.rotation[n] = turn + 360 * Math.round((before - turn) / 360) // Rapier wraps at 180; keep it continuous
      }
    }
    return made
  } finally {
    world.free()
  }
}

type Known = { scenes: WeakMap<Scene, Map<string, Made>>; texts: Map<string, Made> }
const known = new WeakMap<Engine, Known>()
const NONE: Made = new Map()
/** Where physics has the things of a scene, one value per STEP from its start: middle and turn on the frame. One track for each layer with a body, or one for each letter. */
export function bodyTracks(m: Moment): Map<string, Track[]> {
  const { physics } = m.scene
  if (!physics || physics.at >= m.scene.duration || !m.scene.layers.some((l) => l.body?.type === 'loose')) return NONE
  let k = known.get(m.e)
  if (!k) known.set(m.e, (k = { scenes: new WeakMap(), texts: new Map() }))
  let mine = k.scenes.get(m.scene)
  if (!mine) k.scenes.set(m.scene, (mine = new Map()))
  const frame = `${m.p.width} ${m.p.height} ${m.p.seed}`, old = mine.get(frame)
  if (old) return old
  // Another scene object can mean the same physics: only what goes in counts.
  const things = thingsOf(byItself(m), physics), text = JSON.stringify([frame, m.scene.duration, physics, things]), made = k.texts.get(text) ?? simulate(things, physics, m)
  k.texts.delete(text)
  k.texts.set(text, made)
  if (k.texts.size > 12) k.texts.delete(k.texts.keys().next().value!)
  mine.set(frame, made)
  return made
}

/** When physics has hold of a layer, in scene time. Null when it never does. */
export function heldFrom(m: Moment, l: Layer): number | null {
  const { physics } = m.scene
  if (m.free || !physics || l.body?.type !== 'loose' || !works(m.scene, l)) return null
  const from = Math.max(physics.at, ...chain(m.scene, l).map((x) => x.start))
  return m.t > from && bodyTracks(m).has(l.id) ? from : null
}
/** The place of a layer that physics moves, in the space of its parent, or null when it is where its own settings put it. */
export function pushedPlace(m: Moment, l: Layer): Mat | null {
  if (byLetters(l) || heldFrom(m, l) === null) return null
  const free = byItself(m), back = inverse(worldOf(m, l, false)), track = bodyTracks(m).get(l.id)![0]!
  return back && multiply(back, carry(posesOf(free, l)[0]!, trackAt(track, m.t - m.scene.physics!.at)), worldOf(free, l))
}
/** What physics does to each letter, in the space of the text, or null when it does nothing. */
export function pushedLetters(m: Moment, l: Layer, count: number): Mat[] | null {
  if (!byLetters(l) || heldFrom(m, l) === null) return null
  const tracks = bodyTracks(m).get(l.id)!, own = m.scene.layers.find((x) => x.id === l.id)!, free = byItself(m), poses = posesOf(free, own)
  if (tracks.length !== count || poses.length !== count) return null
  const back = inverse(multiply(worldOf(m, own), offset(m, own))), world = multiply(worldOf(free, own), offset(free, own))
  return back && tracks.map((t, i) => multiply(back, carry(poses[i]!, trackAt(t, m.t - m.scene.physics!.at)), world))
}
