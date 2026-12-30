// Dev-only, run in the browser console: (await import('/scripts/bench-render.js')).default()
// Plays a fixed match to 300 s, then times 120 frames (one sim step each) at three zoom levels.
export default async function bench(frames = 120) {
  const { step } = await import('/src/sim/step.ts')
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.toLowerCase().includes(t))
  if (!window.__game) {
    btn('new match').click(); await wait(2500)
    btn('start match').click(); await wait(2500)
    window.__game.spawnAt(1149, 312); window.__game.begin()
  }
  const g = window.__game, v = window.__view, s = g.state
  g.paused = true
  cancelAnimationFrame(v.raf)
  while (s.time < 300 && !s.over) step(s, g.world)
  v.resize()
  const T = {}
  for (const n of ['syncPixels', 'collectFx', 'drawRails', 'drawCraters', 'drawShips', 'drawBoats', 'drawBuildings', 'drawLabels', 'computeLabels', 'drawAttacks', 'drawMissiles', 'draw', 'flush']) {
    if (!v[n]) continue
    const f = v[n].bind(v)
    T[n] = { t: 0, max: 0 }
    v[n] = (...a) => { const t = performance.now(); const r = f(...a); const d = performance.now() - t; T[n].t += d; T[n].max = Math.max(T[n].max, d); return r }
  }
  const out = { size: `${v.canvas.width}x${v.canvas.height}`, buildings: s.buildings.length }
  let clock = performance.now() + 5000
  for (const [name, k] of [['world', v.minK], ['mid', 2], ['close', 6]]) {
    v.focus(1149, 312, k)
    for (const x of Object.values(T)) { x.t = 0; x.max = 0 }
    let sim = 0, worst = 0
    const t0 = performance.now()
    for (let i = 0; i < frames; i++) {
      const a = performance.now(); step(s, g.world); const b = performance.now()
      sim += b - a; clock += 16.7
      v.syncPixels(clock); v.collectFx(clock); v.draw(clock)
      worst = Math.max(worst, performance.now() - b)
    }
    v.ctx.getImageData(0, 0, 1, 1) // waits for the queued canvas work
    out[name] = { renderPerFrame: +((performance.now() - t0 - sim) / frames).toFixed(2), worst: +worst.toFixed(1), sim: +(sim / frames).toFixed(2) }
    for (const [n, x] of Object.entries(T)) if (x.t / frames > 0.05) out[name][n] = `${(x.t / frames).toFixed(2)} max ${x.max.toFixed(1)}`
  }
  return out
}
