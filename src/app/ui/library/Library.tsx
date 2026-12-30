import { useEffect, useRef, useState } from 'react'
import { type CatalogEntry, entries, layerMoves, searchCatalog } from '../../../catalog/index.ts'
import { newLayers } from '../../../catalog/particles.ts'
import { poster } from '../../../catalog/samples.ts'
import { Icon } from '../icons.tsx'
import { type AppState, project, set, useApp } from '../state.ts'
import { type Sample, sampleOf } from '../worker.ts'
import { addToSelection, carry, carryFile, type Entry, isDrawing, isPicture, isRecording, isSound, pickFiles, placeFile } from './add.ts'

const BUILT_IN = [...entries(), ...newLayers], NAMES = { move: 'Moves', effect: 'Effects', file: 'Files' } as const
type Part = AppState['part'] | 'effect' | 'new'
const PARTS = { text: 'Text', layer: 'Layers', transition: 'Transitions' } as const, WORDS: Record<Part, string> = { ...PARTS, effect: 'Effects', new: 'New layers' }
const partOf = (x: CatalogEntry): Part => (x.kind === 'layer' ? 'new' : x.kind !== 'move' ? x.kind : layerMoves.some((m) => m.id === x.id) ? 'layer' : 'text')
const HOW: Record<Part, string> = {
  text: 'Drag it onto a text, or double-click to add it to what is selected', layer: 'Drag it onto a layer, or double-click to add it to what is selected', effect: 'Drag it onto a layer, or double-click to add it to what is selected',
  new: 'Drag it onto the preview, or double-click to add it to this scene',
  transition: 'Drag it between two scenes, or double-click to put it on the cut nearest to the playhead',
}
export function Library() {
  const tab = useApp((s) => s.library), fresh = useApp((s) => s.fresh), chosen = useApp((s) => s.part), effects = useApp((s) => s.effects), errors = useApp((s) => s.effectErrors), [query, setQuery] = useState('')
  const part: Part = tab === 'effect' ? (fresh ? 'new' : 'effect') : chosen, all = searchCatalog(query, [...BUILT_IN.filter((x) => x.kind !== 'effect'), ...effects]), found = all.filter((x) => partOf(x) === part)
  const others = query ? (Object.keys(WORDS) as Part[]).map((k) => [k, all.filter((x) => partOf(x) === k).length] as const).filter(([k, n]) => k !== part && n > 0) : []
  const go = (k: Part) => set(k === 'effect' || k === 'new' ? { library: 'effect', fresh: k === 'new' } : { library: 'move', part: k })
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Library">
        {(['move', 'effect', 'file'] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => set({ library: k })}>{NAMES[k]}</button>)}
      </div>
      {tab === 'file' ? <Files /> : (
        <>
          <label className="find"><Icon name="search" /><input type="search" placeholder={`Search ${NAMES[tab].toLowerCase()}`} aria-label={`Search ${NAMES[tab].toLowerCase()}`} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (query ? setQuery('') : e.currentTarget.blur())} /></label>
          <div className="kinds" role="group" aria-label={tab === 'move' ? 'Which moves' : 'Effects or new layers'}>{(tab === 'move' ? (Object.keys(PARTS) as Part[]) : (['effect', 'new'] as const)).map((k) => <button key={k} type="button" aria-pressed={part === k} onClick={() => go(k)}>{WORDS[k]}</button>)}</div>
          <div className="cards">
            {found.map((c) => <Card key={`${c.kind}/${c.id}`} entry={c} tip={`${c.description}\n${HOW[part]}`} />)}
            {part === 'effect' && !query && errors.map((x) => <div key={x.id} className="broken"><Icon name="warn" /><b>{x.id}</b> cannot run: {x.message}</div>)}
            {(!found.length || others.length > 0) && <p className="hint more">{found.length ? 'Also' : 'Nothing found here.'}{others.map(([k, n]) => <button key={k} type="button" className="link" onClick={() => go(k)}>{n} in {WORDS[k]}</button>)}</p>}
          </div>
        </>
      )}
    </>
  )
}

/** A move or an effect, shown by the engine itself. Its pictures are drawn when it is first seen. */
function Card({ entry, tip }: { entry: Entry; tip: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), sample = useRef<Sample | null>(null), playing = useRef(0), dir = useApp((s) => s.shared!.dir), files = useApp((s) => s.files)
  // Built-in ones never change.
  const version = BUILT_IN.some((x) => x.id === entry.id) ? '' : `${dir}/${files}`
  const draw = (n: number) => {
    const s = sample.current, size = s ? s.width * s.height * 4 : 0
    if (s) canvas.current?.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(s.rgba, n * size, size), s.width, s.height), 0, 0)
  }
  useEffect(() => {
    let gone = false
    const watch = new IntersectionObserver((seen) => {
      if (!seen.some((x) => x.isIntersecting)) return
      watch.disconnect()
      // Without its picture a card can still be used.
      sampleOf(entry.kind, entry.id, version).then((s) => !gone && ((sample.current = s), draw(poster(entry.kind, entry.id))), () => {})
    }, { rootMargin: '120px' })
    watch.observe(canvas.current!)
    return () => ((gone = true), watch.disconnect(), cancelAnimationFrame(playing.current))
  }, [entry.kind, entry.id, version])
  const play = () => {
    const from = performance.now(), step = (now: number) => {
      draw(Math.floor(Math.max(0, now - from) / 100) % (sample.current?.frames ?? 1))
      playing.current = requestAnimationFrame(step)
    }
    cancelAnimationFrame(playing.current)
    playing.current = requestAnimationFrame(step)
  }
  const rest = () => (cancelAnimationFrame(playing.current), draw(poster(entry.kind, entry.id)))
  return (
    // A press with the keyboard counts as a click with no pointer.
    <button type="button" className="card" title={tip} onPointerDown={(e) => carry(e, entry)} onPointerEnter={play} onPointerLeave={rest} onDoubleClick={() => addToSelection(entry)} onClick={(e) => e.detail === 0 && addToSelection(entry)}>
      <canvas ref={canvas} className="im" width={240} height={112} aria-hidden />
      <span>{entry.name}</span>
    </button>
  )
}

