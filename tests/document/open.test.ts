import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Open } from '../../src/app/main/project.ts'
import { newProject } from '../../src/document/schema.ts'
import { createProject } from '../../src/document/store.ts'

test('a project that was closed says nothing more, also about what it was just looking at', async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'charm-')), 'p'), p = newProject({ name: 'T', width: 100, height: 100, fps: 30 }), heard: string[] = []
  await createProject(dir, p)
  const open = await Open.open(dir, { shared: (s) => heard.push(s.project.name), changed: () => {} }), save = (name: string) => writeFile(join(dir, 'project.json'), JSON.stringify({ ...p, name }))
  await save('One')
  // Right after opening, macOS may not tell about a change at all; the app then finds it by itself.
  await expect.poll(() => heard, { timeout: 5000 }).toContain('One')
  heard.length = 0
  await save('Two')
  await new Promise((r) => setTimeout(r, 30))
  open.close()
  await new Promise((r) => setTimeout(r, 400))
  expect(heard).toEqual([])
})
