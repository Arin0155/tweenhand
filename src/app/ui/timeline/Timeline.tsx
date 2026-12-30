import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { findMove } from '../../../catalog/index.ts'
import { describePath, describeValue } from '../../../document/labels.ts'
import { characters } from '../../../document/letters.ts'
import { type Layer, type Scene, sceneStart } from '../../../document/schema.ts'
import { valueOf } from '../../../document/settings.ts'
import { isKeyed } from '../../../engine/animate.ts'
import { type Curve, Graph } from '../curves/Graph.tsx'
import { keyName, pressEmpty, pressKeys } from '../curves/pick.ts'
import { drag } from '../drag.ts'
import { Key } from '../fields.tsx'
import { Icon, IconButton } from '../icons.tsx'
import { groupsOf } from '../preview/geometry.ts'
import { TargetContext, useSetting, useStill } from '../setting.ts'
import { iconOf } from '../settings/Settings.tsx'
import { change, get, project, select, set, useApp } from '../state.ts'
import { Flags, MarkerLines } from '../sound/Markers.tsx'
import { SoundRow, soundRows } from '../sound/Waveform.tsx'
import { currentScene, goInto } from './edit.ts'
import { type Drop, type Lanes, pressBar, pressMove, pressName, pressSide } from './drags.ts'
import { Rename } from './Rename.tsx'
import { animated, keyTimes, type Row, rowKey, rowsOf, ruler } from './view.ts'

const ROW = 22, HEAD = 26, NAMES = 232, PAD = 14, SPARE = 4

/** The rows for the curves of the selected layers. A layer gets a row of its own when there are several. */
function curveRows(scene: Scene, selection: string[], only: ReadonlyMap<string, readonly string[]>, letter: string | null): Row[] {
  const layers = scene.layers.filter((l) => selection.includes(l.id)).toReversed(), number = (l: Layer, path: string) => {
    const a = valueOf(l, path) as never
    return typeof (isKeyed(a) ? (a as { keys: { v: unknown }[] }).keys[0]!.v : a) === 'number'
  }
  return layers.flatMap((l): Row[] => {
    // With a letter chosen, those of the other letters would only be in the way.
    const paths = (only.get(l.id) ?? animated(l)).filter((path) => number(l, path) && (!letter || !path.startsWith('letters.') || path.startsWith(`letters.${letter}.`)))
    return [...(layers.length > 1 && paths.length ? [{ kind: 'layer', id: l.id, layer: l.id, depth: 0, open: null } as const] : []), ...paths.map((id) => ({ kind: 'property', id, layer: l.id, depth: 0, open: null }) as const)]
  })
}

