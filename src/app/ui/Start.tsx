import { useEffect, useState } from 'react'
import type { NewProject } from '../bridge.ts'
import { run } from './actions.ts'
import { attempt } from './state.ts'

const SIZES = [['Wide, 1920 × 1080', 1920, 1080], ['Tall, 1080 × 1920', 1080, 1920], ['Square, 1080 × 1080', 1080, 1080], ['Post, 1080 × 1350', 1080, 1350]] as const

/** Shown while no project is open. */
export function Start() {
  const [recent, setRecent] = useState<string[]>([]), [name, setName] = useState('Untitled'), [size, setSize] = useState(0), [fps, setFps] = useState<NewProject['fps']>(60)
  useEffect(() => void window.bridge.recent().then(setRecent), [])
  const [, width, height] = SIZES[size]!
  return (
    <div className="start">
      <form onSubmit={(e) => (e.preventDefault(), attempt(() => window.bridge.create({ name: name.trim() || 'Untitled', width, height, fps })))}>
        <h1>New project</h1>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus onFocus={(e) => e.target.select()} />
        </label>
        <label>
          Size
          <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {SIZES.map(([label], i) => <option key={label} value={i}>{label}</option>)}
          </select>
        </label>
        <label>
          Frames a second
          <select value={fps} onChange={(e) => setFps(Number(e.target.value) as NewProject['fps'])}>
            {[24, 30, 60].map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <button type="submit" className="tb pri">Create</button>
      </form>
      <div>
        <h1>Open a project</h1>
        {recent.map((dir) => (
          <button type="button" key={dir} className="recent" title={dir} onClick={() => attempt(() => window.bridge.open(dir))}>
            <strong>{dir.split('/').at(-1)}</strong>
            <span>{dir.split('/').slice(0, -1).join('/')}</span>
          </button>
        ))}
        <button type="button" className="tb" onClick={() => run('open')}>Open…</button>
      </div>
    </div>
  )
}
