import { CalendarDays, Flag, HelpCircle, Play, RotateCcw, Trophy } from 'lucide-react'
import { useState } from 'react'
import { ACHIEVEMENTS, unlocked, wonList } from '../game/achievements'
import { readSave } from '../game/saves'
import { MODES, MUTATORS, SCENARIOS, dailyConfig } from '../sim/content'
import { traitOf } from '../sim/nation'
import type { MatchConfig } from '../sim/types'
import { MAPS } from '../world'
import { Backdrop } from './Backdrop'
import { clock } from './format'
import { AchievementsModal, HowTo, SettingsButton } from './Modals'
import { BASE_CONFIG } from './Setup'

export function MainMenu({ onPlay, onScenarios, onStart, onContinue }: { onPlay: () => void; onScenarios: () => void; onStart: (c: MatchConfig) => void; onContinue: () => void }) {
  const [help, setHelp] = useState(false)
  const [trophies, setTrophies] = useState(false)
  const save = readSave()
  const won = wonList()
  const day = new Date().toISOString().slice(0, 10)
  const daily = dailyConfig(day)
  const rules = daily.mutators!.map((id) => MUTATORS.find((m) => m.id === id)!.name).join(' + ')
  return (
    <div className="relative h-full w-full overflow-hidden">
      <Backdrop />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(11,13,20,0.35),rgba(11,13,20,0.92))]" />
      <div className="relative z-10 mx-auto flex h-full max-w-md flex-col items-center justify-center gap-6 overflow-y-auto px-6 py-6">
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
          <button className="btn" onClick={onScenarios}><Flag size={16} /> Scenarios · {SCENARIOS.filter((x) => won.has(x.id)).length}/{SCENARIOS.length}</button>
          <button className="btn flex-col gap-1" onClick={() => onStart({ ...BASE_CONFIG, ...daily, scenario: `daily:${day}` })}>
            <span className="flex items-center gap-2"><CalendarDays size={16} /> Daily challenge {won.has(`daily:${day}`) && <span className="text-teal">✓ won</span>}</span>
            <span className="text-[0.62rem] font-bold normal-case tracking-normal text-mute">{MODES.find((m) => m.id === daily.mode)!.name} on {MAPS.find((m) => m.id === daily.worldId)!.name} · {traitOf(daily.trait!)!.name} · {rules}</span>
          </button>
          <div className="grid grid-cols-3 gap-2">
            <button className="btn px-2" onClick={() => setHelp(true)}><HelpCircle size={16} /> Guide</button>
            <button className="btn px-2" title="Achievements" onClick={() => setTrophies(true)}><Trophy size={16} /> {unlocked().size}/{ACHIEVEMENTS.length}</button>
            <SettingsButton className="btn px-1 tracking-normal" />
          </div>
        </div>
        <p className="muted text-center text-[0.65rem] tracking-wider">Runs entirely in your browser. Saves stay on this device.</p>
      </div>
      {help && <HowTo onClose={() => setHelp(false)} />}
      {trophies && <AchievementsModal onClose={() => setTrophies(false)} />}
    </div>
  )
}
