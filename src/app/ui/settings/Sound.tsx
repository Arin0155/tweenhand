import type { Sound } from '../../../document/schema.ts'
import { Num, NumAt, Section } from '../fields.tsx'
import { Icon, IconButton } from '../icons.tsx'
import { useSetting } from '../setting.ts'
import { change, project, useApp } from '../state.ts'
import { isMusic, lengthsOf, removeSound, setSound, soundPath, swapMusic } from '../sound/sounds.ts'
import { MarkerList } from '../sound/Markers.tsx'

export function SoundSettings({ s }: { s: Sound }) {
  const p = useApp(project)!, file = useApp((x) => x.sounds[s.asset]), at = (key: string) => soundPath(p, s, key), own = useSetting(at('duration'), { name: 'Length', unit: 's' }), long = lengthsOf(s), music = isMusic(p, s), length = s.duration ?? long?.seconds
  return (
    <>
      <header className="ih"><Icon name={music ? 'music' : 'sound'} /><strong>{s.name || s.id}</strong><IconButton icon="minus" tip="Delete this sound" onClick={() => void removeSound(s.id)} /></header>
      {file && 'error' in file && <p className="warn" role="status"><Icon name="warn" />{file.error}</p>}
      {s.yours.includes('*') && (
        <p className="hint all">
          <i className="you" />You added this sound, so Claude asks before changing anything on it.
          <button type="button" className="link" onClick={() => void change([setSound(p, s, { yours: s.yours.filter((m) => m !== '*') })], `Let Claude change “${s.name || s.id}”`)}>Let Claude change it</button>
        </p>
      )}
      <Section title={music ? 'Music' : 'Sound effect'}>
        <p className="hint file" title={s.asset}>{s.asset.split('/').at(-1)}</p>
        <NumAt path={at('volume')} name="Volume" unit="%" min={0} max={2} slider={1} keys={false} />
        <div className="pair"><NumAt path={at('at')} name="Start" unit="s" min={0} step={0.1} keys={false} /><NumAt path={at('from')} name="Trim start" unit="s" min={0} step={0.1} keys={false} /></div>
        {length !== undefined && <Num s={{ ...own, value: length, values: [length] }} min={0.01} max={long ? long.file - s.from : undefined} step={0.1} keys={false} />}
        <div className="pair"><NumAt path={at('fadeIn')} name="Fade in" unit="s" min={0} step={0.1} keys={false} /><NumAt path={at('fadeOut')} name="Fade out" unit="s" min={0} step={0.1} keys={false} /></div>
        <p className="hint">Sound plays across all scenes and is cut to the length of the video.</p>
        <button type="button" className="link" onClick={() => void swapMusic(p, s)}>{music ? 'Use it as a sound effect' : 'Use it as the music'}</button>
      </Section>
      <MarkerList />
    </>
  )
}
