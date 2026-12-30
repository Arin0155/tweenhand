import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { connectKeys } from './actions.ts'
import { connectDrops } from './library/add.ts'
import { connect } from './state.ts'
import { connectSound } from './sound/player.ts'
import './testing.ts'

connect()
connectSound()
connectKeys()
connectDrops()
createRoot(document.getElementById('root')!).render(<App />)
