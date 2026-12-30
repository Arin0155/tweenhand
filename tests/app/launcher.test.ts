import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { copyClip } from '../helpers/app.ts'

const make = (folder: string) => execFileSync(process.execPath, ['scripts/make-app.ts', folder], { encoding: 'utf8', stdio: 'pipe' }).trim()

test('the launcher opens the app of this folder, and never replaces another app', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'tweenhand-launcher-')), made = make(folder)
  expect(make(folder)).toBe(made) // it may replace itself
  execFileSync('codesign', ['--verify', '--deep', made])
  const app = await _electron.launch({ executablePath: join(made, 'Contents/MacOS/Electron'), args: ['--testing', `--temp=${tmpdir()}`, '--project', copyClip('playful')] })
  try {
    await (await app.firstWindow()).waitForSelector('.win')
    expect(await app.evaluate(({ app }) => app.getName())).toBe('Tweenhand')
  } finally {
    app.process().kill('SIGKILL')
  }
  const other = mkdtempSync(join(tmpdir(), 'tweenhand-launcher-')), theirs = join(other, 'Tweenhand.app/Contents/Info.plist')
  mkdirSync(join(theirs, '..'), { recursive: true })
  writeFileSync(theirs, 'theirs')
  expect(() => make(other)).toThrow(/another app/)
  expect(existsSync(theirs)).toBe(true)
})
