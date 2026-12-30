// Starts Claude's tools; with --check it only says whether this Mac has what they need.
// Plain JavaScript, so that an older Node can still read it and say what is wrong.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url)), check = process.argv.includes('--check')
const wrong = []
if (process.platform !== 'darwin') wrong.push('This works on macOS only.')
if (Number(process.versions.node.split('.')[0]) < 26) wrong.push(`Node 26 or newer is needed; this is ${process.versions.node}. Get it from https://nodejs.org`)
if (wrong.length) {
  console.error(wrong.join('\n'))
  process.exit(1)
}

// Claude Code normally installs the packages with the plugin. This is for when it could not.
if (!existsSync(join(root, 'node_modules/canvaskit-wasm'))) {
  const temp = mkdtempSync(join(root, '.install-'))
  try {
    for (const f of ['package.json', 'package-lock.json']) copyFileSync(join(root, f), join(temp, f))
    // Standard output carries the protocol, so npm writes to the error output.
    execFileSync('npm', ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], { cwd: temp, stdio: ['ignore', 2, 2] })
    // Another start may have been quicker; then its packages stay.
    if (!existsSync(join(root, 'node_modules/canvaskit-wasm'))) {
      rmSync(join(root, 'node_modules'), { recursive: true, force: true })
      renameSync(join(temp, 'node_modules'), join(root, 'node_modules'))
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (check) {
  const places = [...(process.env.PATH ?? '').split(delimiter), '/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local/bin')]
  for (const name of ['ffmpeg', 'ffprobe']) {
    const found = places.map((p) => join(p, name)).find((f) => existsSync(f))
    if (!found || spawnSync(found, ['-version']).status !== 0) wrong.push(`${name} is missing; videos are made with it. Install it with: brew install ffmpeg`)
  }
  console.log(wrong.length ? wrong.join('\n') : 'Everything is there.')
  process.exit(wrong.length ? 1 : 0)
}

// The desktop app follows an update of the plugin on its own, once somebody has set it up.
const made = join(homedir(), 'Library/Application Support/tweenhand/source/.made-from')
if (existsSync(made) && readFileSync(made, 'utf8') !== root) spawn(process.execPath, [join(root, 'scripts/setup-app.ts')], { detached: true, stdio: 'ignore' }).unref()

const server = join(root, 'src/claude/server.ts')
process.argv[1] = server // it only starts when it is the program itself
await import(pathToFileURL(server).href)
