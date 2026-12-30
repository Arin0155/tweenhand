import { useState } from 'react'
import { projectDuration } from '../../document/schema.ts'
import { type Format, FORMATS, type Gif, GIF_RATES, shotsOf, spaceFor, type Wish } from '../../export/format.ts'
import { tip } from './actions.ts'
import { Icon } from './icons.tsx'
import { attempt, get, project, set, useApp } from './state.ts'

const PANEL = 'export-panel'
export const toggleExport = () => void document.getElementById(PANEL)?.togglePopover()
const hide = () => document.getElementById(PANEL)?.hidePopover()

/** The button in the bar, and the panel under it. The export goes on when the panel is closed. */
export function Export() {
  const x = useApp((s) => s.exporting), share = x && 'done' in x ? Math.floor((x.done / x.total) * 100) : null, [place, setPlace] = useState<{ folder: string; name: string } | null>(null), [wish, setWish] = useState<Wanted>({ format: 'mp4', clear: false, silent: false, gif: { width: 960, fps: 15 } })
  const look = (pick: boolean) => attempt(async () => {
    const next = await window.bridge.exportPlace(pick)
    setPlace((old) => (pick && old ? { ...next, name: old.name } : next))
  })
  return (
    <>
      <button type="button" className="tb pri" title={tip('export')} popoverTarget={PANEL} aria-label={share === null ? 'Export' : `Exporting, ${share} %`}><Icon name="export" />{share === null ? 'Export' : `${share} %`}</button>
      <div id={PANEL} className="export" popover="auto" role="dialog" aria-label="Export" onToggle={(e) => (e.newState === 'open' ? void look(false) : setPlace(null))}>
        {x && 'done' in x ? <Progress {...x} /> : x && 'finished' in x ? <Finished out={x.finished} /> : place && <Form key={place.folder} wish={wish} onWish={(to) => setWish({ ...wish, ...to })} place={place} problem={x?.error ?? null} onName={(name) => setPlace({ ...place, name })} onFolder={() => void look(true)} />}
      </div>
    </>
  )
}

type Wanted = Wish & { format: Format; gif: Gif }
const size = (bytes: number) => (bytes < 1e9 ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : `${(bytes / 1e9).toFixed(1)} GB`)
function About({ wish }: { wish: Wanted }) {
  const p = useApp(project)!, t = useApp((s) => s.t), length = projectDuration(p)
  if (wish.format === 'png') return `One picture, ${p.width} × ${p.height}: the frame at ${t.toFixed(2)} s`
  if (wish.format === 'gif') return `${length.toFixed(2)} s. Loops, without sound`
  const { frames } = shotsOf(p, wish.format, {}), video = `${p.width} × ${p.height}, ${p.fps} frames a second, ${length.toFixed(2)} s`
  return wish.format === 'mov' ? `ProRes 4444 for editing, with sound. ${video}. Up to ${size(spaceFor('mov', p.width, p.height, frames, wish.gif))}` : video
}
function Settings({ wish, onWish }: { wish: Wanted; onWish(to: Partial<Wanted>): void }) {
  const toggle = (name: string, on: boolean, to: Partial<Wanted>) => (
    <div className="f"><label htmlFor="export-switch">{name}</label><button type="button" id="export-switch" role="switch" className="switch" aria-label={name} aria-checked={on} onClick={() => onWish(to)} /></div>
  )
  return (
    <>
      <div className="kinds" role="group" aria-label="Format">{FORMATS.map((f) => <button key={f} type="button" aria-pressed={wish.format === f} onClick={() => onWish({ format: f })}>{f.toUpperCase()}</button>)}</div>
      {wish.format === 'mp4' && toggle('Sound', !wish.silent, { silent: !wish.silent })}
      {(wish.format === 'mov' || wish.format === 'png') && toggle('Transparent background', !!wish.clear, { clear: !wish.clear })}
      {wish.format === 'gif' && (
        <div className="two">
          <div className="f"><label htmlFor="export-width">Width</label><input id="export-width" type="number" min={16} step={1} required value={wish.gif.width || ''} onChange={(e) => onWish({ gif: { ...wish.gif, width: e.target.valueAsNumber || 0 } })} /></div>
          <div className="f"><label htmlFor="export-rate" title="Frames a second">Rate</label><select id="export-rate" aria-label="Frames a second" value={wish.gif.fps} onChange={(e) => onWish({ gif: { ...wish.gif, fps: Number(e.target.value) as Gif['fps'] } })}>{GIF_RATES.map((n) => <option key={n} value={n}>{n} fps</option>)}</select></div>
        </div>
      )}
      <p className="hint"><About wish={wish} /></p>
    </>
  )
}
function Form({ wish, onWish, place, problem, onName, onFolder }: { wish: Wanted; onWish(to: Partial<Wanted>): void; place: { folder: string; name: string }; problem: string | null; onName(name: string): void; onFolder(): void }) {
  const p = useApp(project)!, missing = useApp((s) => s.broken.length), [bad, setBad] = useState<string | null>(null)
  const go = () => {
    set({ exporting: null })
    const { format, clear, silent, gif } = wish
    window.bridge.export(place.name, format, { ...((format === 'mov' || format === 'png') && { clear }), ...(format === 'mp4' && { silent }), ...(format === 'gif' && { gif }), ...(format === 'png' && { at: get().t }) }).then(() => setBad(null), (e: Error) => setBad(e.message))
  }
  return (
    <form onSubmit={(e) => (e.preventDefault(), go())}>
      <div className="f"><label htmlFor="export-name">Name</label><input id="export-name" autoFocus autoComplete="off" value={place.name} onChange={(e) => onName(e.target.value)} /></div>
      <Settings wish={wish} onWish={onWish} />
      <div className="place"><span title={place.folder}><bdi>{place.folder}</bdi></span><button type="button" className="tb" onClick={onFolder}>Choose</button></div>
      {missing > 0 && <p className="hint warned">{missing === 1 ? 'One thing in this project is missing or broken' : `${missing} things in this project are missing or broken`}. The triangles in the timeline say what.</p>}
      {(bad ?? problem) && <p className="hint warned" role="alert">{bad ?? problem}</p>}
      <button type="submit" className="tb pri" disabled={!place.name.trim() || !p.scenes.length}>Export</button>
    </form>
  )
}
function left(done: number, total: number, since: number): string {
  if (done < 10) return ''
  const s = Math.ceil(((Date.now() - since) / 1000 / done) * (total - done))
  return `, about ${s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`} left`
}
function Progress({ preparing, done, total, out, since }: { preparing?: number; done: number; total: number; out: string; since: number }) {
  return (
    <>
      <b>{out.split('/').at(-1)}</b>
      <div className="bar" role="progressbar" aria-label="Export" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><i style={{ width: `${(done / total) * 100}%` }} /></div>
      <p className="hint">{preparing !== undefined ? `Preparing the recordings, ${Math.floor(preparing * 100)} %` : `${done} of ${total} ${total === 1 ? 'frame' : 'frames'}${left(done, total, since)}`}. You can go on working; the file keeps what you had when it began.</p>
      <button type="button" className="tb" onClick={() => void attempt(() => window.bridge.cancelExport())}>Cancel</button>
    </>
  )
}
function Finished({ out }: { out: string }) {
  return (
    <>
      <b>{out.split('/').at(-1)}</b>
      <p className="hint">It is ready.</p>
      <div className="two">
        <button type="button" className="tb" onClick={() => (hide(), set({ exporting: null }))}>Done</button>
        <button type="button" className="tb pri" onClick={() => void attempt(() => window.bridge.showExport())}>Show in Finder</button>
      </div>
    </>
  )
}
