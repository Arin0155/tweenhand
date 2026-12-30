import { type ReactNode, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { EASES } from '../../catalog/params.ts'
import type { Param } from '../../catalog/types.ts'
import { describeNumber, shortLabel, spell, type Unit } from '../../document/labels.ts'
import { drag } from './drag.ts'
import { allScenes, type Layer, type Scene } from '../../document/schema.ts'
import { in3D } from '../../engine/camera.ts'
import { chain } from '../../engine/motion.ts'
import { Icon, IconButton, type IconName } from './icons.tsx'
import { idOf, type Setting, TargetContext, useSetting } from './setting.ts'
import { commit, dropDraft, set, useApp } from './state.ts'
import { sum } from './sum.ts'

type Common = { s: Setting; label?: string; tip?: string }

/** A box with a name on the left, the value on the right, and the mark for what is yours. */
function Box({ s, label = s.name, tip, id, wrong, wide, onGrab, children }: Common & { id?: string; wrong?: string | null; wide?: boolean; onGrab?(e: React.PointerEvent): void; children: ReactNode }) {
  return (
    <div className={`f ${s.mine ? 'mine' : ''} ${wrong ? 'bad' : ''} ${wide ? 'wide' : ''}`}>
      {s.mine && <button type="button" className="you" title="Changed by you. Click to let Claude change it again" aria-label={`Let Claude change ${s.name} again`} onClick={s.giveBack} />}
      <label htmlFor={id} title={tip ?? s.name} className={onGrab ? 'grab' : ''} onPointerDown={onGrab}>{label}</label>
      {children}
      {wrong && <p className="why" role="alert">{wrong}</p>}
    </div>
  )
}
export const Key = ({ s }: { s: Setting }) => (
  <button type="button" className={`kf ${s.keyed ? 'on' : s.animated ? 'some' : ''}`} aria-pressed={s.keyed} title={s.keyed ? 'Remove this keyframe' : 'Add a keyframe here'} aria-label={`Keyframe for ${s.name}`} onClick={s.toggleKey} />
)

/** What every field that you type into has in common: Return and leaving it save, Escape takes it back. `write` gives the reason when a text is refused. */
function useTyping(shown: string, raw: string, write: (text: string) => string | null) {
  const [text, setText] = useState<string | null>(null), [wrong, setWrong] = useState<string | null>(null), now = useRef<string | null>(null), first = useRef(''), field = useRef<HTMLInputElement>(null)
  const edit = (t: string | null) => ((now.current = t), setText(t), setWrong(null))
  const finish = () => {
    if (now.current === null) return true
    // Compared with what stood there at first: Claude may have changed the setting meanwhile.
    const why = now.current === first.current ? (dropDraft(), null) : write(now.current)
    if (why) setWrong(why)
    else edit(null)
    return !why
  }
  useLayoutEffect(() => {
    if (text !== null) field.current?.select()
  }, [text === null])
  return {
    wrong, edit, raw,
    props: {
      ref: field, value: text ?? shown, spellCheck: false, autoComplete: 'off',
      onFocus: () => now.current === null && ((first.current = raw), edit(raw)),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => edit(e.target.value),
      onBlur: () => !finish() && (dropDraft(), edit(null)),
      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') finish() && e.currentTarget.blur()
        else if (e.key === 'Escape') dropDraft(), edit(null), e.currentTarget.blur()
        else return
        e.preventDefault()
        e.stopPropagation()
      },
    },
  }
}

