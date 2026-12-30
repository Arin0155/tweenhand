import type { Camera, Layer, Project } from '../document/schema.ts'
import { valueAt } from './animate.ts'
import { type Mat, multiply, project, rotate, translate } from './matrix.ts'

/** A 50 mm lens on a 36 mm wide frame: how far the camera stands from the plane at z = 0. */
export const cameraDistance = (p: Project) => (p.width * 50) / 36

/** The camera at one moment. */
export type View = Record<Exclude<keyof Camera, 'moves'>, number>
export const viewOf = (cam: Camera, t: number): View =>
  ({ x: valueAt(cam.x, t), y: valueAt(cam.y, t), zoom: valueAt(cam.zoom, t), rotation: valueAt(cam.rotation, t), tiltX: valueAt(cam.tiltX, t), tiltY: valueAt(cam.tiltY, t), focus: valueAt(cam.focus, t), aperture: valueAt(cam.aperture, t) })

/** Turns 3D positions into the flat frame. At z = 0 with a default camera it changes nothing. */
export function cameraMatrix(p: Project, v: View): Mat {
  const { zoom } = v, d = cameraDistance(p)
  const lens: Mat = [zoom, 0, 0, 0, 0, zoom, 0, 0, 0, 0, 1, 0, 0, 0, 1 / d, 1]
  return multiply(lens, turnBack(v), translate(-v.x, -v.y))
}

/** The camera's own rotation and tilt, undone. */
export const turnBack = (v: View): Mat => multiply(rotate('z', -v.rotation), rotate('x', -v.tiltX), rotate('y', -v.tiltY))

export const in3D = (chain: Layer[]) => chain.some((l) => l.is3D)
/** Distance from the camera at a layer's own origin, where 1 is the z = 0 plane and 0 or less is behind the camera. */
export const depth = (m: Mat) => project(m, 0, 0)[3]

/** How far something at `depth` is out of focus, in project pixels. `focus` is the z that is sharp straight ahead. */
export function focusBlur(p: Project, v: View, depth: number): number {
  return v.aperture > 0 && depth > 0 ? (v.aperture * Math.abs(depth - 1 - v.focus / cameraDistance(p))) / depth : 0
}
