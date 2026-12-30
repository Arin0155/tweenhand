import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const ROOT = join(import.meta.dirname, '../../src')
/** Every source file reached from `start`, with the Node modules each one imports. */
function reach(start: string, seen = new Map<string, string[]>()): Map<string, string[]> {
  if (seen.has(start)) return seen
  // Types vanish before the code runs, so what they import does not count.
  const from = [...readFileSync(start, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'"=(;]*\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]!)
  seen.set(start, from.filter((f) => f.startsWith('node:')))
  for (const f of from) if (f.startsWith('.')) reach(join(dirname(start), f), seen)
  return seen
}
test.each(['engine/render.ts', 'catalog/index.ts', 'document/commands.ts'])('%s runs outside Node', (file) => {
  const seen = reach(join(ROOT, file))
  expect([...seen].filter(([, node]) => node.length).map(([f, node]) => `${relative(ROOT, f)}: ${node.join()}`)).toEqual([])
  expect(seen.size).toBeGreaterThan(1)
})