type Range = { min?: number; max?: number; step?: number }
const factor = (e: { shiftKey: boolean; altKey: boolean }) => (e.shiftKey ? 10 : e.altKey ? 0.1 : 1)
const plain = (n: number) => String(Math.round(n * 1000) / 1000)
/** A number: type it, use the arrow keys, or drag its name sideways. ⇧ goes ten times as far, ⌥ a tenth. */
export function Num({ s, label, tip, min = -Infinity, max = Infinity, step = 1, slider, keys = true }: Common & Range & { /** The default value, which decides how fine the slider is. */ slider?: number; keys?: boolean }) {
  const id = useId(), by = s.unit === '%' ? 100 : 1
  /** Whole steps, or tenths of them, without the noise of floating point. */
  const tidy = (v: number, unit = step) => Math.min(max, Math.max(min, Math.round(v * by * (10 / unit)) / (10 / unit) / by))
  const typing = useTyping(s.mixed ? 'Mixed' : describeNumber(s.value, s.unit), s.mixed ? '' : plain(s.value * by), (text) => {
    const v = sum(text)
    return v === null ? 'This is not a number' : s.write(v / by)
  })
  const grab = (e: React.PointerEvent) => {
    let moved = 0, last = 0
    const start = s.values as number[], field = typing.props.ref
    drag(e, {
      cursor: 'ew-resize', endless: true, click: () => field.current?.focus(),
      move(dx, _dy, m) {
        moved += (dx - last) * factor(m)
        last = dx
        s.writeEach((i) => tidy(start[i]! + (Math.round(moved * 10) / 10) * (step / by), step), false)
      },
    })
  }
  // The slider is finer at the low end when the usual value is small next to the limit.
  const share = slider === undefined ? 1 : (slider - min) / (max - min), bend = share > 0 && share < 0.3 ? Math.min(4, Math.log(share) / Math.log(0.35)) : share === 0 && max - min > 200 ? 3 : 1
  const place = Math.max(0, Math.min(1, (s.value - min) / (max - min))) ** (1 / bend)
  return (
    <Box s={s} label={label} tip={tip} id={id} wrong={typing.wrong} wide={slider !== undefined} onGrab={grab}>
      {slider !== undefined && (
        <input
          type="range" className="sl" min={0} max={1} step={0.001} value={s.mixed ? 0 : place} style={{ '--at': `${(s.mixed ? 0 : place) * 100}%` } as React.CSSProperties} aria-label={`${s.name}, slider`} aria-valuetext={describeNumber(s.value, s.unit)}
          onChange={(e) => s.write(tidy(min + (max - min) * Number(e.target.value) ** bend, step * 10), false)} onPointerUp={() => void commit()} onKeyUp={() => void commit()} onBlur={() => void commit()}
        />
      )}
      <span className="v">
        <input
          id={id} aria-label={s.name} aria-invalid={typing.wrong !== null} {...typing.props}
          onKeyDown={(e) => {
            const way = { ArrowUp: 1, ArrowDown: -1 }[e.key]
            if (!way) return typing.props.onKeyDown(e)
            e.preventDefault()
            const from = sum(e.currentTarget.value)
            if (from === null) return
            const to = tidy(from / by + way * step * factor(e) / by)
            if (s.write(to, false) === null) typing.edit(plain(to * by))
          }}
        />
        {keys && <Key s={s} />}
      </span>
    </Box>
  )
}
/** A number by its path. */
export const NumAt = ({ path, name, unit, fallback, ...rest }: { path: string | string[]; name?: string; unit?: Unit; fallback?: number } & Omit<Parameters<typeof Num>[0], 's'>) => <Num s={useSetting(path, { name, unit, fallback })} {...rest} />

export function TextField({ s, label, tip, hint }: Common & { hint?: string }) {
  const id = useId(), typing = useTyping(s.mixed ? 'Mixed' : s.value, s.mixed ? '' : s.value, (text) => s.write(text))
  return (
    <Box s={s} label={label} tip={tip} id={id} wrong={typing.wrong} wide>
      <span className="v"><input id={id} aria-label={s.name} placeholder={hint} {...typing.props} /></span>
    </Box>
  )
}

