import { useEffect } from 'react'
import { fromCmds, mapOutline, toPath } from '../../../document/outline.ts'
import type { Pt } from '../../../engine/render.ts'
import { get, project, set, shownZoom, useApp } from '../state.ts'
import { cmdsOf } from '../worker.ts'
import { placeOf, pressHandle, pressKnot, shaped } from './points.ts'

/** The points of a drawn shape or a mask, and the line that the pen is drawing. */
export function PathEdit() {
  const pen = useApp((s) => s.pen), shaping = useApp((s) => s.shaping), px = 1 / useApp(shownZoom)
  return (
    <>
      {shaping && <Points px={px} />}
      {pen && (
        <g className="points">
          <path d={toPath([{ knots: pen.to ? [...pen.knots, { x: pen.to[0], y: pen.to[1], in: [0, 0], out: [0, 0] }] : pen.knots, closed: false }])} />
          {pen.knots.map((n, i) => <circle key={i} className={i === 0 ? 'begin' : ''} cx={n.x} cy={n.y} r={3.5 * px} />)}
          {!pen.to && pen.knots.slice(-1).map((n) => <path key="h" className="arm" d={`M${n.x + n.in[0]} ${n.y + n.in[1]}L${n.x + n.out[0]} ${n.y + n.out[1]}`} />)}
        </g>
      )}
    </>
  )
}
function Points({ px }: { px: number }) {
  // Also draws again when the project or the place of the layer changes.
  const s = useApp((s) => s.shaping)!, now = useApp(project) && shaped(s), q = useApp((x) => x.quads.find((q) => q.id === s.layer)), path = now?.path, held = s.held !== null
  useEffect(() => {
    if (path === undefined) return set({ shaping: null })
    if (held || path === s.path) return
    let gone = false
    void cmdsOf(path).then((cmds) => {
      const old = get().shaping
      if (!gone && old) set({ shaping: cmds ? { ...old, path, outline: fromCmds(cmds), knot: null } : null })
    })
    return () => void (gone = true)
  }, [path, held, s.path])
  if (!now || !q || (!held && path !== s.path)) return null
  const outline = s.held?.outline ?? s.outline, to = s.held?.place ?? placeOf(now.l, q, now.mask, outline).to, shown = mapOutline(outline, to)
  const arm = (n: Pt, h: Pt) => (h[0] || h[1]) && <path className="arm" d={`M${n[0]} ${n[1]}l${h[0]} ${h[1]}`} />
  return (
    <g className="points">
      <path d={toPath(shown)} />
      {shown.map((part, i) => part.knots.map((n, j) => {
        const on = s.knot?.[0] === i && s.knot[1] === j
        return (
          <g key={`${i}.${j}`}>
            {on && (['in', 'out'] as const).map((side) => (n[side][0] || n[side][1]) !== 0 && (
              <g key={side}>
                {arm([n.x, n.y], n[side])}
                <circle cx={n.x + n[side][0]} cy={n.y + n[side][1]} r={3 * px} />
                <circle className="grip" data-side={side} cx={n.x + n[side][0]} cy={n.y + n[side][1]} r={8 * px} onPointerDown={(e) => pressHandle(e, [i, j], side)} />
              </g>
            ))}
            <rect className={on ? 'on' : ''} x={n.x - 3.5 * px} y={n.y - 3.5 * px} width={7 * px} height={7 * px} />
            <rect className="grip" data-knot={`${i}.${j}`} x={n.x - 7 * px} y={n.y - 7 * px} width={14 * px} height={14 * px} onPointerDown={(e) => pressKnot(e, [i, j])} />
          </g>
        )
      }))}
    </g>
  )
}
