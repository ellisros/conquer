import { Play, RotateCcw, HelpCircle, Trophy } from 'lucide-react'
import { useState } from 'react'
import { readSave } from '../game/saves'
import { Backdrop } from './Backdrop'
import { clock } from './format'
import { ACHIEVEMENTS, unlocked } from '../game/achievements'
import { AchievementsModal, HowTo, SettingsButton } from './Modals'

export function MainMenu({ onPlay, onContinue }: { onPlay: () => void; onContinue: () => void }) {
  const [help, setHelp] = useState(false)
  const [trophies, setTrophies] = useState(false)
  const save = readSave()
  return (
    <div className="relative h-full w-full overflow-hidden">
      <Backdrop />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(11,13,20,0.35),rgba(11,13,20,0.92))]" />
      <div className="relative z-10 mx-auto flex h-full max-w-md flex-col items-center justify-center gap-8 px-6">
        <div className="text-center">
          <h1 className="text-6xl font-black tracking-tight sm:text-7xl" style={{ textShadow: '0 4px 0 rgba(0,0,0,.5)' }}>
            CON<span className="text-gold">QUER</span>
          </h1>
          <p className="label mt-2 tracking-[0.35em] text-mute">Take the world, country by country</p>
        </div>
        <div className="panel flex w-full flex-col gap-3 p-4">
          <button className="btn btn-gold py-4 text-base" onClick={onPlay}>
            <Play size={18} fill="currentColor" /> New match
          </button>
          <button className="btn btn-green" disabled={!save} onClick={onContinue}>
            <RotateCcw size={16} />
            {save ? `Continue · ${save.game.state.worldId.replace('-', ' ')} · ${clock(save.game.state.time)}` : 'Continue'}
          </button>
          <div className="grid grid-cols-3 gap-2">
            <button className="btn px-2" onClick={() => setHelp(true)}><HelpCircle size={16} /> Guide</button>
            <button className="btn px-2" onClick={() => setTrophies(true)}><Trophy size={16} /> {unlocked().size}/{ACHIEVEMENTS.length}</button>
            <SettingsButton className="btn px-2" />
          </div>
        </div>
        <p className="muted text-center text-[0.65rem] tracking-wider">Runs entirely in your browser. Saves stay on this device.</p>
      </div>
      {help && <HowTo onClose={() => setHelp(false)} />}
      {trophies && <AchievementsModal onClose={() => setTrophies(false)} />}
    </div>
  )
}