const CHOICES: Record<string, string> = { char: 'Letter', in: 'Come in', out: 'Go out', center: 'From the middle', edges: 'From the edges' }
export const choiceName = (c: string) => CHOICES[c] ?? spell(c)
/** Half the width is not enough for this name and its longest answer. */
const isLong = (label: string, options: [string, string][]) => label.length + Math.max(0, ...options.map(([, name]) => name.length)) > 13
export function Choice({ s, label, tip, options, wide, after }: Common & { options: [value: string, name: string][]; wide?: boolean; after?: ReactNode }) {
  const id = useId()
  return (
    <Box s={s} label={label} tip={tip} id={id} wide={wide ?? isLong(label ?? s.name, options)}>
      <span className="v">
        <select id={id} aria-label={s.name} value={s.mixed ? '' : String(s.value ?? '')} onChange={(e) => s.write(e.target.value === '' ? null : e.target.value)}>
          {s.mixed && <option value="">Mixed</option>}
          {options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>
        {after}
      </span>
    </Box>
  )
}
/** A layer: by its name, or by clicking it on the preview. `before` brings the preview to where it can be seen. */
export function LayerChoice({ s, label, tip, layers, before }: Common & { layers: Layer[]; before?(): void }) {
  const by = useId(), on = useApp((x) => x.aim?.by === by), there = layers.some((l) => l.id === s.value)
  const aim = () => {
    if (on) return set({ aim: null })
    before?.()
    set({ aim: { by, ids: new Set(layers.map((l) => l.id)), take: (id) => void s.write(id) }, tool: 'select', shaping: null, editing: null })
  }
  return (
    <Choice
      s={{ ...s, value: there ? s.value : '', write: (v) => (v === null ? null : s.write(v)) }} label={label} tip={tip} wide options={[...(there ? [] : [['', 'Choose a layer'] as [string, string]]), ...layers.toReversed().map((l): [string, string] => [l.id, l.name || l.id])]}
      after={<IconButton icon="aim" className="aim" tip={on ? 'Click a layer in the preview, or press Escape' : `Pick ${(label ?? s.name).toLowerCase()} by clicking in the preview`} on={on} onClick={aim} />}
    />
  )
}
export function Switch({ s, label, tip, on = s.value === true, set = (v: boolean) => void s.write(v) }: Common & { on?: boolean; set?(on: boolean): void }) {
  const id = useId()
  return (
    <Box s={s} label={label} tip={tip} id={id}>
      <button type="button" id={id} role="switch" className="switch" aria-label={s.name} aria-checked={on} onClick={() => set(!on)} />
    </Box>
  )
}
/** Easing by name. The curve itself is changed in the curve editor. */
export function EaseChoice({ s, label, tip, auto }: Common & { auto?: boolean }) {
  const named = typeof s.value === 'string' ? s.value : Object.keys(EASES).find((k) => JSON.stringify(EASES[k]) === JSON.stringify(s.value))
  return (
    <Choice
      s={{ ...s, value: named ?? 'custom', write: (v) => (v === 'custom' ? null : s.write(v)) }} label={label} tip={tip}
      options={[...(auto ? [['auto', 'Automatic'] as [string, string]] : []), ...Object.keys(EASES).map((k): [string, string] => [k, spell(k)]), ...(named ? [] : [['custom', 'Custom'] as [string, string]])]}
    />
  )
}

/** An `optional` colour can also be none. */
export function Colour({ s, label, tip, swatches, keys = true, after, optional }: Common & { optional?: boolean; swatches: { brand: string[]; used: string[] }; keys?: boolean; after?: ReactNode }) {
  const id = useId(), pick = `pick${id.replaceAll(/\W/g, '')}`, value: string = s.value ?? '#000000', solid = value.slice(0, 7), clear = value.length > 7 ? value.slice(7) : ''
  const none = optional && !s.value && !s.mixed, typing = useTyping(none ? '' : s.mixed ? 'Mixed' : value.toUpperCase(), none || s.mixed ? '' : value.toUpperCase(), (text) => {
    if (optional && !text.trim()) return s.write(null)
    const hex = text.trim().replace(/^#?/, '').toLowerCase(), full = /^[0-9a-f]{3}$/.test(hex) ? [...hex].map((x) => x + x).join('') : hex
    return /^([0-9a-f]{6}|[0-9a-f]{8})$/.test(full) ? s.write(`#${full}`) : 'Write a colour like #1F1A2E'
  })
  const row = (title: string, colours: string[]) => colours.length > 0 && (
    <>
      <p>{title}</p>
      <div className="sws">{colours.map((c) => <button type="button" key={c} className="sw" style={{ background: c }} title={c.toUpperCase()} aria-label={`${s.name} ${c}`} onClick={() => s.write(c)} />)}</div>
    </>
  )
  return (
    <Box s={s} label={label} tip={tip} id={id} wrong={typing.wrong}>
      <span className="v">
        <button type="button" className="sw" popoverTarget={pick} style={{ background: s.mixed || none ? 'none' : value, anchorName: `--${pick}` } as React.CSSProperties} aria-label={`Pick ${s.name}`} />
        <input id={id} className="hex" aria-label={s.name} placeholder={optional ? 'None' : undefined} {...typing.props} />
        {keys && <Key s={s} />}
        {after}
      </span>
      <div id={pick} popover="auto" className="pick" style={{ positionAnchor: `--${pick}` } as React.CSSProperties}>
        {row('Brand', swatches.brand)}
        {row('In this project', swatches.used)}
        <p>Mix</p>
        <input type="color" value={solid} aria-label={`Mix ${s.name}`} onChange={(e) => s.write(e.target.value + clear, false)} onBlur={() => void commit()} ref={(el) => {
          const save = () => void commit()
          el?.addEventListener('change', save)
          return () => el?.removeEventListener('change', save)
        }} />
        <label>
          Opacity
          <input
            type="range" className="sl" min={0} max={255} value={clear ? Number.parseInt(clear, 16) : 255} style={{ '--at': `${((clear ? Number.parseInt(clear, 16) : 255) / 255) * 100}%` } as React.CSSProperties}
            onChange={(e) => s.write(solid + (e.target.value === '255' ? '' : Number(e.target.value).toString(16).padStart(2, '0')), false)} onPointerUp={() => void commit()} onKeyUp={() => void commit()}
          />
        </label>
      </div>
    </Box>
  )
}

const unitIn = (label: string): Unit => (/\(px\)/.test(label) ? 'px' : /\(degrees\)/.test(label) ? '°' : /\(seconds\)/.test(label) ? 's' : '')
const stepFor = (range: number) => (range <= 2 ? 0.01 : range <= 20 ? 0.1 : 1)
/** The right field for a setting from the catalog. Only effects can animate their settings. */
export function ParamField({ base, param, keys, swatches }: { base: string; param: Param; keys: boolean; swatches: { brand: string[]; used: string[] } }) {
  const s = useSetting(`${base}.params.${param.name}`, { fallback: param.default, param, unit: unitIn(param.label) }), label = shortLabel(param.label)
  const { kind, items, p } = useContext(TargetContext), scene = kind === 'scene' ? (items[0] as Scene) : allScenes(p).find((x) => x.layers.some((l) => l.id === idOf(items[0]!)))
  // The camera can only go to what it sees.
  const layers = param.type !== 'layer' || !scene ? [] : scene.layers.filter((l) => (kind === 'scene' ? in3D(chain(scene, l)) : l !== items[0]))
  const named = { ...s, name: label }, common = { s: named, label, tip: param.label }
  switch (param.type) {
    case 'number': {
      const ranged = param.min !== undefined && param.max !== undefined
      return <Num {...common} min={param.min} max={param.max} step={stepFor((param.max ?? 100) - (param.min ?? 0))} slider={ranged ? (param.default as number) : undefined} keys={keys} />
    }
    case 'color': return <Colour {...common} swatches={swatches} keys={keys} optional={param.default === null} />
    case 'choice': return <Choice {...common} options={param.choices!.map((c) => [c, choiceName(c)])} />
    case 'boolean': return <Switch {...common} />
    case 'ease': return <EaseChoice {...common} auto />
    case 'text': return <TextField {...common} hint="All" />
    case 'string': return <TextField {...common} />
    case 'path': return <TextField {...common} hint="M0 0L100 0L50 80Z" />
    case 'layer': return <LayerChoice {...common} layers={layers} />
  }
}
/** A button that opens the system's own menu. */
export function AddMenu({ icon = 'plus', tip, options, onPick }: { icon?: IconName; tip: string; options: [value: string, name: string][]; onPick(v: string): void }) {
  return (
    <span className="ib add" title={tip}>
      <Icon name={icon} />
      <select aria-label={tip} value="" onChange={(e) => (onPick(e.target.value), e.target.blur())}>
        <option value="" disabled>{tip}</option>
        {options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
      </select>
    </span>
  )
}
export const Section = ({ title, add, children }: { title: string; add?: ReactNode; children?: ReactNode }) => (
  <section aria-label={title}>
    <h3>{title}{add}</h3>
    {children}
  </section>
)
