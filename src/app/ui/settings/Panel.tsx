import { useState } from 'react'
import { History } from './History.tsx'
import { Settings } from './Settings.tsx'

export function Panel() {
  const [tab, setTab] = useState<'settings' | 'history'>('settings')
  return (
    <>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'settings'} onClick={() => setTab('settings')}>Settings</button>
        <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>History</button>
      </div>
      <div className="body">{tab === 'history' ? <History /> : <Settings />}</div>
      <footer><i className="you" />Changed by you. Claude has to ask first.</footer>
    </>
  )
}
