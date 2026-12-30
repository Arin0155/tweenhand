import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Everything a test run puts into the temporary folder goes into one place, which is gone afterwards, with any window that got stuck. */
export default function () {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'tweenhand-tests-')))
  process.env.TMPDIR = dir
  return () => {
    spawnSync('pkill', ['-9', '-f', dir])
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
