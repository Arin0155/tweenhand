import type { ParticleLayer } from '../../../document/schema.ts'
import { spell } from '../../../document/labels.ts'
import { Choice, Colour, NumAt, Section, Switch } from '../fields.tsx'
import { IconButton } from '../icons.tsx'
import { usePictures } from '../library/Library.tsx'
import { part, useSetting } from '../setting.ts'
import { useOwnSwatches } from './Use.tsx'

type Shape = ParticleLayer['shape']
const SHAPES: Shape[] = ['dot', 'ring', 'square', 'streak', 'confetti', 'image'], MOST = 8
export function Particles() {
  const mode = useSetting('mode'), warm = useSetting('warm'), stream = mode.value === 'stream'
  return (
    <>
      <Section title="Particles">
        <Choice s={mode} options={[['stream', 'Stream'], ['burst', 'Burst']]} />
        <div className="pair"><NumAt path="amount" tip={stream ? 'So many a second' : 'So many in all'} min={0} max={5000} keys={false} /><NumAt path="life" min={0.05} max={60} step={0.1} keys={false} /></div>
        <NumAt path="lifeSpread" min={0} max={1} keys={false} />
        {stream && <Switch s={warm} tip="As if the stream had always run" />}
        <div className="pair"><NumAt path="width" min={0} max={20000} /><NumAt path="height" min={0} max={20000} /></div>
        <p className="hint">They start anywhere in this area.</p>
      </Section>
      <Look />
      <Section title="Movement">
        <div className="pair"><NumAt path="speed" keys={false} /><NumAt path="speedSpread" label="Varies" min={0} max={1} keys={false} /></div>
        <div className="pair"><NumAt path="angle" keys={false} /><NumAt path="spread" min={0} max={360} keys={false} /></div>
        <div className="pair"><NumAt path="gravity" keys={false} /><NumAt path="drag" tip="Slows them down, like air" min={0} max={100} step={0.1} keys={false} /></div>
        <div className="pair"><NumAt path="drift" tip="How far they sway" min={0} keys={false} /><NumAt path="driftTime" tip="How long one sway takes" min={0.1} max={60} step={0.1} keys={false} /></div>
      </Section>
    </>
  )
}
function Look() {
  const shape = useSetting('shape'), asset = useSetting('asset'), colors = useSetting('colors'), swatches = useOwnSwatches(), files = usePictures().map((f) => `assets/${f}`), list = colors.value as string[], own = shape.value === 'image'
  return (
    <Section title="Look">
      <Choice s={shape} options={SHAPES.map((x) => [x, x === 'image' ? 'Picture' : spell(x)])} />
      {own && <Choice s={asset} options={[...(asset.value ? [] : [['', 'Choose a picture'] as [string, string]]), ...[...new Set([...(asset.value ? [asset.value as string] : []), ...files])].map((f): [string, string] => [f, f.split('/').at(-1)!])]} />}
      {own && !files.length && <p className="hint">There are no pictures yet. Add one under Files.</p>}
      {!own && !colors.mixed && list.map((c, i) => (
        // The order of the colours is all that tells them apart.
        // biome-ignore lint: see above
        <Colour key={i} s={part(colors, `Colour ${i + 1}`, '', c, (raw, v) => (raw as string[]).map((x, n) => (n === i ? v : x)))} swatches={swatches} keys={false}
          after={<IconButton icon="minus" tip={`Remove colour ${i + 1}`} disabled={list.length < 2} onClick={() => colors.put((raw: string[]) => raw.filter((_, n) => n !== i), true)} />} />
      ))}
      {!own && !colors.mixed && list.length < MOST && <button type="button" className="link" onClick={() => colors.put((raw: string[]) => [...raw, raw.at(-1)!], true)}>Add a colour</button>}
      <div className="pair"><NumAt path="size" min={0} max={4096} keys={false} /><NumAt path="sizeEnd" label="At the end" min={0} max={4096} keys={false} /></div>
      <div className="pair"><NumAt path="sizeSpread" label="Varies" min={0} max={1} keys={false} /><NumAt path="spin" tip="Degrees a second" keys={false} /></div>
      <div className="pair"><NumAt path="opacityIn" min={0} max={1} keys={false} /><NumAt path="opacityOut" min={0} max={1} keys={false} /></div>
    </Section>
  )
}
