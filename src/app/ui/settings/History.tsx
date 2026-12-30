import { attempt, useApp } from '../state.ts'

const WHO = { user: 'You', claude: 'Claude', outside: 'Other' }
const time = (at: string) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export function History() {
  const log = useApp((s) => s.shared!.log), now = useApp((s) => s.shared!.revision)
  return (
    <div className="hist">
      <p className="hint">Click a line to go back to it.</p>
      {log.toReversed().map((x) => (
        <button type="button" key={x.revision} className={`h ${x.revision === now ? 'now' : ''}`} aria-current={x.revision === now} title={new Date(x.at).toLocaleString('en-GB')} onClick={() => x.revision !== now && attempt(() => window.bridge.goTo(x.revision))}>
          <span className={`who ${x.by}`}>{WHO[x.by]}</span>
          <span>{x.label}</span>
          <time>{time(x.at)}</time>
        </button>
      ))}
    </div>
  )
}
