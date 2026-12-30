import { useContext, useMemo, useState } from 'react'
import type { Param } from '../../../catalog/types.ts'
import { allScenes, type Project } from '../../../document/schema.ts'
import { AddMenu, NumAt, ParamField } from '../fields.tsx'
import { Icon, IconButton } from '../icons.tsx'
import { TargetContext } from '../setting.ts'

/** Colours worth offering: the brand's, then the ones that are already used. */
export function useSwatches(p: Project) {
  return useMemo(() => {
    const found = new Set<string>(), look = (v: unknown): void => {
      if (typeof v === 'string') /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) && found.add(v.toLowerCase())
      else if (Array.isArray(v)) v.forEach(look)
      else if (v && typeof v === 'object') Object.values(v).forEach(look)
    }
    look(allScenes(p))
    const brand = [...new Set(p.brand.colors.map((c) => c.toLowerCase()))]
    return { brand, used: [...found].filter((c) => !brand.includes(c)).slice(0, 24) }
  }, [p.scenes, p.overlay, p.brand.colors])
}
export const useOwnSwatches = () => useSwatches(useContext(TargetContext).p)
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

type Props = {
  /** Where its settings are, such as "moves.wave". */
  base: string
  title: string
  params: Param[] | null
  mine: boolean
  /** A move has a start and a length, an effect has none. */
  time?: { at: number; duration: number }
  onUp?(): void
  onRemove(): void
  more?: Record<string, () => void>
}
/** One move or effect: its name, its settings, and buttons to reorder and remove it. */
export function Use({ base, title, params, mine, time, onUp, onRemove, more }: Props) {
  const [open, setOpen] = useState(true), swatches = useOwnSwatches()
  return (
    <div className="use">
      <div className="uh">
        <button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={open ? 'open' : 'shut'} /><strong>{title}</strong></button>
        {mine && <i className="you" title="You added this. Claude has to ask before changing it" />}
        {time && !open && <span className="tm">{time.at.toFixed(2)} for {time.duration.toFixed(2)} s</span>}
        <span className="acts">
          {onUp && <IconButton icon="up" tip="Put it before the one above" onClick={onUp} />}
          {more && <AddMenu icon="more" tip={`More for ${title}`} options={Object.keys(more).map((x) => [x, x])} onPick={(x) => more[x]!()} />}
          <IconButton icon="minus" tip={`Remove ${title}`} onClick={onRemove} />
        </span>
      </div>
      {open && (
        <div className="params">
          {time && <NumAt path={`${base}.at`} name={`${title} start`} label="Start" step={0.01} keys={false} />}
          {time && <NumAt path={`${base}.duration`} name={`${title} length`} label="Length" step={0.01} min={0.01} keys={false} />}
          {params?.map((param) => <ParamField key={param.name} base={base} param={param} keys={!time && (param.type === 'number' || param.type === 'color')} swatches={swatches} />)}
        </div>
      )}
    </div>
  )
}
