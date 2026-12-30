import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../../src/claude/server.ts'
import { testEngine } from '../helpers/image.ts'

const e = await testEngine()
const connect = async (usage: string) => {
  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: 'test', version: '1' })
  await Promise.all([createServer(e, usage).connect(a), client.connect(b)])
  return client
}
test('every call leaves a line with its size, its time and what went wrong', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'charm-')), file = join(temp, 'log/usage.jsonl'), dir = join(temp, 'p'), client = await connect(file)
  const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })
  const guide = (await call('guide', { topic: 'type' })) as { content: { text: string }[] }
  await call('new_project', { dir, name: 'P', width: 640, height: 360, fps: 30 })
  await call('edit', { dir, revision: 0, label: 'Start', commands: [{ op: 'addScene', scene: { id: 's', duration: 1, layers: [{ type: 'text', id: 't', name: 't', text: 'Secret words' }] } }] })
  await call('look', { dir, times: [0.5] })
  await call('edit', { dir, revision: 1, label: 'Wrong', commands: [{ op: 'removeLayer', layer: 'none' }] })
  const text = readFileSync(file, 'utf8'), lines = text.trim().split('\n').map((l) => JSON.parse(l))
  expect(lines.map((l) => l.tool)).toEqual(['guide', 'new_project', 'edit', 'look', 'edit'])
  expect(lines[0]).toMatchObject({ what: 'type', out: guide.content[0]!.text.length, pictures: [], error: null })
  expect(lines[2]).toMatchObject({ dir, what: 'Start', in: expect.any(Number) })
  expect(lines[3].pictures).toEqual([[expect.any(Number), expect.any(Number)]])
  expect(lines[3].ms).toBeGreaterThan(0)
  expect(lines[4].error).toMatch(/none/)
  // What is in the video stays in the project.
  expect(text).not.toMatch(/Secret/)
})
test('a log that cannot be written does not stop the tools', async () => {
  const r = await (await connect('/dev/null/usage.jsonl')).callTool({ name: 'guide', arguments: {} })
  expect(r.isError).toBeFalsy()
})
