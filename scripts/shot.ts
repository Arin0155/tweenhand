// Looks at the app without showing it: node scripts/shot.ts <clip or -> <out.png> ['<script run in the page first>']
import { type Clip, copyClip, launch } from '../tests/helpers/app.ts'

const [clip = '-', out = 'shot.png', script] = process.argv.slice(2), a = await launch(clip === '-' ? null : copyClip(clip as Clip))
if (script) await a.page.evaluate(script)
await a.page.waitForTimeout(600)
await a.page.screenshot({ path: out })
await a.close()
