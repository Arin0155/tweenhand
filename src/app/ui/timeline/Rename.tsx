import { useEffect, useRef } from 'react'

/** A field in the place of a name. Gives the new name, or null when nothing changes. */
export function Rename({ value, label, onDone }: { value: string; label: string; onDone(v: string | null): void }) {
  const ref = useRef<HTMLInputElement>(null), done = useRef(false)
  useEffect(() => ref.current!.select(), [])
  const finish = (keep: boolean) => {
    if (done.current) return
    done.current = true
    const v = ref.current!.value.trim()
    onDone(keep && v && v !== value ? v : null)
  }
  return (
    <input
      ref={ref} className="rename" aria-label={label} defaultValue={value} autoFocus onBlur={() => finish(true)} onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter' || e.key === 'Escape') finish(e.key === 'Enter')
      }}
    />
  )
}
