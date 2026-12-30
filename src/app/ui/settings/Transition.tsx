import { useContext } from 'react'
import { EASES } from '../../../catalog/params.ts'
import { allTransitions } from '../../../catalog/transitions/index.ts'
import type { Layer, Project, Scene, TransitionUse } from '../../../document/schema.ts'
import { Choice, EaseChoice, LayerChoice, NumAt, ParamField, Section } from '../fields.tsx'
import { Icon, IconButton } from '../icons.tsx'
import { TargetContext, useSetting } from '../setting.ts'
import { useApp } from '../state.ts'
import { cutName, goInto, sceneName } from '../timeline/edit.ts'
import { byName, useOwnSwatches } from './Use.tsx'

/** How a scene leads to the next one. */
export function Transition({ scene, next }: { scene: Scene; next: Scene }) {
  const { p } = useContext(TargetContext), whole = useSetting('transition'), ease = useSetting('transition.ease'), swatches = useOwnSwatches(), broken = useApp((s) => s.broken)
  const use = scene.transition, known = allTransitions.find((x) => x.id === use?.type), half = use ? Math.min(use.duration, scene.duration, next.duration) / 2 : 0
  const own = known?.params.filter((x) => x.name !== 'path' || use!.params.shape === 'path')
  return (
    <>
      <header className="ih"><Icon name="through" /><strong>{cutName(p, scene.id)}</strong></header>
      {broken.filter((b) => b.scene === scene.id && b.rule === 'transition').map((b) => <p key={b.problem} className="warn" role="status"><Icon name="warn" />{b.problem}</p>)}
      <Section title="Transition">
        <Choice s={{ ...whole, name: 'Kind of transition', value: use?.type ?? '', write: (v) => whole.put(() => (v ? { type: v } : null), true) }} label="Kind" options={[['', 'No transition'], ...allTransitions.toSorted(byName).map((x): [string, string] => [x.id, x.name])]} />
        {use ? (
          <>
            <div className="pair"><NumAt path="transition.duration" label="Length" min={0.05} step={0.05} keys={false} /><EaseChoice s={{ ...ease, write: (v) => ease.write(EASES[v as string]) }} label="Ease" /></div>
            {own && own.length > 0 && <div className="params">{own.map((param) => <ParamField key={param.name} base="transition" param={param} keys={false} swatches={swatches} />)}</div>}
            <p className="hint">Covers the last {half.toFixed(2)} s of {sceneName(p, scene.id)} and the first {half.toFixed(2)} s of {sceneName(p, next.id)}. No scene moves.{half * 2 < use.duration - 1e-6 && ' It takes at most half of each scene.'}</p>
            <button type="button" className="link" onClick={() => whole.put(() => null, true)}>Remove the transition</button>
          </>
        ) : <p className="hint">The scenes are cut straight now. Choose a transition here, or drag one from the library.</p>}
      </Section>
      {use?.type === 'matchMove' && <Pairs p={p} scene={scene} next={next} pairs={use.pairs} half={half} />}
    </>
  )
}
type Pair = TransitionUse['pairs'][number]
/** Which layer of one scene becomes which one of the next. */
function Pairs({ p, scene, next, pairs, half }: { p: Project; scene: Scene; next: Scene; pairs: Pair[]; half: number }) {
  const s = useSetting('transition.pairs'), put = (made: Pair[]) => s.put(() => made, true)
  // A picked layer has to be seen, so the preview goes to where only its own scene is on screen.
  const side = (key: 'from' | 'to', of: Scene, i: number, label: string) => (
    <LayerChoice
      s={{ ...s, name: `${label}, pair ${i + 1}`, value: pairs[i]![key], mixed: false, write: (v) => put(pairs.map((x, n) => (n === i ? { ...x, [key]: String(v) } : x))) }} label={label} layers={able(of)}
      tip={`A layer of ${sceneName(p, of.id)}`} before={() => goInto(of, key === 'from' ? of.duration - half - 1 / p.fps : half + 1 / p.fps)}
    />
  )
  const add = () => {
    const free = (of: Scene, key: 'from' | 'to') => able(of).filter((l) => !pairs.some((x) => x[key] === l.id)).toReversed(), here = free(scene, 'from'), there = free(next, 'to')
    // Layers with the same name belong together, or else the front ones.
    const same = here.find((l) => l.name && there.some((x) => x.name === l.name)), from = same ?? here[0], to = there.find((x) => same && x.name === same.name) ?? there[0]
    if (from && to) put([...pairs, { from: from.id, to: to.id }])
  }
  const full = [scene, next].find((x, i) => able(x).length <= pairs.length || (i === 1 && !able(x).length))
  return (
    <Section title="Layers that travel across">
      {!pairs.length && <p className="hint">Each pair turns a layer of {sceneName(p, scene.id)} into one of {sceneName(p, next.id)}.</p>}
      {pairs.map((x, i) => (
        // Their order is all that tells pairs apart.
        // biome-ignore lint: see above
        <div className="use" key={i}>
          <div className="uh"><strong>Pair {i + 1}</strong><span className="acts"><IconButton icon="minus" tip={`Remove pair ${i + 1}`} onClick={() => put(pairs.filter((_, n) => n !== i))} /></span></div>
          {side('from', scene, i, 'From')}{side('to', next, i, 'To')}
        </div>
      ))}
      {full ? <p className="hint">{able(full).length ? `Every layer of ${sceneName(p, full.id)} is in a pair.` : `${sceneName(p, full.id)} has no layer yet.`}</p> : <button type="button" className="link" onClick={add}>Add a pair</button>}
    </Section>
  )
}
const able = (s: Scene): Layer[] => s.layers.filter((l) => l.type !== 'adjustment')
