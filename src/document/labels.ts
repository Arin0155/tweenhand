import { allEffects } from '../catalog/effects/index.ts'
import { allMoves, layerMoves } from '../catalog/index.ts'
import { allTransitions } from '../catalog/transitions/index.ts'
import type { Effect } from '../catalog/types.ts'
import { allLayers, allScenes, type Project } from './schema.ts'

export type Unit = 'px' | '%' | '°' | 's' | ''
/** Every setting with the word for it, and the unit it is shown in. "%" means that 1 is shown as 100. */
const SETTINGS: Record<string, [label: string, unit?: Unit]> = {
  '*': ['All of it'], text: ['Text'], font: ['Font'], size: ['Size'], weight: ['Weight'], tracking: ['Letter spacing'], leading: ['Line height'], align: ['Alignment'],
  width: ['Width'], height: ['Height'], radius: ['Corners'], shape: ['Shape'], path: ['Outline'], asset: ['Picture'],
  fill: ['Fill'], 'fill.color': ['Colour'], 'fill.stops': ['Gradient'], 'fill.from': ['Gradient start', '%'], 'fill.to': ['Gradient end', '%'], stroke: ['Stroke'], 'stroke.width': ['Stroke width'], 'stroke.color': ['Stroke colour'], trimStart: ['Line start', '%'], trimEnd: ['Line end', '%'],
  start: ['Start', 's'], end: ['End', 's'], parent: ['Group'], blend: ['Blending'], matte: ['Matte'], is3D: ['3D'], motionBlur: ['Motion blur'], moves: ['Moves'], effects: ['Effects'], masks: ['Masks'],
  letters: ['Letters'], along: ['Path of the text'], 'along.path': ['Path of the text'], 'along.offset': ['Place on the path', '%'], behind: ['Behind the scenes'],
  transition: ['Transition'], 'transition.type': ['Transition'], 'transition.duration': ['Transition length', 's'], 'transition.ease': ['Transition easing'], 'transition.pairs': ['Transition layers'],
  'transform.x': ['Position X'], 'transform.y': ['Position Y'], 'transform.z': ['Depth'], 'transform.anchorX': ['Anchor X', '%'], 'transform.anchorY': ['Anchor Y', '%'],
  'transform.scaleX': ['Scale X', '%'], 'transform.scaleY': ['Scale Y', '%'], 'transform.rotation': ['Rotation', '°'], 'transform.rotateX': ['Tilt X', '°'], 'transform.rotateY': ['Tilt Y', '°'], 'transform.opacity': ['Opacity', '%'],
  duration: ['Length', 's'], background: ['Background'], 'background.color': ['Background'],
  body: ['Physics'], 'body.type': ['Physics'], 'body.shape': ['Collides as'], 'body.bounce': ['Bounce', '%'], 'body.friction': ['Friction', '%'], 'body.weight': ['Weight'], 'body.pushX': ['Push X'], 'body.pushY': ['Push Y'], 'body.spin': ['Turning', '°'], 'body.spring': ['Spring'], 'body.damping': ['Damping'], 'body.attract': ['Attraction'],
  physics: ['Physics'], 'physics.at': ['Physics start', 's'], 'physics.duration': ['Physics length', 's'], 'physics.gravityX': ['Gravity X'], 'physics.gravityY': ['Gravity Y'], 'physics.walls': ['Walls'], 'physics.floor': ['Floor'], 'physics.left': ['Left wall'], 'physics.right': ['Right wall'], 'physics.bursts': ['Bursts'],
  mode: ['Kind'], amount: ['Amount'], life: ['Life', 's'], lifeSpread: ['Life varies', '%'], speed: ['Speed'], speedSpread: ['Speed varies', '%'], angle: ['Direction', '°'], spread: ['Spread', '°'], gravity: ['Gravity'], drag: ['Drag'], drift: ['Drift'], driftTime: ['Sway time', 's'],
  sizeEnd: ['Size at the end'], sizeSpread: ['Size varies', '%'], opacityIn: ['Fade in', '%'], opacityOut: ['Fade out', '%'], colors: ['Colours'], spin: ['Turning', '°'], warm: ['Already running'], from: ['Runs since', 's'],
  'camera.focus': ['Camera focus'], 'camera.aperture': ['Camera blur'], 'camera.x': ['Camera X'], 'camera.y': ['Camera Y'], 'camera.zoom': ['Camera zoom', '%'], 'camera.rotation': ['Camera rotation', '°'], 'camera.tiltX': ['Camera tilt X', '°'], 'camera.tiltY': ['Camera tilt Y', '°'],
}
/** What a letter has of its own; the rest is called as it is for a layer. */
const LETTER: Record<string, [string, Unit?]> = { skewX: ['Slant', '°'], blur: ['Blur'], outline: ['Outline', '%'], outlineWidth: ['Outline width'], weight: ['Weight'], color: ['Colour'], clip: ['Hidden outside its line'] }
const letterOf = (name: string) => LETTER[name] ?? SETTINGS[`transform.${name}`]
const RECORDING: Record<string, string> = { asset: 'File', from: 'Trim start' }
const BURST: Record<string, [string, Unit?]> = { at: ['time', 's'], x: ['X'], y: ['Y'], force: ['force'], radius: ['reach'] }
const burstOf = (path: string) => BURST[/^physics\.bursts\.[^.]+\.(\w+)$/.exec(path)?.[1] ?? '']
const MASK: Record<string, [string, Unit?]> = { x: ['X'], y: ['Y'], scale: ['Scale', '%'], feather: ['Feather'], mode: ['Mode'], path: ['Outline'] }

