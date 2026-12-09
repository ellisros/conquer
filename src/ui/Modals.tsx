import { Crown, Flag, Home, Play, Save, Skull, Trophy, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import type { Game } from '../game/game'
import { B } from '../sim/balance'
import { PLAYER_ID } from '../sim/state'
import type { EmpireStats } from '../sim/types'
import { clock, fmt } from './format'

function Modal({ title, onClose, children, wide }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="pointer-events-auto fixed inset-0 z-40 grid place-items-center bg-black/60 p-4">
      <div className={`panel pop-in max-h-full w-full overflow-y-auto p-5 ${wide ? 'max-w-3xl' : 'max-w-md'}`} style={{ touchAction: 'pan-y' }}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-black tracking-wide">{title}</h2>
          {onClose && <button className="rounded p-1 hover:bg-white/10" onClick={onClose} aria-label="Close"><X size={18} /></button>}
        </div>
        {children}
      </div>
    </div>
  )
}

export function HowTo({ onClose }: { onClose: () => void }) {
  const li = 'flex gap-3 text-sm leading-snug'
  return (
    <Modal title="HOW TO PLAY" onClose={onClose}>
      <ul className="space-y-3">
        <li className={li}><b className="text-gold">Goal</b><span>Control {B.WIN_SHARE * 100}% of the world (weighted by territory size) or be the last empire standing.</span></li>
        <li className={li}><b className="text-gold">Invade</b><span>Click a neighbouring enemy or unclaimed country. Your army marches in using the “Send %” slider. The hover tip tells you if you are sending enough.</span></li>
        <li className={li}><b className="text-gold">Combat</b><span>Troops fight the defending garrison. Concentration wins: a force twice the size of the defence wins with most of its army left. Sea crossings are 25% weaker.</span></li>
        <li className={li}><b className="text-gold">Economy</b><span>Population earns money and feeds your army. Click your own country to build <b>cities</b> (more population and income) or <b>fortify</b> (stronger defence).</span></li>
        <li className={li}><b className="text-gold">Retreat</b><span>Use the arrow in the Attacks panel to pull a failing invasion back.</span></li>
        <li className={li}><b className="text-gold">Keys</b><span>Space pause · 1–4 speed · Tab stats · Esc menu · wheel / pinch to zoom · drag to pan.</span></li>
      </ul>
    </Modal>
  )
}

export function PauseMenu({ game, onResume, onQuit }: { game: Game; onResume: () => void; onQuit: () => void }) {
  const [saved, setSaved] = useState<boolean | null>(null)
  const [help, setHelp] = useState(false)
  if (help) return <HowTo onClose={() => setHelp(false)} />
  return (
    <Modal title="PAUSED">
      <div className="flex flex-col gap-3">
        <button className="btn btn-gold py-3" onClick={onResume}><Play size={16} fill="currentColor" /> Resume</button>
        <button className="btn btn-green" onClick={() => setSaved(game.save())}>
          <Save size={16} /> {saved === null ? 'Save game' : saved ? 'Saved ✓' : 'Save failed (storage blocked)'}
        </button>
        <button className="btn" onClick={() => setHelp(true)}>How to play</button>
        <button className="btn btn-red" onClick={onQuit}><Home size={16} /> Quit to menu</button>
      </div>
    </Modal>
  )
}

export function StatsModal({ game, stats, onClose }: { game: Game; stats: EmpireStats[]; onClose: () => void }) {
  const rows = game.state.empires.map((e, i) => ({ e, s: stats[i] })).sort((a, b) => b.s.share - a.s.share)
  const unclaimed = game.state.territories.filter((t) => t.owner < 0).length
  return (
    <Modal title="MATCH STATISTICS" onClose={onClose} wide>
      <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-xs font-bold">
        <span className="muted">Time <b className="text-white">{clock(game.state.time)}</b></span>
        <span className="muted">Map <b className="text-white">{game.map.name}</b></span>
        <span className="muted">Difficulty <b className="text-white capitalize">{game.state.config.difficulty}</b></span>
        <span className="muted">Unclaimed <b className="text-white">{unclaimed}</b></span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-xs font-bold">
          <thead className="label muted">
            <tr><th className="py-2">#</th><th>Empire</th><th className="text-right">Land</th><th className="text-right">Pop</th><th className="text-right">Army</th><th className="text-right">Income</th><th className="text-right">Control</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.e.id} className={`border-t border-white/5 ${r.e.alive ? '' : 'opacity-40'} ${r.e.id === PLAYER_ID ? 'bg-white/5' : ''}`}>
                <td className="py-2 muted">{i + 1}</td>
                <td><span className="flex items-center gap-2"><i className="size-2.5 rounded-full" style={{ background: r.e.color }} />{r.e.name}{!r.e.alive && <Skull size={12} />}</span></td>
                <td className="text-right tabular-nums">{r.s.territories}</td>
                <td className="text-right tabular-nums">{fmt(r.s.pop)}</td>
                <td className="text-right tabular-nums">{fmt(r.e.army + r.s.garrison)}</td>
                <td className="text-right tabular-nums text-gold">+{r.s.income.toFixed(1)}</td>
                <td className="text-right tabular-nums">{(r.s.share * 100).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

export function EndModal({ game, stats, onMenu, onRematch, onWatch }: { game: Game; stats: EmpireStats[]; onMenu: () => void; onRematch: () => void; onWatch?: () => void }) {
  const { state } = game
  const won = state.over && state.winner === PLAYER_ID
  const winner = state.winner >= 0 ? state.empires[state.winner] : null
  return (
    <Modal title={won ? 'VICTORY' : 'DEFEAT'}>
      <div className="mb-5 flex items-center gap-4">
        <div className={`grid size-14 place-items-center rounded-full ${won ? 'bg-gold/20 text-gold' : 'bg-blood/20 text-red-300'}`}>{won ? <Trophy size={28} /> : <Flag size={28} />}</div>
        <p className="text-sm font-bold leading-snug">
          {won
            ? `You control ${(stats[PLAYER_ID].share * 100).toFixed(1)}% of the world after ${clock(state.time)}.`
            : state.over && winner
              ? <><Crown size={14} className="inline text-gold" /> {winner.name} won the world at {clock(state.time)}.</>
              : `Your last territory fell at ${clock(state.time)}.`}
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <button className="btn btn-gold py-3" onClick={onRematch}>Play again</button>
        {onWatch && <button className="btn" onClick={onWatch}>Keep watching</button>}
        <button className="btn" onClick={onMenu}><Home size={16} /> Main menu</button>
      </div>
    </Modal>
  )
}
