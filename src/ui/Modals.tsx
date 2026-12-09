import { Eye, Home, Play, RotateCcw, Save, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Game } from '../game/game'
import { BUILDINGS } from '../sim/balance'
import { PLAYER_ID } from '../sim/state'
import { BUILDING_TYPES } from '../sim/types'
import { clock, fmt } from './format'

function Modal({ title, onClose, children, wide }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-4" onClick={onClose}>
      <div className={`panel pop-in max-h-full w-full overflow-y-auto p-5 ${wide ? 'max-w-2xl' : 'max-w-sm'}`} style={{ touchAction: 'pan-y' }} onClick={(e) => e.stopPropagation()}>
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
  return (
    <Modal title="HOW TO PLAY" onClose={onClose} wide>
      <div className="flex flex-col gap-3 text-sm leading-relaxed">
        <p><b className="text-gold">Start.</b> When the match loads, click any free land to place your country, then press Start. Dozens of rival countries begin as small discs around the world.</p>
        <p><b className="text-gold">Goal.</b> Control 40% of all land, or be the last country standing.</p>
        <p><b className="text-gold">The map.</b> Every pixel is a unit of land. Scroll to zoom down to single pixels, drag to pan. Click a tile to see who owns it.</p>
        <p><b className="text-gold">Attacking.</b> Click land that isn't yours, set the % of troops to send, and press Attack (or double-click it). Your troops capture pixels one at a time from the border. More troops means faster expansion, but with diminishing returns. Fronts can only advance across land touching your territory; to cross water, build a Port.</p>
        <p><b className="text-gold">Economy.</b> Population makes troops and gold. Land and cities raise your population cap.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {BUILDING_TYPES.map((t) => (
            <div key={t} className="rounded-md border border-edge bg-panel2 p-3">
              <div className="text-sm font-black">{BUILDINGS[t].name} <span className="text-mute">[{BUILDINGS[t].key}]</span></div>
              <p className="mt-1 text-xs text-mute">{BUILDINGS[t].blurb}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-mute">Keys: C/F/P/D place buildings · Esc cancel / menu · Space pause · 1–4 speed · Tab stats · +/− zoom.</p>
      </div>
    </Modal>
  )
}

export function PauseMenu({ game, onResume, onQuit }: { game: Game; onResume: () => void; onQuit: () => void }) {
  return (
    <Modal title="PAUSED">
      <div className="flex flex-col gap-2.5">
        <button className="btn btn-gold py-3" onClick={onResume}><Play size={16} fill="currentColor" /> Resume</button>
        <button className="btn" onClick={() => game.say(game.save() ? 'Game saved' : 'Could not save (storage full?)', 'good')}><Save size={16} /> Save game</button>
        <button className="btn btn-red" onClick={() => { game.save(); onQuit() }}><Home size={16} /> Save &amp; quit</button>
      </div>
    </Modal>
  )
}

export function StatsModal({ game, onClose }: { game: Game; onClose: () => void }) {
  const rows = [...game.state.empires].sort((a, b) => b.pixels - a.pixels)
  return (
    <Modal title="WORLD STATS" onClose={onClose} wide>
      <table className="w-full text-left text-xs font-bold">
        <thead className="label muted"><tr><th className="py-1">Country</th><th>Land</th><th>Pop</th><th>Troops</th><th>Gold</th><th title="Cities / Factories / Ports / Posts">C/F/P/D</th></tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className={`border-t border-white/5 ${e.alive ? '' : 'opacity-40 line-through'} ${e.id === PLAYER_ID ? 'text-gold' : ''}`}>
              <td className="py-1"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: e.color }} />{e.name}</td>
              <td className="tabular-nums">{((e.pixels / game.world.landCount) * 100).toFixed(1)}%</td>
              <td className="tabular-nums">{fmt(e.pop)}</td>
              <td className="tabular-nums">{fmt(e.troops)}</td>
              <td className="tabular-nums">{e.id === PLAYER_ID ? fmt(e.gold) : '—'}</td>
              <td className="tabular-nums">{e.counts.city}/{e.counts.factory}/{e.counts.port}/{e.counts.post}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}

export function EndModal({ game, onMenu, onRematch, onWatch }: { game: Game; onMenu: () => void; onRematch: () => void; onWatch?: () => void }) {
  const { state } = game
  const won = state.over && state.winner === PLAYER_ID
  const winner = state.winner >= 0 ? state.empires[state.winner].name : null
  return (
    <Modal title={won ? 'VICTORY' : state.over ? 'DEFEAT' : 'ELIMINATED'}>
      <p className="mb-4 text-sm text-mute">
        {won ? 'You control the world.' : state.over ? `${winner} took over the world.` : 'Your country has been wiped out.'} Match lasted {clock(state.time)}.
      </p>
      <div className="flex flex-col gap-2.5">
        <button className="btn btn-gold py-3" onClick={onRematch}><RotateCcw size={16} /> New match</button>
        {onWatch && <button className="btn" onClick={onWatch}><Eye size={16} /> Keep watching</button>}
        <button className="btn" onClick={onMenu}><Home size={16} /> Main menu</button>
      </div>
    </Modal>
  )
}
