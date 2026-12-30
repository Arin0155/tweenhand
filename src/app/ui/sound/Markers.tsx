import { useState } from 'react'
import type { Marker } from '../../../document/schema.ts'
import { run, tip } from '../actions.ts'
import { NumAt, Section, TextField } from '../fields.tsx'
import { IconButton } from '../icons.tsx'
import { useSetting } from '../setting.ts'
import { change, project, setTime, useApp } from '../state.ts'
import { type Lanes, pressMarker } from '../timeline/drags.ts'
import { Rename } from '../timeline/Rename.tsx'
import { nameOf, removeMarker, setMarker } from './sounds.ts'

const inside = (v: Lanes) => (m: Marker) => m.t >= v.start - 1e-6 && m.t <= v.start + v.scene.duration + 1e-6
/** The markers on the ruler. */
export function Flags({ v, pad }: { v: Lanes; pad: number }) {
  const all = useApp((s) => project(s)!.markers), [renaming, setRenaming] = useState<string | null>(null)
  return all.filter(inside(v)).map((m) => {
    const left = pad + (m.t - v.start) * v.px
    if (renaming === m.id) return <span key={m.id} className="mark open" style={{ left }}><Rename value={m.name} label="Name of the marker" onDone={(name) => (setRenaming(null), name !== null && void change([setMarker(m, { name })], `Name of a marker: “${name}”`))} /></span>
    return (
      <button
        type="button" key={m.id} className="mark" style={{ left }} aria-label={nameOf(m)} title={`${nameOf(m)}. Drag to move it, double-click to name it, ⌫ removes it`}
        onPointerDown={(e) => pressMarker(e, v, m)} onDoubleClick={(e) => (e.stopPropagation(), setRenaming(m.id))} onClick={(e) => e.detail === 0 && setTime(m.t)}
        onKeyDown={(e) => {
          if (e.key !== 'Backspace' && e.key !== 'Delete') return
          e.preventDefault()
          removeMarker(m)
        }}
      >{m.name || '\u2009'}</button>
    )
  })
}
export function MarkerLines({ v, pad }: { v: Lanes; pad: number }) {
  const all = useApp((s) => project(s)!.markers)
  return all.filter(inside(v)).map((m) => <i key={m.id} className="markline" style={{ left: pad + (m.t - v.start) * v.px }} />)
}
/** All markers of the video, in the settings. */
export function MarkerList() {
  const all = useApp((s) => project(s)!.markers).toSorted((a, b) => a.t - b.t)
  return (
    <Section title="Markers" add={<IconButton icon="plus" tip={tip('marker')} onClick={() => run('marker')} />}>
      <p className="hint">Press M while it plays to set one. What you drag in the timeline snaps to them.</p>
      {all.map((m) => <One key={m.id} m={m} />)}
    </Section>
  )
}
function One({ m }: { m: Marker }) {
  const name = useSetting(`markers.${m.id}.name`, { name: 'Marker' })
  return (
    <div className="marker">
      {m.yours.includes('*') && <button type="button" className="you" title="You set this marker. Click to let Claude change it" aria-label={`Let Claude change ${nameOf(m)}`} onClick={() => void change([setMarker(m, { yours: m.yours.filter((x) => x !== '*') })], `Let Claude change ${nameOf(m)}`)} />}
      <TextField s={name} label="Name" hint="No name" />
      <NumAt path={`markers.${m.id}.t`} name={`Time of ${nameOf(m)}`} label="At" unit="s" min={0} step={0.1} keys={false} />
      <IconButton icon="minus" tip={`Remove ${m.name ? `marker “${m.name}”` : 'this marker'}`} onClick={() => removeMarker(m)} />
    </div>
  )
}
