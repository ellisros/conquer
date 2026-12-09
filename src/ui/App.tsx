import { useCallback, useState } from 'react'
import { Game } from '../game/game'
import { readSave } from '../game/saves'
import { loadMap } from '../maps'
import type { MatchConfig } from '../sim/types'
import { GameScreen } from './GameScreen'
import { MainMenu } from './MainMenu'
import { Setup } from './Setup'

type Screen = { name: 'menu' } | { name: 'setup' } | { name: 'game'; game: Game }

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'menu' })
  const [busy, setBusy] = useState(false)

  const start = useCallback(async (config: MatchConfig) => {
    setBusy(true)
    const map = await loadMap(config.mapId, config.seed)
    setScreen({ name: 'game', game: Game.create(map, config) })
    setBusy(false)
  }, [])

  const resume = useCallback(async () => {
    const save = readSave()
    if (!save) return
    setBusy(true)
    const map = await loadMap(save.state.mapId, save.state.config.seed)
    setScreen({ name: 'game', game: new Game(map, save.state) })
    setBusy(false)
  }, [])

  return (
    <>
      {screen.name === 'menu' && <MainMenu onPlay={() => setScreen({ name: 'setup' })} onContinue={resume} />}
      {screen.name === 'setup' && <Setup onBack={() => setScreen({ name: 'menu' })} onStart={start} />}
      {screen.name === 'game' && (
        <GameScreen key={screen.game.state.config.seed + screen.game.map.id} game={screen.game} onQuit={() => setScreen({ name: 'menu' })} onRematch={() => setScreen({ name: 'setup' })} />
      )}
      {busy && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70">
          <div className="label animate-pulse tracking-[0.3em]">Deploying armies…</div>
        </div>
      )}
    </>
  )
}