/** The names of the pictures in the project, and all others but fonts with `more`. */
export function usePictures(more = false): string[] {
  const dir = useApp((s) => s.shared!.dir), files = useApp((s) => s.files), [names, setNames] = useState<string[]>([])
  useEffect(() => {
    let gone = false
    void fetch(`/list?path=${encodeURIComponent(`${dir}/assets`)}`).then((r) => r.json()).then((all: string[]) => gone || setNames(all.filter((f) => (isPicture(f) || (more && (isDrawing(f) || isRecording(f) || isSound(f)))) && !f.startsWith('.')).sort()))
    return () => void (gone = true)
  }, [dir, files, more])
  return names
}
function Files() {
  const dir = useApp((s) => s.shared!.dir), fonts = useApp((s) => project(s)!.fonts), names = usePictures(true)
  return (
    <div className="cards">
      <button type="button" className="tb wide" onClick={() => pickFiles(null)}>Add files</button>
      {names.map((f) => isSound(f) ? <Tone key={f} path={`assets/${f}`} /> : isRecording(f) ? <Film key={f} dir={dir} path={`assets/${f}`} /> : <Picture key={f} dir={dir} path={`assets/${f}`} />)}
      <p className="hint wide">Pictures, recordings, sound, SVGs and fonts. Or drop them here from the Finder. On the preview, a picture or a recording becomes a layer where you drop it, and an SVG becomes shapes that you can edit. Sound is heard from the playhead on.</p>
      <dl className="fonts wide"><dt>Fonts</dt>{['System', ...Object.keys(fonts)].map((f) => <dd key={f} title={fonts[f]}>{f}</dd>)}</dl>
    </div>
  )
}
function Picture({ dir, path }: { dir: string; path: string }) {
  const image = useRef<HTMLImageElement>(null), name = path.split('/').at(-1)!, size = () => ({ width: image.current!.naturalWidth, height: image.current!.naturalHeight }), ready = () => size().width > 0
  return (
    <button type="button" className="card" title={`${name}\nDrag it onto the preview, or double-click to put it in the middle`} onPointerDown={(e) => ready() && carryFile(e, path, size())} onDoubleClick={() => ready() && placeFile(path, size())} onClick={(e) => e.detail === 0 && ready() && placeFile(path, size())}>
      <img ref={image} className="im" alt="" draggable={false} src={`/file?path=${encodeURIComponent(`${dir}/${path}`)}`} />
      <span>{name}</span>
    </button>
  )
}

/** Its first picture shows once a layer uses it. */
function Film({ dir, path }: { dir: string; path: string }) {
  const folder = useApp((s) => s.recordings[`${dir}/${path}`]?.folder), name = path.split('/').at(-1)!, size = { width: 1920, height: 1080 }
  return (
    <button type="button" className="card" title={`${name}\nDrag it onto the preview, or double-click to put it in the middle`} onPointerDown={(e) => carryFile(e, path, size)} onDoubleClick={() => placeFile(path, size)} onClick={(e) => e.detail === 0 && placeFile(path, size)}>
      {folder ? <img className="im" alt="" draggable={false} src={`/file?path=${encodeURIComponent(`${folder}/half/000000.jpg`)}`} /> : <span className="im film"><Icon name="film" /></span>}
      <span>{name}</span>
    </button>
  )
}
function Tone({ path }: { path: string }) {
  const name = path.split('/').at(-1)!, size = { width: 0, height: 0 }
  return (
    <button type="button" className="card" title={`${name}\nDouble-click, or drag it onto the preview, to hear it from the playhead on`} onPointerDown={(e) => carryFile(e, path, size)} onDoubleClick={() => placeFile(path, size)} onClick={(e) => e.detail === 0 && placeFile(path, size)}>
      <span className="im film"><Icon name="sound" /></span>
      <span>{name}</span>
    </button>
  )
}
/** What is being dragged out of the library, next to the pointer. */
export function Carried() {
  const c = useApp((s) => s.carried)
  return c && <div className={`ghost ${c.refusal ? 'no' : c.ids.length ? 'yes' : ''}`} role="status" style={{ left: c.x, top: c.y }}><b>{c.name}</b>{c.refusal && <span>{c.refusal}</span>}</div>
}
