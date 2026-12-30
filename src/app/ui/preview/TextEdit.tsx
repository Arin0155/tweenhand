import { useLayoutEffect, useRef, useState } from 'react'
import { allLayers, type TextLayer } from '../../../document/schema.ts'
import type { Pt } from '../../../engine/render.ts'
import { list } from '../setting.ts'
import { commit, draft, get, project, set, useApp } from '../state.ts'
import { flat, ownPlace } from './geometry.ts'

const FIELD = 'typing'
export const typingField = () => document.querySelector<HTMLTextAreaElement>(`.${FIELD}`)
const textOf = (id: string) => allLayers(project()!).find((l) => l.id === id) as TextLayer

/** Typing on the preview. The engine keeps drawing the letters; an unseen field takes the keys, and the cursor is drawn here. */
export function TextEdit() {
  const id = useApp((s) => s.editing)
  return id && <Editor key={id} id={id} />
}
function Editor({ id }: { id: string }) {
  const text = useApp((s) => (allLayers(project(s)!).find((l) => l.id === id) as TextLayer).text), field = useRef<HTMLTextAreaElement>(null), [range, setRange] = useState<[number, number]>([0, 0])
  useLayoutEffect(() => {
    const el = field.current!, follow = () => setRange([el.selectionStart, el.selectionEnd])
    el.focus()
    el.select()
    document.addEventListener('selectionchange', follow)
    return () => document.removeEventListener('selectionchange', follow)
  }, [])
  return (
    <>
      <textarea
        ref={field} className={FIELD} aria-label="Text on the preview" value={text} spellCheck={false} wrap="off"
        onChange={(e) => draft([{ op: 'setLayer', layer: id, set: { text: e.target.value } }], `Text of ${list([textOf(id)])}`)}
        onBlur={() => (void commit(), get().editing === id && set({ editing: null }))}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' && !(e.key === 'Enter' && e.metaKey)) return
          e.preventDefault()
          e.stopPropagation()
          e.currentTarget.blur()
        }}
      />
      <Marks id={id} range={range} />
    </>
  )
}
function Marks({ id, range: [from, to] }: { id: string; range: [number, number] }) {
  const q = useApp((s) => s.quads.find((x) => x.id === id)), carets = useApp((s) => s.carets), w = useApp((s) => project(s)!.width), h = useApp((s) => project(s)!.height)
  if (!q || !carets.length) return null
  const m = ownPlace(q), at = (x: number, y: number): Pt => flat(m, q.box[0] + x, q.box[1] + y) ?? [0, 0], line = carets[Math.min(from, carets.length - 1)]!
  const parts = carets.slice(from, to).flatMap((c, i) => {
    const next = carets[from + i + 1]
    return next && next.top === c.top && next.x > c.x ? [[at(c.x, c.top), at(next.x, c.top), at(next.x, c.bottom), at(c.x, c.bottom)]] : []
  })
  const [[x1, y1], [x2, y2]] = [at(line.x, line.top), at(line.x, line.bottom)]
  return (
    <svg className="ov marks" viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} aria-hidden="true">
      {parts.map((c) => <polygon key={c.join()} className="picked" points={c.join(' ')} />)}
      {from === to && <line key={`${x1} ${y1}`} className="caret" {...{ x1, y1, x2, y2 }} />}
    </svg>
  )
}
