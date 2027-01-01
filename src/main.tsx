import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startAccount } from './lib/account'
import { startFeed } from './lib/feed'
import { startInk } from './lib/ink'
import './styles.css'

startAccount()
startFeed()
startInk()
createRoot(document.getElementById('root')!).render(<App />)
