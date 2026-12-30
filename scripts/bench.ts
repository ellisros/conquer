/** Headless benchmark: `npm run bench [aiCount] [seconds]`. The hash changes only if gameplay does. */
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { buildFromRaw } from '../src/world/world'
import { startAttack } from '../src/sim/attacks'
import { createGame, spawnPlayer } from '../src/sim/state'
import { step } from '../src/sim/step'

const aiCount = +(process.argv[2] ?? 120), secs = +(process.argv[3] ?? 400)
const w = buildFromRaw(JSON.parse(readFileSync('src/data/worlds/earth.json', 'utf8')))
const s = createGame(w, { worldId: 'earth', seed: 11, startX: 0, startY: 0, playerName: 'You', aiCount, difficulty: 'normal', speed: 1 })
spawnPlayer(s, w, 1149, 312)
const times: number[] = []
const t0 = performance.now()
for (let t = 1; t <= secs * 10 && !s.over; t++) {
  const a = performance.now()
  step(s, w)
  times.push(performance.now() - a)
  s.changed.length = 0; s.fx.length = 0 // the renderer drains these
  if (t % 20 === 0 && s.empires[0].alive && !s.attacks.some((x) => x.attacker === 0)) startAttack(s, w, 0, -1, s.empires[0].troops * 0.5)
}
const total = performance.now() - t0
times.sort((a, b) => a - b)
const q = (f: number) => times[Math.min(times.length - 1, Math.floor(times.length * f))].toFixed(2)
const hash = createHash('sha1').update(s.owner).update(JSON.stringify(s.empires.map((e) => [e.pixels, e.gold, e.troops]))).digest('hex').slice(0, 12)
console.log(`${aiCount} AIs, ${s.time.toFixed(0)} s game time in ${total.toFixed(0)} ms (${(s.time * 1000 / total).toFixed(0)}x real time)`)
console.log(`step ms: mean ${(total / times.length).toFixed(3)} p50 ${q(0.5)} p99 ${q(0.99)} max ${q(1)} | alive ${s.empires.filter((e) => e.alive).length} attacks ${s.attacks.length} buildings ${s.buildings.length} rails ${s.rails.length} | hash ${hash}`)
