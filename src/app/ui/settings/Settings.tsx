import { useContext, useEffect, useRef, useState } from 'react'
import { newLayers } from '../../../catalog/particles.ts'
import { setAt } from '../../../document/keys.ts'
import { spell } from '../../../document/labels.ts'
import { characters } from '../../../document/letters.ts'
import { allLayers, allScenes, type Anim, BLENDS, type Fill, type Layer, type Project, type RecordingLayer, type Scene, type ShapeLayer, type TextLayer } from '../../../document/schema.ts'
import { isKeyed, valueAt } from '../../../engine/animate.ts'
import { sceneAt } from '../../../engine/render.ts'
import { AddMenu, Choice, Colour, Key, Num, NumAt, Section, Switch, TextField } from '../fields.tsx'
import { Icon, IconButton, type IconName } from '../icons.tsx'
import { command, idOf, list, ownTime, part, type Setting, TargetContext, useSetting, useStill } from '../setting.ts'
import { type ActionName, run } from '../actions.ts'
import { addTo, placeNew } from '../library/add.ts'
import { drawPath } from '../preview/draw.ts'
import { focusOn } from '../preview/Forces.tsx'
import { openPoints } from '../preview/points.ts'
import { change, commit, project, select, set, useApp } from '../state.ts'
import { filmEnd } from '../timeline/edit.ts'
import { PickedKeys } from './Keyframes.tsx'
import { CameraMoves, Moves } from './Moves.tsx'
import { Particles } from './Particles.tsx'
import { Body, ScenePhysics } from './Physics.tsx'
import { SoundSettings } from './Sound.tsx'
import { MarkerList } from '../sound/Markers.tsx'
import { soundsOf } from '../sound/sounds.ts'
import { Transition } from './Transition.tsx'
import { byName, Use, useOwnSwatches, useSwatches } from './Use.tsx'

const ICONS: Record<Layer['type'], IconName> = { text: 'text', shape: 'rect', image: 'image', recording: 'film', group: 'group', adjustment: 'fx', particles: 'particles' }
export const iconOf = (l: Layer): IconName => (l.type === 'shape' && l.shape !== 'rect' ? (l.shape === 'path' ? 'pen' : 'ellipse') : ICONS[l.type])
export function Settings() {
  const p = useApp(project)!, selection = useApp((s) => s.selection), across = useApp((s) => s.across), cut = useApp((s) => s.cut), sound = useApp((s) => s.sound), heard = soundsOf(p).find((s) => s.id === sound), t = useStill(), n = p.scenes.findIndex((s) => s.id === cut), next = p.scenes[n + 1]
  const items = allLayers(p).filter((l) => selection.includes(l.id)), scene = sceneAt(p, t)?.scene
  if (items.length) return <TargetContext value={{ kind: 'layer', items, p, t }}><Layers key={items.map((l) => l.id).join()} items={items} /></TargetContext>
  if (heard) return <TargetContext value={{ kind: 'project', items: [p], p, t }}><SoundSettings key={sound} s={heard} /></TargetContext>
  if (across) return <Across p={p} t={t} />
  if (n >= 0 && next) return <TargetContext value={{ kind: 'scene', items: [p.scenes[n]!], p, t }}><Transition key={cut} scene={p.scenes[n]!} next={next} /></TargetContext>
  return (
    <>
      {scene && <TargetContext value={{ kind: 'scene', items: [scene], p, t }}><SceneSettings key={scene.id} scene={scene} /></TargetContext>}
      <TargetContext value={{ kind: 'project', items: [p], p, t }}><ProjectSettings p={p} /><MarkerList /></TargetContext>
    </>
  )
}