/** The layers of the scene under the playhead, with their bars, keyframes and moves. */
export function Timeline() {
  const scene = useApp(currentScene), letter = useApp((s) => s.letter), selection = useApp((s) => s.selection), chosenOpen = useApp((s) => s.open), only = useApp((s) => s.only), curves = useApp((s) => s.curves), front = useApp((s) => s.front), carried = useApp((s) => s.carried?.ids.join('\n'))?.split('\n'), box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState({ top: 0, left: 0, width: 800, height: 300 }), [zoom, setZoom] = useState<number | null>(null), [guide, setGuide] = useState<number | null>(null), [drop, setDrop] = useState<Drop | null>(null), [renaming, setRenaming] = useState<string | null>(null), [caught, setCaught] = useState<DOMRect | null>(null)
  /** The time that has to stay under the pointer while zooming. */
  const hold = useRef<{ t: number; x: number } | null>(null)

  const open = useMemo(() => {
    if (!scene || !selection.length) return chosenOpen
    // What is selected can always be seen.
    const p = project()!, all = new Map(scene.layers.map((l) => [l.id, l]))
    return new Set([...chosenOpen, ...selection.flatMap((id) => (all.has(id) ? groupsOf(p, id, all) : []))])
  }, [scene, selection, chosenOpen])
  const rows = useMemo(() => (!scene ? [] : curves ? curveRows(scene, selection, only, letter) : rowsOf(scene, open, only)), [scene, open, only, curves, selection, letter]), layers = useMemo(() => new Map(scene?.layers.map((l) => [l.id, l])), [scene]), chosen = useMemo(() => new Set(selection), [selection])
  const lanes = Math.max(120, seen.width - NAMES - PAD * 2), fit = scene ? lanes / scene.duration : 1, px = Math.max(fit, zoom ?? 0), start = useApp((s) => (scene ? sceneStart(project(s)!, scene.id) : 0))

  useEffect(() => {
    const el = box.current!
    const look = () => setSeen((old) => {
      // Rows are drawn anew only when others come into view.
      const next = { top: Math.floor(el.scrollTop / ROW) * ROW, left: Math.floor(el.scrollLeft / 100) * 100, width: el.clientWidth, height: el.clientHeight }
      return Object.entries(next).every(([k, v]) => old[k as 'top'] === v) ? old : next
    })
    const watch = new ResizeObserver(look)
    watch.observe(el)
    el.addEventListener('scroll', look, { passive: true })
    return () => (watch.disconnect(), el.removeEventListener('scroll', look))
  }, [])
  useEffect(() => {
    const el = box.current!, wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const x = e.clientX - el.getBoundingClientRect().x - NAMES - PAD
      hold.current = { x, t: (x + el.scrollLeft) / px }
      setZoom(Math.min(4000, Math.max(fit, px * Math.exp(-e.deltaY * 0.01))))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [px, fit])
  useLayoutEffect(() => {
    if (hold.current) box.current!.scrollLeft = hold.current.t * px - hold.current.x
    hold.current = null
  }, [px])
  useEffect(() => {
    const el = box.current!, n = rows.findIndex((r) => r.kind === 'layer' && r.id === selection[0]), y = n * ROW
    if (n >= 0 && (y < el.scrollTop || y > el.scrollTop + el.clientHeight - HEAD - ROW)) el.scrollTop = y - (el.clientHeight - HEAD) / 2
    // Only when something else is selected; opening a row must not make the list jump.
  }, [selection])
  useEffect(() => {
    // P, S, R, T and U bring the rows they open into view.
    const el = box.current!, n = rows.findIndex((r) => r.layer === selection[0]), end = rows.findLastIndex((r) => r.layer === selection[0]) + 2, room = el.clientHeight - HEAD
    if (n >= 0 && end * ROW > el.scrollTop + room) el.scrollTop = Math.min(n * ROW, end * ROW - room)
  }, [only])

  const whole = useApp(project), files = useApp((s) => s.sounds), sounds = useMemo(() => (scene && whole && !curves ? soundRows(whole, start, start + scene.duration, files) : []), [scene, whole, curves, start, files])
  const v: Lanes | null = scene && { scene, start, px, guide: setGuide }, first = Math.max(0, Math.floor(seen.top / ROW) - SPARE), shown = rows.slice(first, first + Math.ceil(seen.height / ROW) + SPARE * 2)
  const height = (y: number) => (y - box.current!.getBoundingClientRect().y - HEAD + box.current!.scrollTop) / ROW
  const toggle = (id: string) => {
    const next = new Set(open)
    // Closing a group around the selection selects the group, or it would open again at once.
    if (next.delete(id)) selection.some((x) => x !== id && layers.has(x) && groupsOf(project()!, x, layers).includes(id)) && select([id])
    else next.add(id)
    // Opened again, a layer shows everything.
    set({ open: next, ...(only.has(id) && { only: new Map([...only].filter(([x]) => x !== id)) }) })
  }
  const lines: Curve[] = curves ? rows.flatMap((r) => (r.kind === 'property' ? [{ l: layers.get(r.layer)!, path: r.id, key: rowKey(r) }] : [])) : [], leading = lines.find((c) => c.key === front) ?? lines[0]
  return (
    <div className={`tl ${curves ? 'curves' : ''}`} ref={box} data-px={px} onPointerDown={(e) => e.target instanceof Element && !e.target.closest('.top, .tag, .bar, .wave, .key, .mv') && e.button === 0 && pressEmpty(e, e.currentTarget, setCaught)}>
      <div className="rows" style={{ width: scene ? NAMES + PAD * 2 + scene.duration * px : undefined, height: HEAD + (rows.length + sounds.length) * ROW + ROW }}>
        <div className="top">
          <div className="th" role="tablist" aria-label="What the timeline shows">
            <button type="button" role="tab" aria-selected={!curves} onClick={() => set({ curves: false })}>Timeline</button>
            <button type="button" role="tab" aria-selected={curves} onClick={() => set({ curves: true })}>Curves</button>
          </div>
          {v && <Ruler v={v} left={seen.left} width={lanes} onZoomOut={() => setZoom(null)} />}
        </div>
        {v && shown.map((row, i) => {
          const l = layers.get(row.layer)!, key = rowKey(row)
          return (
            <div key={key} data-row={key} data-layer={l.id} className={`line ${carried?.includes(l.id) && row.kind === 'layer' ? 'take' : ''} ${(curves ? key === leading?.key : chosen.has(l.id) && (row.kind !== 'letter' || !letter || row.id === `letters.${letter}`)) ? 'sel' : ''} ${row.kind} ${drop?.into && drop.row === first + i ? 'take' : ''} ${l.hidden ? 'hid' : ''}`} style={{ top: HEAD + (first + i) * ROW }}>
              <Name row={row} l={l} only={curves} renaming={renaming === key} onRename={(on) => setRenaming(on ? key : null)} onToggle={() => toggle(row.kind === 'letter' ? key : l.id)} onPress={(e) => {
                if (row.kind === 'property') set({ front: key })
                if (!curves) pressName(e, v, rows, l.id, height, setDrop)
                const own = /^letters\.([^.]+)/.exec(row.id)?.[1]
                if (own && e.button === 0) set({ letter: own })
              }} />
              {!curves && <div className="lane"><Lane row={row} l={l} v={v} /></div>}
            </div>
          )
        })}
        {v && sounds.map((s, i) => <SoundRow key={s.id} s={s} v={v} top={HEAD + (rows.length + i) * ROW} />)}
        {sounds.length > 0 && <i className="divide" style={{ top: HEAD + rows.length * ROW }} />}
        {v && !curves && <MarkerLines v={v} pad={NAMES + PAD} />}
        {v && curves && <div className="graphs"><Graph v={v} curves={lines} front={leading} left={seen.left} width={seen.width - NAMES + 100} height={Math.max(40, seen.height - HEAD)} /></div>}
        {curves && !lines.length && <p className="hint none">{selection.length ? 'Nothing here is animated yet. Press P, S, R or T, and add a keyframe with the ◇ next to a name.' : 'Select a layer to see its curves.'}</p>}
        {!scene && <p className="hint none">No scene yet</p>}
        {v && <Playhead v={v} box={box} />}
        {guide !== null && <i className="snapped" style={{ left: NAMES + PAD + guide * px }} />}
        {drop && !drop.into && <i className="land" style={{ top: HEAD + drop.row * ROW - 1, left: 8 + drop.depth * 18 }} />}
      </div>
      {caught && <i className="caught" style={{ left: caught.x, top: caught.y, width: caught.width, height: caught.height }} />}
    </div>
  )
}

function Ruler({ v, left, width, onZoomOut }: { v: Lanes; left: number; width: number; onZoomOut(): void }) {
  const { small, big } = ruler(v.px, project()!.fps), from = Math.max(0, Math.floor(left / v.px / small)), to = Math.min(v.scene.duration / small, from + (width + 200) / v.px / small)
  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const x0 = e.currentTarget.getBoundingClientRect().x + PAD, go = (x: number) => goInto(v.scene, (x - x0) / v.px)
    go(e.clientX)
    drag(e, { move: (_dx, _dy, m) => go(m.clientX), end() {} })
  }
  return (
    <div className="ruler" title="Drag to move through time. Pinch to zoom, double-click to see all of it" onPointerDown={scrub} onDoubleClick={onZoomOut}>
      {Array.from({ length: Math.max(0, Math.floor(to - from + 1e-6) + 1) }, (_, i) => {
        const t = (from + i) * small, named = Math.abs(t / big - Math.round(t / big)) < 1e-4
        return <i key={from + i} className={named ? 'big' : ''} style={{ left: PAD + t * v.px }}>{named && <span>{t.toFixed(big < 1 ? 1 : 0)}</span>}</i>
      })}
      <Flags v={v} pad={PAD} />
      <PlayheadCap v={v} />
    </div>
  )
}
function PlayheadCap({ v }: { v: Lanes }) {
  const t = useApp((s) => s.t)
  return <b className="cap" style={{ left: PAD + (t - v.start) * v.px }} />
}
function Playhead({ v, box }: { v: Lanes; box: React.RefObject<HTMLDivElement | null> }) {
  const x = useApp((s) => s.t - v.start) * v.px, playing = useApp((s) => s.playing)
  useEffect(() => {
    const el = box.current!, room = el.clientWidth - NAMES
    if (playing && (x > el.scrollLeft + room || x < el.scrollLeft)) el.scrollLeft = x
  }, [x, playing, box])
  return <i className="ph" style={{ left: NAMES + PAD + x }} />
}