/** "someThing" becomes "Some thing". */
export const spell = (id: string) => {
  const words = id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
const lower = (s: string) => (/^[A-Z][a-z ]/.test(s) || s.length === 1 ? s.charAt(0).toLowerCase() + s.slice(1) : s)
/** A label without its explanation, such as "Height (px)". */
export const shortLabel = (label: string) => label.replace(/\s*[(:,.].*$/, '')
export const settingLabel = (path: string): string => SETTINGS[path]?.[0] ?? (burstOf(path) ? `Burst ${burstOf(path)![0]}` : null) ?? spell(path.split('.').at(-1)!)
export const settingUnit = (path: string): Unit => {
  const mask = /^masks\.[^.]+\.(\w+)$/.exec(path), letter = /^letters\.[^.]+\.(\w+)$/.exec(path)
  const found = (mask ? MASK[mask[1]!] : letter ? letterOf(letter[1]!) : /^(camera\.)?moves\.[^.]+\.(at|duration)$/.test(path) ? ['', 's'] : (burstOf(path) ?? SETTINGS[path])) as [string, Unit?] | undefined
  return found?.[1] ?? ''
}

/** Words for a changed setting of a layer or scene, such as "Size" or "Wave height". */
export function describePath(p: Project, id: string, path: string, effects: Pick<Effect, 'id' | 'name' | 'params'>[] = allEffects): string {
  const [list, use, ...rest] = path.replace(/^camera\.moves\./, 'moves.').split('.'), owner = allLayers(p).find((l) => l.id === id), scene = allScenes(p).find((s) => s.id === id)
  if (list === 'letters' && use !== undefined) {
    const name = `Letter ${owner?.type === 'text' ? owner.letters.findIndex((x) => x.id === use) + 1 || '' : ''}`.trim()
    return rest[0] ? `${name}, ${lower(letterOf(rest[0])?.[0] ?? spell(rest[0]))}` : name
  }
  if (list === 'transition' && use === 'params' && rest[0]) {
    const known = allTransitions.find((x) => x.id === scene?.transition?.type)?.params.find((x) => x.name === rest[0])
    return `Transition ${lower(shortLabel(known?.label ?? spell(rest[0])))}`
  }
  if (owner?.type === 'recording' && RECORDING[path]) return RECORDING[path]
  if (use === undefined || (list !== 'moves' && list !== 'effects' && list !== 'masks')) return settingLabel(path)
  if (list === 'masks') return rest[0] ? `Mask ${lower(MASK[rest[0]]?.[0] ?? spell(rest[0]))}` : 'Mask'
  const kind = list === 'moves' ? (owner?.moves ?? scene?.camera.moves)?.find((m) => m.id === use)?.move : owner?.effects.find((x) => x.id === use)?.effect
  const known = (list === 'moves' ? [...allMoves, ...layerMoves] : effects).find((x) => x.id === kind), name = known?.name ?? (kind ? spell(kind) : list === 'moves' ? 'Move' : 'Effect')
  const what = rest[0] === 'params' ? rest[1] : rest[0]
  if (what === undefined) return name
  const label = rest[0] === 'params' ? (known?.params.find((x) => x.name === what)?.label ?? spell(what)) : ({ at: 'Start', duration: 'Length' }[what] ?? spell(what))
  return `${name} ${lower(shortLabel(label))}`
}

const round = (n: number) => String(Math.round(n * 100) / 100)
/** A number as it is shown, such as "50 %" for 0.5. */
export const describeNumber = (v: number, unit: Unit): string => unit === '%' ? `${round(v * 100)} %` : unit === '°' ? `${round(v)}°` : unit ? `${round(v)} ${unit}` : round(v)
export function describeValue(path: string, v: unknown): string {
  if (v === undefined || v === null) return 'none'
  if (typeof v === 'number') return describeNumber(v, settingUnit(path))
  if (typeof v === 'boolean') return v ? 'on' : 'off'
  if (typeof v === 'string') return path === 'text' ? `“${v.length > 29 ? `${v.slice(0, 28)}…` : v}”` : v.length > 40 ? 'changed' : v
  if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'number')) return v.map((x) => describeNumber(x, settingUnit(path))).join(', ')
  if (typeof v === 'object') {
    if ('keys' in v) return 'animated'
    if ('kind' in v) return v.kind === 'solid' && 'color' in v ? describeValue(path, v.color) : 'a gradient'
  }
  return 'changed'
}
