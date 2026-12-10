import { Eye, Home, Lock, Play, RotateCcw, Save, Settings, Trophy, Volume2, VolumeX, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { sound } from '../audio/sound'
import { ACHIEVEMENTS, unlocked } from '../game/achievements'
import type { Game } from '../game/game'
import { B, BUILDINGS, RANKS } from '../sim/balance'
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
        <p><b className="text-gold">The map.</b> Every pixel is a unit of land. Scroll to zoom down to single pixels, drag to pan, or click the minimap. Red arrows at the screen edge point at attacks on you that are out of view.</p>
        <p><b className="text-gold">Attacking.</b> Click land that isn't yours: troops march at once, and clicking again reinforces the front. Right-click (or long-press) anywhere to inspect instead. The Send slider sets how much of your army goes. Troops take land pixel by pixel from your border; more troops push faster. Enemy land costs far more than empty land, and both sides lose soldiers. The <b>×</b> on a front pill retreats the survivors.</p>
        <p><b className="text-gold">Boats.</b> Land you can't walk to is invaded by sea: click it and a troop boat sails from your nearest coast. You have 2 boats, plus 1 per Port.</p>
        <p><b className="text-gold">Army and economy.</b> Your population is your strength: troops are drawn from it, everyone else works and pays gold. The Army slider sets how much of it serves. A big army trains faster and hits harder but earns less. Hire mercenaries when you need troops right now.</p>
        <p><b className="text-gold">Diplomacy.</b> Inspect a rival and press Propose peace: a treaty stops all attacks both ways for {B.PACT_TIME} s. Countries at war elsewhere, or facing a bigger army, say yes more often; warlords rarely do. Rivals losing to you may beg for peace. You can break a treaty, but they won't forget it, and a strong warlord may break one with you.</p>
        <p><b className="text-gold">Missiles.</b> Build a Missile silo, then pick a weapon from the right of the dock (Q/E/R) and click a target anywhere. Strikes kill troops and buildings; atom and hydrogen bombs burn the land back to empty, radioactive ground. The target sees it coming: Air defence sites shoot down missiles aimed into their cover (blue rings while you aim), big warheads are harder to stop.</p>
        <p><b className="text-gold">Encirclement.</b> Surround a pocket of land with no coast and it surrenders to you all at once. Watch your own enclaves.</p>
        <p><b className="text-gold">Progress.</b> Objectives pay gold; growing your share of the world raises your rank ({RANKS.slice(1).map((r) => r.name).join(', ')}), each with a reward. Destroying a country hands you its treasury.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {BUILDING_TYPES.map((t) => (
            <div key={t} className="rounded-md border border-edge bg-panel2 p-3">
              <div className="text-sm font-black">{BUILDINGS[t].name} <span className="text-mute">[{BUILDINGS[t].key}]</span></div>
              <p className="mt-1 text-xs text-mute">{BUILDINGS[t].blurb}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-mute">Keys: {BUILDING_TYPES.map((t) => BUILDINGS[t].key).join('/')} place buildings · Q/E/R arm a missile · Esc cancel / menu · Space pause · 1–4 speed · Tab stats · +/− zoom · H find my country · M minimap.</p>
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
        <SettingsButton />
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
        <thead className="label muted"><tr><th className="py-1">Country</th><th>Land</th><th>Pop</th><th>Troops</th><th>Gold</th><th title="Cities / Factories / Ports / Posts / Silos">C/F/P/D/S</th></tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className={`border-t border-white/5 ${e.alive ? '' : 'opacity-40 line-through'} ${e.id === PLAYER_ID ? 'text-gold' : ''}`}>
              <td className="py-1"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: e.color }} />{e.name}</td>
              <td className="tabular-nums">{((e.pixels / game.world.landCount) * 100).toFixed(1)}%</td>
              <td className="tabular-nums">{fmt(e.pop)}</td>
              <td className="tabular-nums">{fmt(e.troops)}</td>
              <td className="tabular-nums">{e.id === PLAYER_ID ? fmt(e.gold) : '—'}</td>
              <td className="tabular-nums">{e.counts.city}/{e.counts.factory}/{e.counts.port}/{e.counts.post}/{e.counts.silo}</td>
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
  const p = game.player
  return (
    <Modal title={won ? 'VICTORY' : state.over ? 'DEFEAT' : 'ELIMINATED'}>
      <p className="mb-4 text-sm text-mute">
        {won ? 'You control the world.' : state.over ? `${winner} took over the world.` : 'Your country has been wiped out.'} Match lasted {clock(state.time)}.
      </p>
      <div className="mb-4 grid grid-cols-3 gap-1.5 text-center">
        {[
          ['Peak share', `${(p.peak * 100).toFixed(1)}%`],
          ['Rank', RANKS[p.rank].name],
          ['Countries destroyed', String(p.kills)],
          ['Objectives', String(state.goalsDone)],
          ['Trade gold', fmt(p.tradeGold)],
          ['Boat landings', String(p.landings)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-md bg-white/[0.04] px-1.5 py-1.5"><div className="truncate text-sm font-black tabular-nums">{v}</div><div className="label muted text-[0.52rem] leading-tight">{k}</div></div>
        ))}
      </div>
      <div className="flex flex-col gap-2.5">
        <button className="btn btn-gold py-3" onClick={onRematch}><RotateCcw size={16} /> New match</button>
        {onWatch && <button className="btn" onClick={onWatch}><Eye size={16} /> Keep watching</button>}
        <button className="btn" onClick={onMenu}><Home size={16} /> Main menu</button>
      </div>
    </Modal>
  )
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex justify-between text-xs font-bold"><span>{label}</span><span className="tabular-nums text-mute">{Math.round(value * 100)}%</span></span>
      <input type="range" min={0} max={100} value={Math.round(value * 100)} onChange={(e) => onChange(+e.target.value / 100)} />
    </label>
  )
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState(sound.settings)
  const set = (patch: Partial<typeof s>) => { sound.set(patch); setS({ ...sound.settings }) }
  return (
    <Modal title="SOUND" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <button className={`btn ${s.muted ? 'btn-red' : ''}`} onClick={() => set({ muted: !s.muted })}>{s.muted ? <VolumeX size={16} /> : <Volume2 size={16} />} {s.muted ? 'Sound off' : 'Sound on'}</button>
        <Slider label="Master" value={s.master} onChange={(v) => set({ master: v })} />
        <Slider label="Effects" value={s.sfx} onChange={(v) => { set({ sfx: v }); sound.play('coin') }} />
        <Slider label="Music" value={s.music} onChange={(v) => set({ music: v })} />
        <p className="text-[0.68rem] text-mute">Settings are saved on this device.</p>
      </div>
    </Modal>
  )
}