/** What stays on screen while the scenes change. */
function Across({ p, t }: { p: Project; t: number }) {
  const tools: [string, string][] = [['text', 'Text'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['pen', 'Drawing'], ['picture', 'Picture'], ...newLayers.map((x): [string, string] => [x.id, x.name])]
  return (
    <>
      <header className="ih"><Icon name="layers" /><strong>Across all scenes</strong></header>
      <Section title="Layers" add={<AddMenu tip="Add a layer" options={tools} onPick={(name) => (newLayers.some((x) => x.id === name) ? placeNew(name) : void run(name as ActionName))} />}>
        <p className="hint">These layers stay on screen through every cut and transition. They last as long as the video.</p>
        {p.overlay.layers.toReversed().map((l) => (
          <TargetContext key={l.id} value={{ kind: 'layer', items: [l], p, t }}>
            <div className="use">
              <div className="uh"><Icon name={iconOf(l)} /><button type="button" className="link" onClick={() => select([l.id])}>{l.name || l.id}</button></div>
              <Behind />
            </div>
          </TargetContext>
        ))}
        {p.overlay.layers.length > 0 && <p className="hint">Behind shows only where a scene has no background.</p>}
      </Section>
      <TargetContext value={{ kind: 'scene', items: [p.overlay], p, t }}><ScenePhysics scene={p.overlay} /></TargetContext>
    </>
  )
}
const Behind = () => <Switch s={useSetting('behind')} tip="Shows only where a scene has no background" />

function Layers({ items }: { items: Layer[] }) {
  const target = useContext(TargetContext), all = useApp((s) => s.broken), broken = all.filter((b) => items.some((l) => l.id === b.layer)), one = items.length === 1 ? items[0]! : null
  const type = items.every((l) => l.type === items[0]!.type) ? items[0]!.type : null, name = useSetting('name', { name: 'Name' })
  const flip = (key: 'hidden' | 'locked', word: [string, string]) => {
    const on = !items.every((l) => l[key])
    void change(items.map((l) => command('layer', l, { [key]: on })), `${on ? word[0] : word[1]} ${list(items)}`)
  }
  const hidden = items.every((l) => l.hidden), locked = items.every((l) => l.locked), mine = items.some((l) => l.yours.includes('*'))
  return (
    <>
      <header className="ih">
        <Icon name={one ? iconOf(one) : type ? ICONS[type] : 'group'} />
        {one ? <NameField s={name} /> : <strong>{items.length} layers</strong>}
        <IconButton icon="eye" tip={hidden ? 'Show' : 'Hide'} className={hidden ? 'off' : ''} onClick={() => flip('hidden', ['Hide', 'Show'])} />
        <IconButton icon="lock" tip={locked ? 'Unlock' : 'Lock, so that Claude cannot change it'} on={locked} onClick={() => flip('locked', ['Lock', 'Unlock'])} />
      </header>
      {broken.map((b) => <p key={b.layer + b.problem} className="warn" role="status"><Icon name="warn" />{b.problem}</p>)}
      {mine && (
        <p className="hint all">
          <i className="you" />You made {one ? 'this layer' : 'some of these layers'}, so Claude asks before changing anything on it.
          <button type="button" className="link" onClick={() => void change(items.map((l) => command('layer', l, { yours: l.yours.filter((m) => m !== '*') })), `Let Claude change ${list(items)}`)}>Let Claude change it</button>
        </p>
      )}
      <PickedKeys />
      {type === 'text' && <TextSection />}
      {type === 'shape' && <ShapeSection items={items as ShapeLayer[]} />}
      {type === 'image' && <Section title="Picture">{one?.type === 'image' && <p className="hint file" title={one.asset}>{one.asset.split('/').at(-1)}</p>}<div className="pair"><NumAt path="width" min={0} /><NumAt path="height" min={0} /></div></Section>}
      {type === 'recording' && <Recording items={items as RecordingLayer[]} />}
      {type === 'particles' && <Particles />}
      {type === 'adjustment' && <p className="hint all">Its effects change everything that lies under it.</p>}
      <Position />
      {one?.type === 'text' && one.letters.length > 0 && <Letters l={one} />}
      {one?.type === 'group' && <Section title="Contents"><p className="hint">{contents(target.p, one)}</p></Section>}
      {one && one.type !== 'adjustment' && <Moves l={one} />}
      {one && <Effects l={one} />}
      {type !== 'adjustment' && <Body />}
      {one && <Masks l={one} />}
      {one && <Matte l={one} />}
    </>
  )
}
function Recording({ items }: { items: RecordingLayer[] }) {
  const { p } = useContext(TargetContext), one = items.length === 1 ? items[0]! : null, film = useApp((s) => (one ? s.recordings[`${s.shared!.dir}/${one.asset}`] : undefined))
  const scene = one && allScenes(p).find((s) => s.layers.includes(one)), end = scene && film?.seconds ? Math.min(scene.duration, Math.round(filmEnd(one) * p.fps) / p.fps) : null
  return (
    <Section title="Recording">
      {one && <p className="hint file" title={one.asset}>{one.asset.split('/').at(-1)}</p>}
      {film?.error && <p className="hint warned">{film.error}</p>}
      <div className="pair"><NumAt path="width" min={0} /><NumAt path="height" min={0} /></div>
      <div className="pair"><NumAt path="from" name="Trim start" label="Trim start" unit="s" min={-3600} max={3600} step={0.1} keys={false} /><NumAt path="speed" min={0.25} max={20} step={0.05} keys={false} /></div>
      <NumAt path="radius" min={0} max={20000} />
      {one && end !== null && end > one.start && <button type="button" className="link" disabled={Math.abs(end - one.end) < 1e-6} onClick={() => void change([command('layer', one, { end })], `Fit ${list([one])}`)}>Fit the layer to the recording's length</button>}
    </Section>
  )
}
function contents(p: Project, group: Layer): string {
  const inside = allLayers(p).filter((l) => l.parent === group.id).map((l) => l.name || l.id)
  return inside.length ? `${inside.length} ${inside.length === 1 ? 'layer moves' : 'layers move'} together: ${inside.slice(0, 8).join(', ')}${inside.length > 8 ? '…' : ''}.` : 'This group is empty.'
}
/** The name at the top of the panel; it looks like a title until you click it. */
function NameField({ s }: { s: Setting }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <input
      className="name" aria-label={s.name} value={text ?? s.value} spellCheck={false} onFocus={(e) => (setText(s.value), e.target.select())} onChange={(e) => setText(e.target.value)}
      onBlur={() => (text !== null && text !== s.value && s.write(text), setText(null))}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.value = s.value, setText(null), queueMicrotask(() => (document.activeElement as HTMLElement | null)?.blur())
        else if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}

function TextSection() {
  const { p, items } = useContext(TargetContext), font = useSetting('font'), align = useSetting('align'), wrap = useSetting('width')
  return (
    <Section title="Text">
      <Words />
      <div className="pair"><Choice s={font} options={[...new Set(['System', ...Object.keys(p.fonts), ...(typeof font.value === 'string' ? [font.value] : [])])].map((f) => [f, f])} /><NumAt path="weight" min={1} max={1000} /></div>
      <div className="pair"><NumAt path="size" min={0} max={20000} /><NumAt path="tracking" label="Tracking" /></div>
      <div className="pair">
        <NumAt path="leading" min={0.1} max={10} step={0.01} keys={false} />
        <div className="f">
          <span className="grow dim">Align</span>
          <span className="seg" role="group" aria-label={align.name}>
            {(['left', 'center', 'right'] as const).map((v, i) => <button type="button" key={v} aria-pressed={!align.mixed && align.value === v} aria-label={spell(v)} title={spell(v)} onClick={() => align.write(v)}><Icon name={(['al', 'ac', 'ar'] as const)[i]!} /></button>)}
          </span>
        </div>
      </div>
      <Switch s={{ ...wrap, name: 'Fixed width' }} on={wrap.value !== null} set={(on) => void wrap.write(on ? Math.round(p.width * 0.8) : null)} tip="Breaks lines at this width" />
      {wrap.value !== null && !wrap.mixed && <NumAt path="width" min={1} keys={false} />}
      {items.length === 1 && <OnPath l={items[0] as TextLayer} />}
      <Paint path="fill" />
      <StrokeFields />
    </Section>
  )
}
/** The words themselves. They show at once and are saved when you leave the field. */
function Words() {
  const s = useSetting('text'), [text, setText] = useState<string | null>(null), field = useRef<HTMLTextAreaElement>(null)
  if (s.mixed) return null
  return (
    <textarea
      ref={field} className="ta" aria-label="Text" rows={Math.min(6, (text ?? (s.value as string)).split('\n').length)} value={text ?? s.value} spellCheck={false} onFocus={() => setText(s.value)}
      onChange={(e) => (setText(e.target.value), s.write(e.target.value, false))} onBlur={() => (void commit(), setText(null))}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' && !(e.key === 'Enter' && e.metaKey)) return
        e.preventDefault()
        e.currentTarget.blur()
      }}
    />
  )
}
/** A line that the text stands on. */
function OnPath({ l }: { l: TextLayer }) {
  const s = useSetting('along', { name: 'Follow a path' }), drawing = useApp((x) => x.masking === 'path'), end = () => set({ masking: false, tool: 'select', pen: null })
  return (
    <>
      <Switch s={s} on={drawing || l.along !== null} set={(on) => (on ? drawPath() : drawing ? end() : void s.write(null))} tip="The letters stand on a line that you draw" />
      {drawing && <p className="hint">Draw the line on the preview: click for corners, drag for curves. Return ends it, Escape stops.</p>}
      {l.along && !drawing && <PointsButton layer={l.id} along />}
      {l.along && !drawing && <NumAt path="along.offset" />}
      {l.along && !drawing && <p className="hint">Letters that have no room on the line are not shown.</p>}
      {l.along && !drawing && <button type="button" className="link" onClick={drawPath}>Draw another line</button>}
    </>
  )
}
/** The settings of single letters, which come from a move that became keyframes. */
function Letters({ l }: { l: TextLayer }) {
  const chosen = useApp((s) => s.letter), found = l.letters.findIndex((x) => x.id === chosen), shown = characters(l.text), at = (name: string) => `letters.${chosen}.${name}`
  const which: Setting = { ...useSetting('letters', { name: 'Letter' }), value: found < 0 ? '' : chosen, mixed: false, mine: false, write: (v) => (set({ letter: v as string | null }), null) }
  // A letter that was chosen in the timeline has its settings further down.
  const place = useRef<HTMLDivElement>(null)
  useEffect(() => { if (chosen) place.current?.scrollIntoView({ block: 'nearest' }) }, [chosen])
  return (
    <div ref={place}><Section title="Letters">
      <p className="hint">{l.letters.length} letters have settings of their own. Choose one here or in the timeline to change it.</p>
      <Choice s={which} options={[['', 'None'], ...l.letters.map((x, i): [string, string] => [x.id, `${i + 1}: ${shown[i] ?? ''}`])]} />
      {found >= 0 && (
        <>
          <div className="pair"><NumAt path={at('x')} label="X" /><NumAt path={at('y')} label="Y" /></div>
          <div className="pair"><NumAt path={[at('scaleX'), at('scaleY')]} name={`Letter ${found + 1}, scale`} label="Scale" /><NumAt path={at('rotation')} label="Rotation" /></div>
          <div className="pair"><NumAt path={at('opacity')} label="Opacity" min={0} max={1} /><NumAt path={at('blur')} label="Blur" min={0} /></div>
        </>
      )}
    </Section></div>
  )
}
function ShapeSection({ items }: { items: ShapeLayer[] }) {
  const shape = useSetting('shape'), lines = items.some((l) => l.stroke)
  return (
    <Section title="Shape">
      <Choice s={shape} options={[['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ...(items.every((l) => l.path) ? [['path', 'Drawn'] as [string, string]] : [])]} />
      {items.length === 1 && items[0]!.shape === 'path' && <PointsButton layer={items[0]!.id} />}
      <div className="pair"><NumAt path="width" min={0} max={20000} /><NumAt path="height" min={0} max={20000} /></div>
      {items.some((l) => l.shape === 'rect') && <NumAt path="radius" min={0} max={20000} />}
      <Paint path="fill" none />
      <StrokeFields />
      {lines && <div className="pair"><NumAt path="trimStart" /><NumAt path="trimEnd" /></div>}
    </Section>
  )
}

type Stop = Gradient['stops'][number]
type Gradient = Extract<Fill, { stops: unknown }>
const WHITE = '#ffffff'
/** A plain colour or a gradient, for a fill or a background. */
function Paint({ path, none, label = 'Fill' }: { path: string; none?: boolean; label?: string }) {
  const s = useSetting(path, { name: label }), color = useSetting(`${path}.color`, { name: label === 'Fill' ? undefined : label }), stops = useSetting(`${path}.stops`), from = useSetting(`${path}.from`), to = useSetting(`${path}.to`), swatches = useOwnSwatches(), { p } = useContext(TargetContext)
  const fill = s.value as Fill | null, kind = s.mixed && s.values.some((v) => (v as Fill | null)?.kind !== fill?.kind) ? '' : (fill?.kind ?? 'none')
  const turnInto = (next: string) => s.put((raw: Fill | null) => {
    const first = raw && 'stops' in raw ? raw.stops[0]!.color : raw?.color ?? WHITE, plain = isKeyed(first) ? first.keys[0]!.v : first
    if (next === 'none') return null
    if (next === 'solid') return { kind: 'solid', color: first }
    const old = raw && 'stops' in raw ? raw : null, round = next === 'radial'
    return { kind: next, from: old && (old.kind === 'linear') === (next === 'linear') ? old.from : next === 'linear' ? [0, 0] : [0.5, 0.5], to: old && (old.kind === 'linear') === (next === 'linear') ? old.to : round || next === 'sweep' ? [1, 0.5] : [1, 1], stops: old?.stops ?? [{ at: 0, color: plain }, { at: 1, color: plain.toLowerCase() === WHITE ? '#8a8a8a' : WHITE }] }
  }, true)
  const gradient = fill && 'stops' in fill && kind ? (fill as Gradient) : null
  // Both numbers of a point share its keyframes.
  const point = (x: Setting, i: 0 | 1, name: string) => <Num s={{ ...part(x, name, '%', x.value[i], (raw, v, t) => {
    const at = raw as Anim<[number, number]>
    return setAt(at, t, [...valueAt(at, t)].with(i, v as number) as [number, number], p.fps)
  }), animated: x.animated, keyed: x.keyed }} />
  return (
    <>
      <Choice s={{ ...s, value: kind || null, mixed: kind === '', write: (v) => turnInto(String(v)) }} label={label} options={[...(none ? [['none', 'None'] as [string, string]] : []), ['solid', 'Colour'], ['linear', 'Gradient'], ['radial', 'Round gradient'], ['sweep', 'Sweep gradient']]} />
      {kind === 'solid' && <Colour s={color} label="Colour" swatches={swatches} />}
      {gradient && (
        <>
          <GradientStops stops={stops} fps={p.fps} swatches={swatches} />
          <div className="pair">{point(from, 0, 'From X')}{point(from, 1, 'From Y')}</div>
          <div className="pair">{point(to, 0, 'To X')}{point(to, 1, 'To Y')}</div>
        </>
      )}
    </>
  )
}
function GradientStops({ stops, fps, swatches }: { stops: Setting; fps: number; swatches: ReturnType<typeof useSwatches> }) {
  const target = useContext(TargetContext), list = stops.value as Stop[], time = ownTime(target, target.items[0]!), now = <T extends string | number>(a: Anim<T>) => valueAt(a, time)
  const change = (i: number, make: (x: Stop, v: unknown, t: number) => Stop) => (raw: unknown, v: unknown, t: number) => (raw as Stop[]).map((x, n) => (n === i ? make(x, v, t) : x))
  return (
    <>
      {list.map((x, i) => (
        // The order of the colours is all that tells them apart.
        // biome-ignore lint: see above
        <div className="stop" key={i}>
          <Colour s={part(stops, `Colour ${i + 1}`, '', now(x.color), change(i, (y, v, t) => ({ ...y, color: setAt(y.color, t, v as string, fps) })))} label={`${i + 1}`} swatches={swatches} keys={false} />
          <Num s={part(stops, `Place of colour ${i + 1}`, '%', now(x.at), change(i, (y, v, t) => ({ ...y, at: setAt(y.at, t, v as number, fps) })))} label="" min={0} max={1} keys={false} />
          <IconButton icon="minus" tip="Remove this colour" disabled={list.length < 3} onClick={() => stops.put((raw: Stop[]) => raw.filter((_, n) => n !== i), true)} />
        </div>
      ))}
      <button type="button" className="link" onClick={() => stops.put((raw: Stop[]) => {
        const last = raw.at(-1)!, before = raw.at(-2)!
        return [...raw.slice(0, -1), { at: (now(before.at) + now(last.at)) / 2, color: now(before.color) }, last]
      }, true)}>Add a colour</button>
    </>
  )
}
function StrokeFields() {
  const s = useSetting('stroke'), color = useSetting('stroke.color', { fallback: WHITE }), swatches = useOwnSwatches()
  return (
    <>
      <Switch s={s} on={!!s.value} set={(on) => void s.put((raw) => (on ? (raw ?? { width: 4, color: WHITE }) : null), true)} />
      {s.values.every(Boolean) && <div className="pair"><NumAt path="stroke.width" label="Width" min={0} max={20000} /><Colour s={color} label="" swatches={swatches} /></div>}
    </>
  )
}

function Position() {
  const x = useSetting('transform.scaleX'), y = useSetting('transform.scaleY'), three = useSetting('is3D'), blur = useSetting('motionBlur'), blend = useSetting('blend')
  const { items, p } = useContext(TargetContext), inFront = items.every((l) => p.overlay.layers.some((y) => y === l))
  const even = x.values.every((v, i) => v === y.values[i]), [apart, setApart] = useState(false), split = apart || !even
  return (
    <Section title="Position">
      <div className="pair"><NumAt path="transform.x" label="X" /><NumAt path="transform.y" label="Y" /></div>
      {three.value && <div className="pair"><NumAt path="transform.z" /><span /></div>}
      {split ? <div className="pair"><NumAt path="transform.scaleX" /><NumAt path="transform.scaleY" /></div> : (
        <div className="pair"><NumAt path={['transform.scaleX', 'transform.scaleY']} name="Scale" /><button type="button" className="link" onClick={() => setApart(true)}>Width and height apart</button></div>
      )}
      <div className="pair"><NumAt path="transform.rotation" /><NumAt path="transform.opacity" min={0} max={1} /></div>
      {three.value && <div className="pair"><NumAt path="transform.rotateX" /><NumAt path="transform.rotateY" /></div>}
      <div className="pair"><NumAt path="transform.anchorX" /><NumAt path="transform.anchorY" /></div>
      <Choice s={blend} options={BLENDS.map((b) => [b, spell(b)])} />
      {inFront && <Behind />}
      {three.value && items.length === 1 && !inFront && <button type="button" className="tb" title="What is nearer or farther gets soft" onClick={() => focusOn(items[0] as Layer)}>Focus the camera here</button>}
      <div className="pair"><Switch s={three} tip="Lets the layer tilt and move in depth, and answer to the camera" /><Switch s={blur} /></div>
    </Section>
  )
}

function Effects({ l }: { l: Layer }) {
  const effects = useApp((s) => s.effects)
  return (
    <Section title="Effects" add={<AddMenu tip="Add an effect" options={effects.toSorted(byName).map((x) => [x.id, x.name])} onPick={(id) => void addTo([l], { kind: 'effect', id, name: effects.find((x) => x.id === id)!.name })} />}>
      {l.effects.length === 0 && <p className="hint">No effects yet. Add one with the plus.</p>}
      {l.effects.map((x, i) => {
        const known = effects.find((y) => y.id === x.effect), title = known?.name ?? spell(x.effect), all = l.effects, put = (next: Layer['effects'], label: string) => void change([command('layer', l, { effects: next })], label)
        return (
          <Use
            key={x.id} base={`effects.${x.id}`} title={title} params={known?.params ?? null} mine={l.yours.includes(`effects.${x.id}`)} onRemove={() => put(all.filter((y) => y !== x), `Remove ${title} from ${list([l])}`)}
            onUp={i > 0 ? () => put([...all.slice(0, i - 1), x, all[i - 1]!, ...all.slice(i + 1)], `Reorder effects of ${list([l])}`) : undefined}
          />
        )
      })}
    </Section>
  )
}
/** Opens the points of a line on the preview. The line takes keyframes like every other setting. */
function PointsButton({ layer, mask = null, along = false }: { layer: string; mask?: string | null; along?: boolean }) {
  const on = useApp((s) => s.shaping?.layer === layer && s.shaping.mask === mask && !!s.shaping.along === along), s = useSetting(along ? 'along.path' : mask ? `masks.${mask}.path` : 'path')
  return <div className="points-row"><button type="button" className="tb" aria-pressed={on} onClick={() => (on ? set({ shaping: null }) : openPoints(layer, mask, along))}>{on ? 'Done with the points' : 'Change the points'}</button><Key s={s} /></div>
}
function Masks({ l }: { l: Layer }) {
  return (
    <Section title="Masks" add={<IconButton icon="plus" tip="Draw a mask" onClick={() => run('mask')} />}>
      {!l.masks.length && <p className="hint">A mask shows only a part of the layer.</p>}
      {l.masks.map((m, i) => (
        <div className="use" key={m.id}>
          <div className="uh"><strong>Mask {i + 1}</strong><span className="acts"><IconButton icon="minus" tip={`Remove mask ${i + 1}`} onClick={() => void change([command('layer', l, { masks: l.masks.filter((x) => x !== m) })], `Remove a mask from ${list([l])}`)} /></span></div>
          <MaskMode id={m.id} />
          <PointsButton layer={l.id} mask={m.id} />
          <div className="pair"><NumAt path={`masks.${m.id}.feather`} label="Feather" min={0} max={20000} /><NumAt path={`masks.${m.id}.scale`} label="Scale" /></div>
          <div className="pair"><NumAt path={`masks.${m.id}.x`} label="X" /><NumAt path={`masks.${m.id}.y`} label="Y" /></div>
        </div>
      ))}
    </Section>
  )
}
const MaskMode = ({ id }: { id: string }) => <Choice s={useSetting(`masks.${id}.mode`)} label="Mode" options={[['add', 'Show inside'], ['subtract', 'Cut out'], ['intersect', 'Only where both']]} />

/** Shows this layer only where another one is. */
function Matte({ l }: { l: Layer }) {
  const { p } = useContext(TargetContext), others = allScenes(p).find((s) => s.layers.includes(l))!.layers.filter((x) => x.id !== l.id), s = useSetting('matte', { name: 'Matte' }), mode = useSetting('matte.mode', { name: 'Matte uses' }), invert = useSetting('matte.invert', { name: 'Invert the matte' }), show = useSetting('matte.show', { name: 'Show the matte too' })
  const [wrong, setWrong] = useState<string | null>(null)
  useEffect(() => setWrong(null), [l.matte])
  return (
    <Section title="Matte">
      <Choice s={{ ...s, value: l.matte?.layer ?? '', write: (v) => (setWrong(s.write(v ? { mode: 'alpha', invert: false, show: false, ...l.matte, layer: v } : null)), null) }} label="Show only where" options={[['', 'Everywhere'], ...others.map((x): [string, string] => [x.id, x.name || idOf(x)])]} />
      {wrong && <p className="warn" role="alert"><Icon name="warn" />{wrong}</p>}
      {l.matte && <div className="pair"><Choice s={mode} label="Uses" options={[['alpha', 'Shape'], ['luma', 'Brightness']]} /><Switch s={invert} label="Invert" /></div>}
      {l.matte && <Switch s={show} label="Show that layer too" />}
    </Section>
  )
}

function SceneSettings({ scene }: { scene: Scene }) {
  const name = useSetting('name', { name: 'Scene name' }), locked = scene.locked, broken = useApp((s) => s.broken)
  return (
    <>
      <header className="ih">
        <Icon name="play" />
        <NameField s={name} />
        <IconButton icon="lock" tip={locked ? 'Unlock this scene' : 'Lock this scene, so that Claude cannot change it'} on={locked} onClick={() => void change([command('scene', scene, { locked: !locked })], `${locked ? 'Unlock' : 'Lock'} ${list([scene])}`)} />
      </header>
      {broken.filter((b) => b.scene === scene.id).map((b) => <p key={b.problem} className="warn" role="status"><Icon name="warn" />{b.problem}</p>)}
      <Section title="Scene">
        <NumAt path="duration" min={0.05} step={0.1} keys={false} />
        <Paint path="background" label="Background" />
      </Section>
      <Section title="Camera">
        <div className="pair"><NumAt path="camera.x" label="X" /><NumAt path="camera.y" label="Y" /></div>
        <div className="pair"><NumAt path="camera.zoom" label="Zoom" min={0.01} /><NumAt path="camera.rotation" label="Rotation" /></div>
        <div className="pair"><NumAt path="camera.tiltX" label="Tilt X" /><NumAt path="camera.tiltY" label="Tilt Y" /></div>
        <div className="pair"><NumAt path="camera.focus" label="Focus" tip="The depth that is sharp" step={10} /><NumAt path="camera.aperture" label="Blur" tip="How soft everything in front of the focus and behind it gets" min={0} /></div>
        <p className="hint">The camera moves 3D layers only. To focus on one, select it and press “Focus the camera here”.</p>
      </Section>
      <CameraMoves scene={scene} />
      <ScenePhysics scene={scene} />
    </>
  )
}
function ProjectSettings({ p }: { p: Project }) {
  const name = useSetting('name', { name: 'Project name' }), fps = useSetting('fps', { name: 'Frames a second' }), colours = useSetting('brand.colors', { name: 'Brand colours' }), swatches = useSwatches(p)
  return (
    <Section title="Project">
      <TextField s={name} label="Name" />
      <div className="pair"><NumAt path="width" min={16} max={4096} keys={false} /><NumAt path="height" min={16} max={4096} keys={false} /></div>
      <Choice s={{ ...fps, write: (v) => fps.write(Number(v)) }} options={[['24', '24'], ['30', '30'], ['60', '60']]} />
      {p.brand.colors.map((c, i) => (
        // The order of the colours is all that tells them apart.
        // biome-ignore lint: see above
        <Colour key={i} s={part(colours, `Brand colour ${i + 1}`, '', c, (raw, v) => (raw as string[]).map((x, n) => (n === i ? v : x)))} swatches={swatches} keys={false}
          after={<IconButton icon="minus" tip={`Remove brand colour ${i + 1}`} onClick={() => colours.put((raw: string[]) => raw.filter((_, n) => n !== i), true)} />} />
      ))}
      <button type="button" className="link" onClick={() => colours.put((raw: string[]) => [...raw, swatches.used[0] ?? WHITE], true)}>Add a brand colour</button>
      <p className="hint">Fonts: {['System', ...Object.keys(p.fonts)].join(', ')}</p>
    </Section>
  )
}
