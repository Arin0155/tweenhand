// Runs one of Claude's tools from a terminal: node scripts/call.ts <tool> '<json>'   (or - to read the JSON from stdin)
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { tools } from '../src/claude/tools.ts'
import { loadEngine } from '../src/engine/node.ts'

const [name = '', json = '{}'] = process.argv.slice(2), t = tools[name]
if (!t) {
  console.error(`usage: node scripts/call.ts <tool> '<json>'\ntools: ${Object.keys(tools).join(', ')}`)
  process.exit(1)
}
const stop = new AbortController()
// An export needs a moment to remove its unfinished file. Other tools may simply end.
if (name === 'export') for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(s, () => stop.abort())
try {
  const args = z.strictObject(t.input).parse(JSON.parse(json === '-' ? readFileSync(0, 'utf8') : json))
  for (const part of await t.run(await loadEngine(), args as never, { signal: stop.signal, progress: (done, total) => done % 60 === 0 && console.error(`${done} of ${total} frames`) })) {
    if (part.type === 'text') console.log(part.text)
    else {
      const file = join(mkdtempSync(join(tmpdir(), 'tweenhand-')), 'look.jpg')
      writeFileSync(file, Buffer.from(part.data, 'base64'))
      console.log(file)
    }
  }
} catch (err) {
  console.error((err as Error).message)
  process.exitCode = 1
}
