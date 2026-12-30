import { entries } from '../../src/catalog/index.ts'
import { newLayers } from '../../src/catalog/particles.ts'
import { FRAMES, sampleProject, sampleTime } from '../../src/catalog/samples.ts'
import { loadEngine } from '../../src/engine/node.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { meanDiff } from '../helpers/image.ts'

const e = await loadEngine()
const draw = (p: ReturnType<typeof sampleProject>, n: number) => renderFrame(e, '/', p, sampleTime(n), { scale: 0.25 })

test('every move, effect and transition has a sample that is not empty', () => {
  for (const { kind, id } of [...entries(), ...newLayers]) {
    const p = sampleProject(kind, id), pictures = Array.from({ length: FRAMES }, (_, n) => draw(p, n)), name = `${kind} ${id}`
    expect(brokenUses(e, '/', p), name).toEqual([])
    expect(pictures[0], name).toHaveLength(240 * 112 * 4)
    if (kind === 'move') expect(Math.max(...pictures.map((x) => meanDiff(x, pictures.at(-1)!))), name).toBeGreaterThan(1)
    const plain = structuredClone(p)
    plain.scenes[0]!.camera.moves = []
    plain.scenes[0]!.transition = null
    for (const l of plain.scenes[0]!.layers) l.moves = [], l.effects = []
    if (kind === 'layer') plain.scenes[0]!.layers = plain.scenes[0]!.layers.filter((l) => l.id !== 'sample-new')
    expect(Math.max(...pictures.map((x, n) => meanDiff(x, draw(plain, n)))), name).toBeGreaterThan(0.5)
  }
})