type NameProps = { row: Row; l: Layer; /** Rows stand by themselves, not under what they belong to. */ only: boolean; renaming: boolean; onRename(on: boolean): void; onToggle(): void; onPress(e: React.PointerEvent): void }
function Name({ row, l, only, renaming, onRename, onToggle, onPress }: NameProps) {
  const all = useApp((s) => s.broken), effects = useApp((s) => s.effects), problems = row.kind === 'layer' ? all.filter((b) => b.layer === l.id).map((b) => b.problem) : [], called = l.name || l.id
  const full = row.kind === 'layer' ? called : row.kind === 'move' ? moveName(l, row.id) : describePath(project()!, l.id, row.id, effects), letter = row.kind === 'letter' && l.type === 'text' ? characters(l.text)[l.letters.findIndex((x) => `letters.${x.id}` === row.id)] : undefined
  // Under its letter a setting does not need to say again whose it is.
  const name = row.kind === 'property' && row.id.startsWith('letters.') && !only ? full.replace(/^.*, (.)/, (_, c: string) => c.toUpperCase()) : full
  const flip = (key: 'hidden' | 'locked', words: [string, string]) => void change([{ op: 'setLayer', layer: l.id, set: { [key]: !l[key] } }], `${words[l[key] ? 1 : 0]} “${called}”`)
  return (
    <div
      className="tag" style={{ paddingLeft: 8 + row.depth * 18 }} onPointerDown={onPress} onDoubleClick={(e) => row.kind === 'layer' && !(e.target as Element).closest('button') && onRename(true)}
      onContextMenu={(e) => (e.preventDefault(), get().selection.includes(l.id) || select([l.id]), set({ menu: { x: e.clientX, y: e.clientY } }))}
    >
      <span className="tw">{row.open !== null && <button type="button" aria-label={row.open ? 'Close' : 'Open'} aria-expanded={row.open} onPointerDown={(e) => e.stopPropagation()} onClick={onToggle}><Icon name={row.open ? 'open' : 'shut'} /></button>}</span>
      {row.kind === 'letter' && <b className="letterchip">{letter}</b>}
      {(row.kind === 'layer' || row.kind === 'move') && <Icon name={row.kind === 'move' ? 'move' : iconOf(l)} />}
      {renaming ? <Rename value={called} label="Name of the layer" onDone={(to) => (onRename(false), to !== null && void change([{ op: 'setLayer', layer: l.id, set: { name: to } }], `Name of “${called}”`))} /> : <span className="nm">{name}</span>}
      {row.kind === 'property' && <Now l={l} path={row.id} />}
      {row.kind === 'layer' && l.yours.length > 0 && <span className="you" title="You changed this by hand" />}
      {problems.length > 0 && <span role="img" className="bad" aria-label={problems.join('. ')} title={problems.join('\n')}><Icon name="warn" /></span>}
      {row.kind === 'layer' && (
        <span className={`acts ${l.hidden || l.locked ? 'stay' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
          <IconButton icon="eye" tip={l.hidden ? 'Show' : 'Hide'} className={l.hidden ? 'off' : ''} onClick={() => flip('hidden', ['Hide', 'Show'])} />
          <IconButton icon="lock" tip={l.locked ? 'Unlock' : 'Lock'} on={l.locked} onClick={() => flip('locked', ['Lock', 'Unlock'])} />
        </span>
      )}
    </div>
  )
}
/** The value of a setting at the playhead, and its keyframe button. */
function Now({ l, path }: { l: Layer; path: string }) {
  const t = useStill()
  return <TargetContext value={{ kind: 'layer', items: [l], p: project()!, t }}><Value path={path} /></TargetContext>
}
function Value({ path }: { path: string }) {
  const s = useSetting(path)
  return <span className="pv" onPointerDown={(e) => (e.target as Element).closest('button') && e.stopPropagation()}><span>{describeValue(path, s.value)}</span><Key s={s} /></span>
}
const moveName = (l: Layer, id: string) => {
  const use = l.moves.find((m) => m.id === id)?.move
  return (use && findMove(use)?.name) ?? use ?? id
}

function Lane({ row, l, v }: { row: Row; l: Layer; v: Lanes }) {
  const picked = useApp((s) => s.picked), names = useMemo(() => new Set(picked.map(keyName)), [picked]), at = (t: number) => PAD + t * v.px
  const keys = (paths: string[]) => keyTimes(l, paths).map((t) => {
    const refs = paths.flatMap((path) => ((valueOf(l, path) as { keys?: { t: number }[] } | undefined)?.keys ?? []).filter((k) => Math.abs(k.t + l.start - t) <= 1e-4).map((k) => ({ layer: l.id, path, t: k.t })))
    return <i key={t} className={`key ${refs.some((r) => names.has(keyName(r))) ? 'on' : ''}`} data-keys={JSON.stringify(refs)} title="Drag to another time. Click to go there" style={{ left: at(t) }} onPointerDown={(e) => pressKeys(e, v, refs, t, undefined, () => goInto(v.scene, t))} />
  })
  if (row.kind === 'property') return keys([row.id])
  if (row.kind === 'letter') return keys(animated(l).filter((path) => path.startsWith(`${row.id}.`)))
  if (row.kind === 'move') {
    const use = l.moves.find((m) => m.id === row.id)!, aim = v.scene.layers.find((x) => x.id === (use.params.to ?? use.params.layer)), to = aim && (aim.name || aim.id), name = moveName(l, use.id), press = (part: 'all' | 'start' | 'end') => (e: React.PointerEvent) => pressMove(e, v, l, use, name, part)
    return (
      <div className="mv" style={{ left: at(l.start + use.at), width: Math.max(4, use.duration * v.px) }} onPointerDown={press('all')}>
        {to ? <b>to {to}</b> : <Letters id={`${l.id}/${use.id}`} width={use.duration * v.px} />}
        <i className="side" onPointerDown={press('start')} /><i className="side end" onPointerDown={press('end')} />
      </div>
    )
  }
  const end = Math.min(l.end, v.scene.duration), first = row.open ? undefined : l.moves[0]
  return (
    <>
      <div className={`bar ${l.type} ${l.locked ? 'locked' : ''}`} style={{ left: at(l.start), width: Math.max(3, (end - l.start) * v.px) }} onPointerDown={(e) => pressBar(e, v, l)}>
        {first && <div className="mini" style={{ left: first.at * v.px, width: first.duration * v.px }}><Letters id={`${l.id}/${first.id}`} width={first.duration * v.px} /></div>}
        <i className="side l" onPointerDown={(e) => pressSide(e, v, l, 'start')} /><i className="side r end" onPointerDown={(e) => pressSide(e, v, l, 'end')} />
      </div>
      {row.open ? null : keys(animated(l))}
    </>
  )
}
/** The letters of a move, each where it starts to come in. Letters that would stand on top of each other are left out. */
function Letters({ id, width }: { id: string; width: number }) {
  const found = useApp((s) => s.units[id])
  if (!found) return null
  let last = -Infinity
  const shown = found.units.toSorted((a, b) => a.from - b.from).flatMap((u) => {
    const x = (u.from / found.duration) * width
    if (x < last) return []
    last = x + 4 + u.text.length * 6
    return [{ ...u, x, w: ((u.to - u.from) / found.duration) * width }]
  })
  return shown.map((u) => <span key={`${u.text} ${u.from}`}><i className="ln" style={{ left: u.x, width: u.w }} /><b style={{ left: u.x }}>{u.text}</b></span>)
}
