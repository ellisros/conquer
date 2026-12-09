import { useCallback, useState } from 'react'
import { Game } from '../game/game'
import { readSave, restore } from '../game/saves'
import type { MatchConfig } from '../sim/types'
import { loadWorld } from '../world'
import { GameScreen } from './GameScreen'
import { MainMenu } from './MainMenu'
import { Setup } from './Setup'

type Screen = { name: 'menu' } | { name: 'setup' } | { name: 'game'; game: Game }

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'menu' })
  const [busy, setBusy] = useState(false)

  const start = useCallback(async (config: MatchConfig) => {
    setBusy(true)
    const world = await loadWorld(config.worldId, config.seed)
    setScreen({ name: 'game', game: Game.create(world, config) })
    setBusy(false)
  }, [])

  const resume = useCallback(async () => {
    const save = readSave()
    if (!save) return
    setBusy(true)
    const { worldId, config } = save.game.state
    const world = await loadWorld(worldId, config.seed)
    setScreen({ name: 'game', game: new Game(world, restore(save, world)) })
    setBusy(false)
  }, [])

  return (
    <>
      {screen.name === 'menu' && <MainMenu onPlay={() => setScreen({ name: 'setup' })} onContinue={resume} />}
      {screen.name === 'setup' && <Setup onBack={() => setScreen({ name: 'menu' })} onStart={start} />}
      {screen.name === 'game' && (
        <GameScreen key={screen.game.state.config.seed + screen.game.world.id} game={screen.game} onQuit={() => setScreen({ name: 'menu' })} onRematch={() => setScreen({ name: 'setup' })} />
      )}
      {busy && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70">
          <div className="label animate-pulse tracking-[0.3em]">Generating world…</div>
        </div>
      )}
    </>
  )
}
