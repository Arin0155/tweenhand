// Installs the desktop app, or brings it up to date: node scripts/setup-app.ts [folder for the app, ~/Applications if left out]
// It gets a copy of the source of its own, because the folder of a plugin is another one after each update.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const root = dirname(import.meta.dirname), home = join(homedir(), 'Library/Application Support/tweenhand'), to = join(home, 'source'), made = join(to, '.made-from')
const lock = join(home, 'setup.lock'), folderFile = join(home, 'app-folder')
const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null)
const folder = process.argv[2] ?? read(folderFile) ?? join(homedir(), 'Applications'), app = join(folder, 'Tweenhand.app')
const run = (...args: string[]) => execFileSync(process.execPath, args, { cwd: to, stdio: 'inherit' })

// shortcut: an app that is opened during the few minutes of an update may have to be opened again; a second copy to swap in would fix that.
const open = execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').some((c) => c.startsWith(join(app, 'Contents')))
if (open) {
  console.log('Tweenhand is open. Close it and run this again.')
  process.exit(2)
}
mkdirSync(home, { recursive: true })
if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 30 * 60_000) rmSync(lock, { recursive: true })
try {
  mkdirSync(lock)
} catch {
  console.log('The app is already being set up.')
  process.exit(2)
}
try {
  const LOCK = 'package-lock.json', before = read(join(to, LOCK)), ready = existsSync(join(to, 'node_modules/electron/dist/Electron.app')) && existsSync(made)
  for (const f of ['src', 'scripts']) rmSync(join(to, f), { recursive: true, force: true })
  cpSync(root, to, { recursive: true, filter: (f) => f === root || !(dirname(f) === root && ['node_modules', 'dist', '.git', 'tests'].includes(basename(f))) && !basename(f).startsWith('.install-') })
  if (!ready || before !== read(join(to, LOCK))) {
    rmSync(made, { force: true })
    execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: to, stdio: 'inherit' })
    run('node_modules/electron/install.js')
  }
  run('node_modules/electron-vite/bin/electron-vite.js', 'build')
  run('scripts/make-app.ts', folder)
  writeFileSync(folderFile, folder)
  writeFileSync(made, root)
} finally {
  rmSync(lock, { recursive: true, force: true })
}
