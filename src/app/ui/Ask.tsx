import { useEffect } from 'react'
import { describePath, describeValue } from '../../document/labels.ts'
import type { Clash } from '../../document/yours.ts'
import { isTyping } from './actions.ts'
import { attempt, project, useApp } from './state.ts'

const MOST = 8
/** Claude wants to change something you set by hand. Nothing happens until you answer, and you can go on working. */
export function Ask() {
  const r = useApp((s) => s.shared!.request), p = useApp(project)!
  const answer = (allow: boolean) => attempt(() => window.bridge.answer(r!.id, allow))
  useEffect(() => {
    if (!r) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || isTyping(e.target) || e.target instanceof HTMLButtonElement) return
      e.preventDefault()
      answer(false)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [r?.id])
  if (!r) return null
  const shown = r.clashes.slice(0, MOST), byLayer = new Map<string, Clash[]>()
  for (const c of shown) byLayer.set(`${c.id} ${c.name}`, [...(byLayer.get(`${c.id} ${c.name}`) ?? []), c])
  return (
    <div className="ask" role="alertdialog" aria-label="Claude wants to change your edit">
      <strong>Claude wants to change your edit</strong>
      <p>{r.reason || r.label}</p>
      {r.again && <p>You changed more since Claude asked, so please look once more.</p>}
      {[...byLayer].map(([key, list]) => {
        const { id } = list[0]!
        return <dl key={key} aria-label={list[0]!.name || id}>
          <b>{list[0]!.name || id}</b>
          {list.map((c) => c.path === '*' ? <dt key="*">would be removed or replaced</dt> : (
            <div key={c.path}>
              <dt>{describePath(p, id, c.path)}</dt>
              <dd>{describeValue(c.path, c.from)} <span>to</span> {describeValue(c.path, c.to)}</dd>
            </div>
          ))}
        </dl>
      })}
      {r.clashes.length > MOST && <p>and {r.clashes.length - MOST} more</p>}
      <div className="buttons">
        <button type="button" className="tb" onClick={() => answer(true)}>Allow</button>
        <button type="button" className="tb pri" title="Return" onClick={() => answer(false)}>Keep mine</button>
      </div>
    </div>
  )
}
