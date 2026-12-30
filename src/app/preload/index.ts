import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Bridge } from '../bridge.ts'

const ask = (name: string) => async (...args: unknown[]) => {
  const answer = (await ipcRenderer.invoke(name, ...args)) as { value: unknown } | { error: string }
  if ('error' in answer) throw new Error(answer.error)
  return answer.value as never
}
const listen = (name: string) => (listener: (value: never) => void) => void ipcRenderer.on(name, (_event, value) => listener(value as never))

// An export needs its pictures: the port asks for them by number. It can only reach the window's own code as a message.
ipcRenderer.on('render', (e, job) => window.postMessage({ render: job }, location.origin, e.ports as MessagePort[]))

const bridge: Bridge = {
  testing: process.argv.includes('--testing'),
  onShared(listener) {
    listen('shared')(listener)
    ipcRenderer.send('ready')
  },
  onChanged: listen('changed'),
  onSettle: (job) => void ipcRenderer.on('settle', () => void job().finally(() => ipcRenderer.send('settled'))),
  onMenu: listen('menu'),
  onRecordings: listen('recordings'),
  onExport: listen('export'),
  exportPlace: ask('exportPlace'),
  export: ask('export'),
  cancelExport: ask('cancelExport'),
  showExport: ask('showExport'),
  recent: ask('recent'),
  open: ask('open'),
  create: ask('create'),
  edit: ask('edit'),
  undo: ask('undo'),
  redo: ask('redo'),
  goTo: ask('goTo'),
  answer: ask('answer'),
  drawing: ask('drawing'),
  recording: ask('recording'),
  importFiles: (files) => ask('import')(files.map((f) => webUtils.getPathForFile(f))),
}
contextBridge.exposeInMainWorld('bridge', bridge)
