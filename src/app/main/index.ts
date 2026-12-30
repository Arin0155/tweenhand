import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, type MenuItemConstructorOptions, powerMonitor, protocol, shell } from 'electron'
import { importAsset, type Imported, openDrawing } from '../../document/assets.ts'
import { replace } from '../../document/history.ts'
import { probe } from '../../document/recordings.ts'
import { newProject, parseProject } from '../../document/schema.ts'
import { assetPath, createProject } from '../../document/store.ts'
import { loadEngine } from '../../engine/node.ts'
import type { NewProject, Shared } from '../bridge.ts'
import { type Format, FORMATS, GIF_RATES, type Wish } from '../../export/format.ts'
import { Exporter, freeName } from './export.ts'
import { serve } from './files.ts'
import { Open } from './project.ts'
import { Recorder } from './recorder.ts'

const testing = process.argv.includes('--testing')
const wanted = process.argv.includes('--project') ? resolve(process.argv[process.argv.indexOf('--project') + 1] ?? '') : null
if (testing) app.setPath('userData', mkdtempSync(join(tmpdir(), 'tweenhand-settings-')))
app.setName('Tweenhand')
// Otherwise the preview stays dark after the third crash of the graphics process. The worker that draws has a limit of its own.
app.commandLine.appendSwitch('disable-gpu-process-crash-limit')
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

let win: BrowserWindow | null = null, open: Open | null = null
const send = (name: string, value: unknown) => win?.webContents.send(name, value)
const tell = (s: Shared | null) => send('shared', s)
const exporter = new Exporter((x) => send('export', x))
const recorder = new Recorder({ state: (r) => send('recordings', r), ready: (file) => send('changed', [file]) })
const follow = () => recorder.follow(open && { dir: open.dir, project: open.shared().project })
const told = { shared: (s: Shared) => (tell(s), follow()), changed: (paths: string[]) => (send('changed', paths), follow()) }

/** Lets the window save what is still being typed. One that does not answer cannot hold things up. */
let ready = false
const settle = () => new Promise<void>((done) => {
  if (!win || !ready) return done()
  ipcMain.once('settled', () => done())
  setTimeout(done, 2000)
  send('settle', null)
})
/** A small file of the app itself. One that is missing or damaged counts as empty. */
const recall = (file: string): Promise<unknown> => readFile(file, 'utf8').then((text) => JSON.parse(text)).catch(() => null)

// ---------- projects opened before
const RECENT = join(app.getPath('userData'), 'recent.json')
const recent = async (): Promise<string[]> => {
  const list = await recall(RECENT)
  return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
}
async function openFolder(dir: string) {
  // The files of a project can only be read while it is open.
  if (win && !(await exporter.mayLeave(win))) return
  await settle()
  const next = await Open.open(dir, told)
  open?.close()
  open = next
  tell(open.shared())
  follow()
  app.addRecentDocument(dir)
  // The project is open, also when this list cannot be written.
  await replace(RECENT, JSON.stringify([dir, ...(await recent()).filter((d) => d !== dir)].slice(0, 10))).catch(() => {})
  await buildMenu()
}

// ---------- what the window can ask
const PAGE = 'app://bundle/'
function handle(name: string, job: (...args: never[]) => unknown) {
  ipcMain.handle(name, async (event, ...args) => {
    if (!event.senderFrame?.url.startsWith(PAGE)) return { error: 'not allowed' }
    try {
      return { value: await job(...(args as never[])) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  })
}
const current = () => open ?? fail('no project is open')
function fail(message: string): never {
  throw new Error(message)
}
handle('recent', recent)
handle('open', async (path?: string) => {
  if (path !== undefined) return openFolder((await recent()).includes(path) ? path : fail('not a recent project'))
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, { title: 'Open project', message: 'Choose a project folder', properties: ['openDirectory'] })
  if (!canceled && filePaths[0]) await openFolder(filePaths[0])
})
handle('create', async (o: NewProject) => {
  const p = parseProject({ ...newProject(o), scenes: [{ id: 's1', name: 'Scene 1', duration: 4 }] })
  const { canceled, filePath } = await dialog.showSaveDialog(win!, { title: 'New project', message: 'The project becomes a folder with this name', defaultPath: join(homedir(), 'Movies', o.name.replace(/[/:]/g, '-')), buttonLabel: 'Create' })
  if (canceled || !filePath) return
  await createProject(filePath, p)
  await openFolder(filePath)
})
handle('edit', (commands: never, label: string) => current().edit(commands, label))
handle('undo', () => current().undo())
handle('redo', () => current().redo())
handle('goTo', (revision: number) => current().goTo(revision))
handle('answer', (id: string, allow: boolean) => current().answer(id, allow))
// ---------- export
const PLACE = join(app.getPath('userData'), 'export.json')
const videos = async (): Promise<string> => {
  const place = await recall(PLACE)
  return typeof place === 'string' ? place : app.getPath('videos')
}
handle('exportPlace', async (pick: boolean) => {
  if (pick) {
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, { title: 'Folder for the video', message: 'Choose where the video goes', defaultPath: await videos(), buttonLabel: 'Choose', properties: ['openDirectory', 'createDirectory'] })
    if (!canceled && filePaths[0]) await replace(PLACE, JSON.stringify(filePaths[0]))
  }
  const folder = await videos()
  return { folder, name: await freeName(folder, current().shared().project.name) }
})
handle('export', async (name: string, format: Format, wish: Wish) => {
  if (!FORMATS.includes(format)) fail('this kind of file is not known')
  if (format === 'gif' && !(Number.isInteger(wish.gif?.width) && wish.gif!.width >= 16 && GIF_RATES.includes(wish.gif!.fps))) fail('the width of a GIF is a whole number from 16 on')
  const { dir, project } = current().shared(), plain = name.replace(/\.(mp4|mov|gif|png)$/i, '').trim()
  if (!plain || plain.startsWith('.') || /[/:]/.test(plain)) fail('a name cannot be empty, begin with a dot, or hold / or :')
  exporter.start(win!, dir, project, join(await videos(), `${plain}.${format}`), format, wish)
})
handle('cancelExport', () => exporter.stop())
handle('showExport', () => exporter.made && shell.showItemInFolder(exporter.made))

