import type { CatalogEntry } from '../catalog/index.ts'
import type { Imported } from '../document/assets.ts'
import type { Command } from '../document/commands.ts'
import type { ChangeRequest, LogEntry } from '../document/history.ts'
import type { Project } from '../document/schema.ts'
import type { Drawing } from '../document/svg.ts'
import type { Format, Wish } from '../export/format.ts'
import type { Quad } from '../engine/render.ts'
import type { Caret } from '../engine/text.ts'

/** What the window knows about the open project. */
export type Shared = {
  dir: string
  project: Project
  revision: number
  canUndo: boolean
  canRedo: boolean
  /** Every kept version, oldest first. */
  log: LogEntry[]
  /** A change by Claude that waits for your answer. */
  request: ChangeRequest | null
  /** Set while project.json cannot be read; `project` is then the last good one. */
  problem: string | null
}
export type NewProject = { name: string; width: number; height: number; fps: 24 | 30 | 60 }
/** How the export stands. Null when there is none. */
export type Exporting = { /** How far the recordings in it are prepared, before the first frame. */ preparing?: number; done: number; total: number; out: string; since: number } | { finished: string } | { error: string } | null
/** The recordings of the project by full path: how far their pictures are made, what went wrong, and where they are. */
export type Recordings = Record<string, { share: number; error: string | null; folder: string | null; seconds: number | null }>
/** What a worker needs to draw the pictures of a video, and what it answers for each. */
export type Render = { dir: string; project: Project; blurSamples: number; /** Frame n is the picture at the time at + n / fps. */ at: number; fps: number; clear: boolean }
export type Rendered = { frame: number; rgba: Uint8Array } | { frame: number; error: string }
/** Everything the window can ask of the rest of the app. */
export type Bridge = {
  testing: boolean
  onShared(listener: (s: Shared | null) => void): void
  /** Files in assets/ or effects/ changed. */
  onChanged(listener: (paths: string[]) => void): void
  /** The project or the app is about to close: saves what is still being typed. */
  onSettle(job: () => Promise<void>): void
  /** A menu item was chosen. */
  onMenu(listener: (action: string) => void): void
  onRecordings(listener: (r: Recordings) => void): void
  onExport(listener: (x: Exporting) => void): void
  /** Where the next video goes: the folder, and a name that is free there. With `pick` the system's folder picker comes first. */
  exportPlace(pick: boolean): Promise<{ folder: string; name: string }>
  /** Exports the project as it is now into that folder. */
  export(name: string, format: Format, wish: Wish): Promise<void>
  cancelExport(): Promise<void>
  showExport(): Promise<void>
  recent(): Promise<string[]>
  /** Opens a project from the recent list, or shows the system's folder picker. */
  open(recent?: string): Promise<void>
  create(o: NewProject): Promise<void>
  edit(commands: Command[], label: string): Promise<void>
  undo(): Promise<void>
  redo(): Promise<void>
  /** Brings back an earlier version. */
  goTo(revision: number): Promise<void>
  /** Answers Claude's request. */
  answer(id: string, allow: boolean): Promise<void>
  /** The size and the length of a recording in the project. */
  recording(path: string): Promise<{ width: number; height: number; seconds: number }>
  /** The shapes of an SVG file in the project. */
  drawing(path: string): Promise<Drawing>
  /** Copies pictures, drawings and fonts into the project. What cannot be used is refused by name, and the rest still comes in. */
  importFiles(files: File[]): Promise<{ added: Imported[]; refused: string[] }>
}
/** What the window tells the worker that draws. */
export type ToWorker =
  | { type: 'start'; canvas: OffscreenCanvas; dir: string }
  | { type: 'project'; project: Project }
  | { type: 'view'; scale: number; blurSamples: number }
  | { type: 'show'; t: number }
  /** This text is being edited: it is drawn at rest, and each frame comes with the places for the cursor. */
  | { type: 'editing'; layer: string | null }
  | { type: 'play'; from: number; loop: [number, number] | null }
  | { type: 'stop' }
  /** These files changed on disk. */
  | { type: 'changed'; paths: string[] }
  | ({ type: 'grab'; id: number } & Grab)
  /** Asks for the pictures of a sample from the library. */
  | { type: 'sample'; id: number; kind: CatalogEntry['kind']; name: string }
  /** Asks for SVG path data as CanvasKit's own commands. */
  | { type: 'path'; id: number; path: string }
  /** Asks for keyframes in the place of a move, or of what physics does. */
  | { type: 'convert'; id: number; project: Project; layer: string; move: string | null }
  /** Asks where a layer goes between two times of the project. */
  | { type: 'way'; id: number; layer: string; from: number; to: number }
  /** Starts drawing once more after it gave up. */
  | { type: 'again' }
  /** Drops the graphics context, as sleep or a display change can. Only for tests. */
  | { type: 'lose' }
export type Grab = { project?: Project; t: number; scale: number; blurSamples: number }
/** When the letters of each move come in, by "layer/move", for the length that the move had then. */
export type Units = Record<string, { duration: number; units: { text: string; from: number; to: number }[] }>
export type Broken = { rule: string; layer: string | null; /** Its camera or its transition is to blame. */ scene?: string; problem: string }
export type FromWorker =
  | { type: 'ready' }
  /** `carets` belongs to the text that is being edited. */
  | { type: 'drawn'; t: number; /** While playing: where the picture really is between two frames, and when that was. */ clock: { t: number; at: number } | null; quads: Quad[]; carets: Caret[]; ms: number }
  | { type: 'ended' }
  /** What names something that is missing or cannot be used, and every effect there is, also the project's own. `errors` are the project's own effects that cannot run. Sent after each change. */
  | { type: 'checked'; broken: Broken[]; effects: CatalogEntry[]; errors: { id: string; message: string }[]; units: Units }
  | { type: 'grabbed'; id: number; width: number; height: number; rgba: ArrayBuffer }
  /** Its pictures stand one after the other in `rgba`. */
  | { type: 'sampled'; id: number; frames: number; width: number; height: number; rgba: ArrayBuffer }
  /** Null when the path cannot be read. */
  | { type: 'cmds'; id: number; cmds: Float32Array | null }
  | { type: 'converted'; id: number; made: Command[] | { refused: string } }
  | { type: 'way'; id: number; points: [number, number][] }
  | { type: 'problem'; id?: number; message: string }
  /** The chip was lost too often. It draws again after "again", or once the project changes. */
  | { type: 'tired'; message: string }

declare global {
  interface Window {
    bridge: Bridge
  }
}