export function SettingsButton({ className = 'btn' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}><Settings size={16} /> Sound</button>
      {open && createPortal(<SettingsModal onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

export function AchievementsModal({ onClose }: { onClose: () => void }) {
  const have = unlocked()
  return (
    <Modal title="ACHIEVEMENTS" onClose={onClose} wide>
      <p className="mb-3 text-xs text-mute">{have.size} of {ACHIEVEMENTS.length} unlocked</p>
      {[...new Set(ACHIEVEMENTS.map((a) => a.cat))].map((cat) => {
        const list = ACHIEVEMENTS.filter((a) => a.cat === cat)
        return (
          <section key={cat} className="mb-4">
            <h3 className="label mb-2 flex justify-between"><span>{cat}</span><span className="muted tabular-nums">{list.filter((a) => have.has(a.id)).length}/{list.length}</span></h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {list.map((a) => {
                const on = have.has(a.id)
                return (
                  <div key={a.id} className={`flex items-center gap-3 rounded-md border p-2.5 ${on ? 'border-gold/50 bg-gold/10' : 'border-edge bg-panel2 opacity-60'}`}>
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${on ? 'bg-gold/20 text-gold' : 'bg-white/5 text-mute'}`}>{on ? <Trophy size={16} /> : <Lock size={14} />}</span>
                    <div><div className="text-sm font-black">{a.name}</div><div className="text-xs text-mute">{a.text}</div></div>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </Modal>
  )
}
