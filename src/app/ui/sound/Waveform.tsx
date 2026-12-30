import { useEffect, useMemo, useRef } from 'react'
import type { Project, Sound } from '../../../document/schema.ts'
import { heard, levelAt } from '../../../document/sound.ts'
import { Icon } from '../icons.tsx'
import { project, useApp } from '../state.ts'
import { type Lanes, pressSound } from '../timeline/drags.ts'
import { PEAKS } from './player.ts'
import { isMusic, selectSound, soundsOf } from './sounds.ts'

const PAD = 14, HALF = 8, MOST = 1200
/** The sounds that are heard while this scene shows, or whose files are missing. */
export function soundRows(p: Project, from: number, to: number, files: Record<string, unknown>): Sound[] {
  const all = heard(p, (a) => (files[a] as { seconds?: number } | undefined)?.seconds ?? null)
  return soundsOf(p).filter((s) => {
    const h = all.find((x) => x.id === s.id)
    return h ? h.at < to - 1e-6 && h.at + h.seconds > from + 1e-6 : s.at < to
  })
}
/** One sound under the layers, with its waveform as loud as it is played. */
export function SoundRow({ s, v, top }: { s: Sound; v: Lanes; top: number }) {
  const p = useApp(project)!, file = useApp((x) => x.sounds[s.asset]), chosen = useApp((x) => x.sound === s.id), error = file && 'error' in file ? file.error : null, name = s.name || s.id
  const h = useMemo(() => heard({ ...p, audio: { music: s, sounds: [] } }, () => (file && 'seconds' in file ? file.seconds : null))[0], [p, s, file])
  const a = h ? Math.max(0, h.at - v.start) : 0, b = h ? Math.min(v.scene.duration, h.at + h.seconds - v.start) : 0, width = Math.max(3, (b - a) * v.px)
  const path = useMemo(() => {
    if (!h || !file || !('peaks' in file)) return ''
    const step = Math.max(3, width / MOST), wide = step / v.px
    let d = ''
    for (let x = 1; x < width; x += step) {
      const t = a + v.start - h.at + x / v.px, first = Math.floor((h.from + t) * PEAKS), last = Math.max(first + 1, Math.ceil((h.from + t + wide) * PEAKS))
      const size = Math.max(0.5, Math.min(1, file.peaks.subarray(first, last).reduce((m, n) => Math.max(m, n), 0) * levelAt(h, t)) * HALF)
      d += `M${x.toFixed(1)} ${(HALF + 1 - size).toFixed(1)}v${(size * 2).toFixed(1)}`
    }
    return d
  }, [h, file, a, width, v.px, v.start])
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (chosen) row.current!.scrollIntoView({ block: 'nearest' })
  }, [chosen])
  return (
    <div ref={row} className={`line sound ${chosen ? 'sel' : ''}`} style={{ top }}>
      <div className="tag" style={{ paddingLeft: 8 }} onPointerDown={() => selectSound(s.id)}>
        <span className="tw" /><Icon name={isMusic(p, s) ? 'music' : 'sound'} />
        <button type="button" className="nm" title={isMusic(p, s) ? `${name}, the music` : name} onClick={() => selectSound(s.id)}>{name}</button>
        {error && <span role="img" className="bad" aria-label={error} title={error}><Icon name="warn" /></span>}
      </div>
      <div className="lane">
        {h && b > a && (
          <div className="wave" style={{ left: PAD + a * v.px, width }} title={`${name}. Drag to move it, or its ends to trim it`} onPointerDown={(e) => pressSound(e, v, s, 'all')}>
            <svg width={width} height={HALF * 2 + 2} aria-hidden="true"><path d={path} /></svg>
            {h.at >= v.start && <i className="side" onPointerDown={(e) => pressSound(e, v, s, 'start')} />}
            {h.at + h.seconds <= v.start + v.scene.duration + 1e-6 && <i className="side end" onPointerDown={(e) => pressSound(e, v, s, 'end')} />}
          </div>
        )}
      </div>
    </div>
  )
}
