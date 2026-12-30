import { useMemo, useRef } from 'react'
import { describeNumber, settingUnit } from '../../../document/labels.ts'
import { easePicked, type KeyRef } from '../../../document/picked.ts'
import type { Anim, Layer } from '../../../document/schema.ts'
import { valueOf } from '../../../document/settings.ts'
import { isKeyed } from '../../../engine/animate.ts'
import type { Pt } from '../../../engine/render.ts'
import { drag } from '../drag.ts'
import { list } from '../setting.ts'
import { draft, project, set, useApp } from '../state.ts'
import type { Lanes } from '../timeline/drags.ts'
import { keyName, pressKeys } from './pick.ts'
import { curvePoints, easeFrom, handles, type KeyList } from './view.ts'

export type Curve = { l: Layer; path: string; key: string }
const ROOM = 24
const animOf = (c: Curve) => valueOf(c.l, c.path) as Anim<number>

/** The lowest and highest value of a curve, with its handles. */
function reach(a: Anim<number>): [low: number, high: number] {
  const values = !isKeyed(a) ? [a] : [...curvePoints(a, a.keys[0]!.t, a.keys.at(-1)!.t, 200).map((p) => p[1]), ...a.keys.flatMap((_, i) => { const h = handles(a, i); return h ? [h.out[1], h.in[1]] : [] })]
  const low = Math.min(...values), high = Math.max(...values), pad = high - low > 1e-6 ? 0 : Math.abs(high) * 0.5 || 1
  return [low - pad, high + pad]
}
/** Lines at round values. */
function lines(low: number, high: number): number[] {
  const rough = (high - low) / 4, ten = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].find((s) => s * ten >= rough)! * ten, first = Math.ceil(low / step - 1e-9)
  return Array.from({ length: Math.floor(high / step + 1e-9) - first + 1 }, (_, i) => (first + i) * step)
}

/** The curves of the selected layers, each with its own scale. The one in front shows its values and handles. */
export function Graph({ v, curves, front, left, width, height }: { v: Lanes; curves: Curve[]; front: Curve | undefined; left: number; width: number; height: number }) {
  const picked = useApp((s) => s.picked), names = useMemo(() => new Set(picked.map(keyName)), [picked]), changing = useApp((s) => s.draft !== null), scales = useRef(new Map<string, [number, number]>())
  // The scale waits until the pointer is let go, or the curve would run away from it.
  const scale = new Map(curves.map((c) => [c.key, (changing && scales.current.get(c.key)) || reach(animOf(c))]))
  scales.current = scale
  const tall = Math.max(10, height - ROOM * 2), x = (c: Curve, t: number) => 14 + (c.l.start + t) * v.px - left
  const per = (c: Curve) => { const [low, high] = scale.get(c.key)!; return (high - low) / tall }, y = (c: Curve, value: number) => ROOM + (scale.get(c.key)![1] - value) / per(c)
  const line = (c: Curve) => `M${curvePoints(animOf(c), (left - 14) / v.px - c.l.start, (left + width) / v.px - c.l.start, Math.ceil(width / 3)).map(([t, value]) => `${x(c, t).toFixed(1)} ${y(c, value).toFixed(1)}`).join('L')}`
  const perOf = (ref: KeyRef) => { const c = curves.find((c) => c.l.id === ref.layer && c.path === ref.path); return c ? per(c) : 0 }

  const grip = (c: Curve, i: number, side: 'out' | 'in') => (e: React.PointerEvent) => {
    const p = project()!, a = animOf(c) as KeyList, h = handles(a, i)!, k = a.keys[i]!, one = per(c)
    if (e.button !== 0 || c.l.locked) return
    e.stopPropagation()
    drag(e, {
      move(dx, dy) {
        const to: Pt = [h[side][0] + dx / v.px, h[side][1] - dy * one], ease = easeFrom(a, i, side === 'out' ? to : h.out, side === 'in' ? to : h.in) as { bezier: [number, number, number, number] }
        draft(easePicked(p, [{ layer: c.l.id, path: c.path, t: k.t }], { bezier: ease.bezier.map((n) => Math.round(n * 1000) / 1000) as typeof ease.bezier }), `Curve of ${list([c.l])}`)
      },
    })
  }
  const keys = (c: Curve) => {
    const a = animOf(c)
    return isKeyed(a) && a.keys.map((k, i) => {
      const ref = { layer: c.l.id, path: c.path, t: k.t }, at = `${x(c, k.t)} ${y(c, k.v)}`
      return (
        <rect
          key={i} className={`gk ${c === front ? 'hot' : ''} ${names.has(keyName(ref)) ? 'on' : ''}`} data-keys={JSON.stringify([ref])} x={x(c, k.t) - 4.5} y={y(c, k.v) - 4.5} width={9} height={9} transform={`rotate(45 ${at})`}
          onPointerDown={(e) => (c !== front && set({ front: c.key }), pressKeys(e, v, [ref], c.l.start + k.t, perOf))}
        />
      )
    })
  }
  const a = front && animOf(front), [low, high] = front ? scale.get(front.key)! : [0, 0], unit = front ? settingUnit(front.path) : ''
  const others = curves.filter((c) => c !== front)
  return (
    <svg className="graph" width={width} height={height} style={{ left }} role="img" aria-label="Curves">
      {front && lines(low, high).map((n) => <g key={n}><line className={Math.abs(n) < 1e-9 ? 'zero' : 'gl'} x1={0} x2={width} y1={y(front, n)} y2={y(front, n)} /><text x={6} y={y(front, n) - 4}>{describeNumber(n, unit)}</text></g>)}
      {others.map((c) => <path key={c.key} d={line(c)} onPointerDown={(e) => (e.stopPropagation(), set({ front: c.key }))} />)}
      {others.map((c) => <g key={c.key}>{keys(c)}</g>)}
      {front && <path className="hot" d={line(front)} />}
      {front && a !== undefined && isKeyed(a) && a.keys.map((k, i) => {
        const h = handles(a, i), next = a.keys[i + 1]
        return h && next && (
          <g key={i} className="tan">
            <line x1={x(front, k.t)} y1={y(front, k.v)} x2={x(front, h.out[0])} y2={y(front, h.out[1])} /><line x1={x(front, next.t)} y1={y(front, next.v)} x2={x(front, h.in[0])} y2={y(front, h.in[1])} />
            <circle className="grip out" r={4} cx={x(front, h.out[0])} cy={y(front, h.out[1])} onPointerDown={grip(front, i, 'out')} /><circle className="grip in" r={4} cx={x(front, h.in[0])} cy={y(front, h.in[1])} onPointerDown={grip(front, i, 'in')} />
          </g>
        )
      })}
      {front && keys(front)}
    </svg>
  )
}
