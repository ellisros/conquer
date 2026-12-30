import { useState } from 'react'
import type { Game } from '../game/game'
import { B } from '../sim/balance'
import { PLAYER_ID } from '../sim/state'
import { clock } from './format'

const W = 560, H = 170, R = 110, BOTTOM = 18

/** Land share over time: you and the five biggest countries ever, in their map colours. */
export function History({ game }: { game: Game }) {
  const { history, empires } = game.state
  const [at, setAt] = useState<number | null>(null)
  const n = Math.max(0, ...history.map((h) => h?.length ?? 0))
  if (n < 2) return <p className="mb-3 text-xs text-mute">The land graph starts after {B.HISTORY_EVERY * 2} seconds of play.</p>
  const peak = (id: number) => Math.max(0, ...(history[id] ?? []))
  const ids = [PLAYER_ID, ...empires.map((e) => e.id).filter((id) => id !== PLAYER_ID).sort((a, b) => peak(b) - peak(a)).slice(0, 5)]
  const land = game.world.landCount
  const top = Math.max(0.01, ...ids.map((id) => peak(id) / land)) * 1.08
  const x = (i: number) => (i / (n - 1)) * (W - R), y = (v: number) => (H - BOTTOM) * (1 - v / land / top)
  // Names sit at the line ends, pushed apart so none overlap.
  const ends = ids.map((id) => ({ id, y: y(history[id]?.[n - 1] ?? 0) })).sort((a, b) => a.y - b.y)
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 12)
  const over = ends.length ? ends[ends.length - 1].y - (H - 4) : 0
  if (over > 0) for (let i = ends.length - 1; i >= 0; i--) ends[i].y = Math.min(ends[i].y, H - 4 - (ends.length - 1 - i) * 12)
  const i = at === null ? null : Math.max(0, Math.min(n - 1, at))
  return (
    <figure className="relative mb-4">
      <figcaption className="label muted mb-1.5">Share of the world over time</figcaption>
      <svg viewBox={`0 -12 ${W} ${H + 12}`} className="w-full" role="img" aria-label="Land share of the largest countries over the match; exact current values are in the table below"
        onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.round((((e.clientX - b.left) / b.width) * W / (W - R)) * (n - 1))) }} onPointerLeave={() => setAt(null)}>
        <rect width={W} height={H} fill="transparent" />
        {[0, 0.5, 1].map((f) => <g key={f}><line x1={0} x2={W - R} y1={(H - BOTTOM) * f} y2={(H - BOTTOM) * f} stroke="rgba(255,255,255,.1)" /><text x={2} y={(H - BOTTOM) * f - 3} fontSize={9} fontWeight={700} fill="#8b90a3">{(top * (1 - f) * 100).toFixed(1)}%</text></g>)}
        <text x={0} y={H - 5} fontSize={9} fontWeight={700} fill="#8b90a3">0:00</text>
        <text x={W - R} y={H - 5} fontSize={9} fontWeight={700} fill="#8b90a3" textAnchor="end">{clock((n - 1) * B.HISTORY_EVERY)}</text>
        {[...ids].reverse().map((id) => <polyline key={id} points={(history[id] ?? []).map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} fill="none" stroke={empires[id].color} strokeWidth={id === PLAYER_ID ? 3 : 2} strokeLinejoin="round" />)}
        {ends.map((e) => <g key={e.id}><rect x={W - R + 7} y={e.y - 4} width={7} height={7} rx={1.5} fill={empires[e.id].color} /><text x={W - R + 18} y={e.y + 3} fontSize={9.5} fontWeight={800} fill={e.id === PLAYER_ID ? '#fff' : '#c4c8d6'}>{empires[e.id].name.slice(0, 16)}</text></g>)}
        {i !== null && <line x1={x(i)} x2={x(i)} y1={0} y2={H - BOTTOM} stroke="rgba(255,255,255,.4)" />}
      </svg>
      {i !== null && (
        <div className="pointer-events-none absolute top-6 z-10 rounded-md border border-white/10 bg-[#15161d] px-2 py-1.5 text-[0.66rem] font-bold shadow-xl" style={i < n / 2 ? { left: `${(x(i) / W) * 100 + 2}%` } : { right: `${100 - (x(i) / W) * 100 + 2}%` }}>
          <div className="mb-0.5 text-mute">{clock(i * B.HISTORY_EVERY)}</div>
          {[...ids].sort((a, b) => (history[b]?.[i] ?? 0) - (history[a]?.[i] ?? 0)).map((id) => <div key={id} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: empires[id].color }} /><span className="flex-1">{empires[id].name}</span><span className="tabular-nums">{(((history[id]?.[i] ?? 0) / land) * 100).toFixed(1)}%</span></div>)}
        </div>
      )}
    </figure>
  )
}
