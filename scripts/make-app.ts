// Makes Tweenhand.app, which starts the app from this folder and builds it first when its source is newer.
// node scripts/make-app.ts [folder for the app, ~/Applications if left out]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { newProject, parseProject } from '../src/document/schema.ts'
import { loadEngine } from '../src/engine/node.ts'
import { renderFrame } from '../src/engine/render.ts'
import { encodePng } from '../src/engine/skia.ts'

const root = dirname(import.meta.dirname), to = join(process.argv[2] ?? join(homedir(), 'Applications'), 'Tweenhand.app'), inside = join(to, 'Contents'), code = join(inside, 'Resources/app'), run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { stdio: 'pipe' })
const MARK = 'tweenhand-launcher'
if (existsSync(to) && !(existsSync(join(code, 'package.json')) && readFileSync(join(code, 'package.json'), 'utf8').includes(MARK))) throw new Error(`${to} is another app, so it was left alone`)
rmSync(to, { recursive: true, force: true })
mkdirSync(dirname(to), { recursive: true })
// A clone of Electron: it takes no room on the disk until something in it changes.
run('cp', '-Rc', join(root, 'node_modules/electron/dist/Electron.app'), to)

mkdirSync(code)
writeFileSync(join(code, 'package.json'), JSON.stringify({ name: MARK, type: 'module', main: 'main.js' }))
writeFileSync(join(code, 'main.js'), `import { spawnSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, dialog } from 'electron'

const root = ${JSON.stringify(root)}, main = join(root, 'dist/main/index.js')
const changed = (path) => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0
try {
  if (!changed(root)) throw new Error('This folder is not there: ' + root)
  const source = [...readdirSync(join(root, 'src'), { recursive: true }).map((f) => join(root, 'src', f)), join(root, 'package-lock.json'), join(root, 'electron.vite.config.ts')]
  if (Math.max(...source.map(changed)) > changed(main)) {
    const made = spawnSync(process.execPath, [join(root, 'node_modules/electron-vite/bin/electron-vite.js'), 'build'], { cwd: root, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' })
    if (made.status !== 0) throw new Error('It could not be built.\\n' + (made.stderr || made.error?.message || '').slice(-1500))
  }
  await import(pathToFileURL(main).href)
} catch (e) {
  dialog.showErrorBox('Tweenhand cannot start', e.message)
  app.exit(1)
}
`)

const e = await loadEngine(), N = 1024, white = { kind: 'solid', color: '#ededed' }, set = mkdtempSync(join(tmpdir(), 'tweenhand-icon-')) + '/i.iconset', big = join(dirname(set), 'big.png')
const icon = parseProject({ ...newProject({ name: 'Icon', width: N, height: N, fps: 30 }), scenes: [{ id: 's', duration: 1, background: { kind: 'solid', color: '#00000000' }, layers: [
  { type: 'shape', id: 'tile', name: 'Tile', width: 824, height: 824, radius: 185, fill: { kind: 'linear', from: [0, 0], to: [0, 1], stops: [{ at: 0, color: '#2f2f33' }, { at: 1, color: '#151517' }] } },
  { type: 'shape', id: 'curve', name: 'Curve', shape: 'path', path: 'M0 380C240 380 260 0 500 0', width: 500, height: 380, fill: null, stroke: { width: 44, color: '#ff7d47' } },
  { type: 'shape', id: 'from', name: 'From', width: 120, height: 120, radius: 14, fill: white, transform: { x: -250, y: 190, rotation: 45 } },
  { type: 'shape', id: 'to', name: 'To', width: 120, height: 120, radius: 14, fill: white, transform: { x: 250, y: -190, rotation: 45 } },
] }] })
mkdirSync(set)
writeFileSync(big, encodePng(e, renderFrame(e, root, icon, 0, {}), N, N))
for (const size of [16, 32, 128, 256, 512]) for (const k of [1, 2]) run('sips', '-z', `${size * k}`, `${size * k}`, big, '--out', join(set, `icon_${size}x${size}${k > 1 ? '@2x' : ''}.png`))
run('iconutil', '-c', 'icns', set, '-o', join(inside, 'Resources/tweenhand.icns'))
rmSync(dirname(set), { recursive: true })

for (const [key, value] of [['CFBundleName', 'Tweenhand'], ['CFBundleDisplayName', 'Tweenhand'], ['CFBundleIdentifier', 'local.tweenhand'], ['CFBundleIconFile', 'tweenhand.icns']] as const) run('plutil', '-replace', key, '-string', value, join(inside, 'Info.plist'))
// It is no longer the app that Electron signed, so this Mac signs it for itself.
run('xattr', '-cr', to)
run('codesign', '--force', '--deep', '--sign', '-', to)
console.log(to)