/** Only looks at files that come in: it can tell whether a picture or a font can be read. */
let reader: ReturnType<typeof loadEngine> | null = null
handle('import', async (paths: string[]) => {
  const { dir } = current(), e = await (reader ??= loadEngine()), added: Imported[] = [], refused: string[] = []
  for (const path of paths) await importAsset(e, dir, path).then((x) => added.push(x), (err: Error) => refused.push(`“${basename(path)}” was not added: ${err.message}.`))
  return { added, refused }
})
handle('drawing', async (path: string) => openDrawing(await (reader ??= loadEngine()), assetPath(current().dir, path)))
handle('recording', async (path: string) => probe(assetPath(current().dir, path)))
ipcMain.on('ready', () => {
  ready = true
  tell(open?.shared() ?? null)
  recorder.follow(null)
  follow()
})

// ---------- menus: every item is carried out by the window, which knows what is selected
const item = (label: string, action: string, accelerator?: string): MenuItemConstructorOptions => ({ label, accelerator, click: () => send('menu', action) })
async function buildMenu() {
  const list = await recent()
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'File', submenu: [
      item('New…', 'new', 'Cmd+N'),
      item('Open…', 'open', 'Cmd+O'),
      { label: 'Open Recent', enabled: list.length > 0, submenu: list.map((dir) => ({ label: basename(dir), toolTip: dir, click: () => void openFolder(dir).catch((e: Error) => dialog.showErrorBox('This project could not be opened', e.message)) })) },
      { type: 'separator' },
      item('Export…', 'export', 'Cmd+E'),
      { label: 'Show in Finder', enabled: open !== null, click: () => shell.showItemInFolder(join(open!.dir, 'project.json')) },
      { type: 'separator' },
      { role: 'close' },
    ] },
    { label: 'Edit', submenu: [
      item('Undo', 'undo', 'Cmd+Z'),
      item('Redo', 'redo', 'Shift+Cmd+Z'),
      { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
    ] },
    { label: 'Layer', submenu: [
      item('Copy Right Here', 'duplicate', 'Cmd+D'),
      item('Group', 'group', 'Cmd+G'),
      item('Ungroup', 'ungroup', 'Shift+Cmd+G'),
      { type: 'separator' },
      // Keys without ⌘ are left out here: a menu would take them away from text fields.
      item('Move Start to Playhead', 'startHere'),
      item('Move End to Playhead', 'endHere'),
      item('Trim Start to Playhead', 'trimStart'),
      item('Trim End to Playhead', 'trimEnd'),
      item('Cut in Two at Playhead', 'split', 'Shift+Cmd+D'),
      item('Stagger…', 'stagger'),
      { type: 'separator' },
      item('Delete', 'remove'),
    ] },
    { role: 'windowMenu' },
  ]))
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1080, minHeight: 680, show: false, title: 'Tweenhand', backgroundColor: '#232323',
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      additionalArguments: testing ? ['--testing'] : [], backgroundThrottling: !testing, spellcheck: false,
    },
  })
  const page = win.webContents
  page.on('will-navigate', (e) => {
    if (!e.url.startsWith(PAGE)) e.preventDefault()
  })
  page.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (testing) page.setAudioMuted(true)
  // Only to let a number be dragged past the edge of the screen.
  page.session.setPermissionRequestHandler((_page, what, reply) => reply(what === 'pointerLock'))
  win.once('ready-to-show', () => !testing && win?.show())
  let left = false
  win.on('close', (e) => {
    if (left && !exporter.running) return
    e.preventDefault()
    void exporter.mayLeave(win!).then(async (yes) => {
      if (!yes) return
      await settle()
      left = true
      app.quit()
    })
  })
  // Holding the window open would stop the Mac from logging out, so what is typed is saved a moment earlier.
  powerMonitor.on('shutdown', () => {
    left = true
    void settle()
  })
  win.on('closed', () => (win = null))
  return win.loadURL(PAGE)
}

if (!testing && !app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => win?.focus())
app.on('will-quit', () => recorder.follow(null))
app.on('window-all-closed', () => app.quit())
app.whenReady().then(async () => {
  protocol.handle('app', (req) => serve(req, open?.dir ?? null, recorder))
  await buildMenu()
  if (wanted) await openFolder(wanted).catch((e: Error) => dialog.showErrorBox('This project could not be opened', e.message))
  await createWindow()
})
