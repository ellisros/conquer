import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/montserrat'
import './index.css'
import { sound } from './audio/sound'
import { App } from './ui/App'

// Audio may only start after a user gesture; every button also gets a soft click.
window.addEventListener('pointerdown', (e) => {
  sound.unlock()
  if ((e.target as Element).closest?.('button:not(:disabled)')) sound.play('click')
}, true)
window.addEventListener('keydown', () => sound.unlock(), true)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
