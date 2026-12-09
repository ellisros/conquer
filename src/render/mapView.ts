import { fbm, hash } from '../maps/noise'
import type { MapData } from '../maps/types'
import type { GameState } from '../sim/types'
import { fmt } from '../ui/format'

/** Everything the map needs to draw one frame. The game and the setup screen both implement this. */
export interface Scene {
  map: MapData
  state: GameState | null
  /** hex colour of the territory's owner, or null for unclaimed */
  ownerColor(tid: number): string | null
  selected: number
  hover: number
}

type RGB = [number, number, number]

const hexToRgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]

// Unclaimed land palette: grass, plains, highlands.
const BIOMES: RGB[] = [[150, 190, 96], [214, 194, 138], [196, 178, 140], [232, 226, 210]]
const OCEAN: RGB = [38, 92, 140]
const SHALLOW: RGB = [62, 124, 170]

interface Effect { x: number; y: number; color: string; t0: number }

export interface ViewHandlers {
  onHover?: (tid: number, clientX: number, clientY: number) => void
  onClick?: (tid: number, clientX: number, clientY: number, button: number) => void
}

export class MapView {
  scene: Scene
  handlers: ViewHandlers = {}
  /** slow automatic drift used for the main-menu backdrop */
  drift = false
  view = { x: 0, y: 0, k: 1 }

  private ctx: CanvasRenderingContext2D
  private off: HTMLCanvasElement
  private offCtx: CanvasRenderingContext2D
  private img: ImageData
  private hi: HTMLCanvasElement
  private hiCtx: CanvasRenderingContext2D
  private hiImg: ImageData
  private shade: Uint8Array
  private biome: Uint8Array
  private flags: Uint8Array
  private painted: (string | null)[]
  private hiState = { hover: -1, selected: -1 }
  private raf = 0
  private minK = 1
  private dpr = 1
  private cw = 1
  private ch = 1
  private effects: Effect[] = []
  private lastSeq = 0
  private pointers = new Map<number, { x: number; y: number }>()
  private dragMoved = 0
  private pinch = 0
  private ro: ResizeObserver
  private t0 = performance.now()
  private cleanup: (() => void)[] = []

  constructor(private canvas: HTMLCanvasElement, scene: Scene) {
    this.scene = scene
    const { w, h } = scene.map
    this.ctx = canvas.getContext('2d', { alpha: false })!
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
    this.off = mk(); this.offCtx = this.off.getContext('2d')!
    this.hi = mk(); this.hiCtx = this.hi.getContext('2d')!
    this.img = this.offCtx.createImageData(w, h)
    this.hiImg = this.hiCtx.createImageData(w, h)
    this.shade = new Uint8Array(w * h)
    this.biome = new Uint8Array(w * h)
    this.flags = new Uint8Array(w * h)
    this.painted = new Array(scene.map.territories.length).fill(undefined)
    this.prepare()

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    this.resize(true)
    this.bind()
    this.lastSeq = scene.state?.nextSeq ?? 0
    this.raf = requestAnimationFrame(this.frame)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.cleanup.forEach((f) => f())
  }

  setScene(scene: Scene) {
    if (scene.map !== this.scene.map) throw new Error('MapView scenes must share a map')
    this.scene = scene
    this.lastSeq = scene.state?.nextSeq ?? 0
    this.painted.fill(undefined as never)
  }

  /** Centre the camera on a territory (used when the match starts). */
  focus(tid: number, k?: number) {
    const t = this.scene.map.territories[tid]
    this.view.k = Math.max(this.minK, Math.min(k ?? this.minK * 2.2, 30))
    this.view.x = this.cw / 2 - t.cx * this.view.k
    this.view.y = this.ch / 2 - t.cy * this.view.k
    this.clamp()
  }

  // ---- static layers -------------------------------------------------------

  private prepare() {
    const { w, h, grid } = this.scene.map
    const water = new Int8Array(w * h).fill(-1)
    const queue: number[] = []
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x
      const v = grid[i]
      if (!v) continue
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1
      let f = 0
      if (!edge) {
        for (const j of [i - 1, i + 1, i - w, i + w]) {
          if (!grid[j]) f |= 2
          else if (grid[j] !== v) f |= 1
        }
      } else f |= 2
      this.flags[i] = f
      const m = fbm(x / 22, y / 22, 5, 4)
      const m2 = fbm(x / 9, y / 9, 9, 3)
      this.biome[i] = m > 0.62 ? (m2 > 0.55 ? 3 : 2) : m < 0.42 ? 0 : 1
      this.shade[i] = Math.round(((hash(x, y, 3) - 0.5) * 0.1 + 0.97 + (m2 - 0.5) * 0.12) * 100)
      if (f & 2) for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j >= 0 && j < grid.length && !grid[j] && water[j] < 0) { water[j] = 1; queue.push(j) }
      }
    }
    // Shallow-water halo around coasts (BFS, 3 cells).
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]
      if (water[i] >= 3) continue
      const x = i % w, y = (i / w) | 0
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const j = ny * w + nx
        if (!grid[j] && water[j] < 0) { water[j] = water[i] + 1; queue.push(j) }
      }
    }
    const d = this.img.data
    for (let i = 0; i < grid.length; i++) {
      if (grid[i]) continue
      const x = i % w, y = (i / w) | 0
      const n = (hash(x, y, 11) - 0.5) * 8
      const near = water[i] > 0 ? Math.max(0, 1 - (water[i] - 1) / 3) : 0
      d[i * 4] = OCEAN[0] + (SHALLOW[0] - OCEAN[0]) * near * 0.8 + n
      d[i * 4 + 1] = OCEAN[1] + (SHALLOW[1] - OCEAN[1]) * near * 0.8 + n
      d[i * 4 + 2] = OCEAN[2] + (SHALLOW[2] - OCEAN[2]) * near * 0.8 + n
      d[i * 4 + 3] = 255
    }
  }

  private paintTerritory(tid: number, color: string | null) {
    const d = this.img.data
    const rgb = color ? hexToRgb(color) : null
    for (const i of this.scene.map.cellsOf[tid]) {
      const s = this.shade[i] / 100
      const f = this.flags[i]
      const edge = f & 1 ? 0.62 : f & 2 ? 0.86 : 1
      const base = rgb ?? BIOMES[this.biome[i]]
      const m = (rgb ? s * 1.02 : s) * edge
      d[i * 4] = base[0] * m
      d[i * 4 + 1] = base[1] * m
      d[i * 4 + 2] = base[2] * m
      d[i * 4 + 3] = 255
    }
  }

  private syncOwners() {
    const s = this.scene
    const n = s.map.territories.length
    const changed: number[] = []
    for (let t = 0; t < n; t++) {
      const c = s.ownerColor(t)
      if (c !== this.painted[t]) { this.painted[t] = c; changed.push(t) }
    }
    if (!changed.length) return
    for (const t of changed) this.paintTerritory(t, this.painted[t])
    this.offCtx.putImageData(this.img, 0, 0)
  }

  private syncHighlight() {
    const { hover, selected } = this.scene
    if (hover === this.hiState.hover && selected === this.hiState.selected) return
    const d = this.hiImg.data
    const cellsOf = this.scene.map.cellsOf
    for (const t of [this.hiState.hover, this.hiState.selected]) {
      if (t < 0) continue
      for (const i of cellsOf[t]) d[i * 4 + 3] = 0
    }
    const paint = (t: number, r: number, g: number, b: number, a: number, edgeA: number) => {
      if (t < 0) return
      for (const i of cellsOf[t]) {
        const edge = this.flags[i] & 3
        d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b
        d[i * 4 + 3] = edge ? edgeA : a
      }
    }
    paint(hover, 255, 255, 255, 46, 150)
    paint(selected, 255, 214, 90, 40, 255)
    this.hiState = { hover, selected }
    this.hiCtx.putImageData(this.hiImg, 0, 0)
  }

  // ---- input ---------------------------------------------------------------

  private cellAt(clientX: number, clientY: number): number {
    const r = this.canvas.getBoundingClientRect()
    const { map } = this.scene
    const gx = (clientX - r.left - this.view.x) / this.view.k
    const gy = (clientY - r.top - this.view.y) / this.view.k
    const cx = Math.floor(gx), cy = Math.floor(gy)
    if (cx < 0 || cy < 0 || cx >= map.w || cy >= map.h) return -1
    const direct = map.grid[cy * map.w + cx]
    if (direct) return direct - 1
    // Forgiving pick for tiny islands when zoomed out.
    const rad = Math.min(3, Math.ceil(5 / this.view.k))
    let best = -1, bd = Infinity
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      const x = cx + dx, y = cy + dy
      if (x < 0 || y < 0 || x >= map.w || y >= map.h) continue
      const v = map.grid[y * map.w + x]
      const d = (x + 0.5 - gx) ** 2 + (y + 0.5 - gy) ** 2
      if (v && d < bd) { bd = d; best = v - 1 }
    }
    return best
  }

  private bind() {
    const c = this.canvas
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      c.addEventListener(type, fn as EventListener, opts)
      this.cleanup.push(() => c.removeEventListener(type, fn as EventListener))
    }
    on('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      this.dragMoved = 0
      this.pinch = this.pointers.size === 2 ? this.pinchDist() : 0
    })
    on('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId)
      if (!p) { this.handlers.onHover?.(this.cellAt(e.clientX, e.clientY), e.clientX, e.clientY); return }
      const dx = e.clientX - p.x, dy = e.clientY - p.y
      p.x = e.clientX; p.y = e.clientY
      this.dragMoved += Math.abs(dx) + Math.abs(dy)
      if (this.pointers.size === 2) {
        const d = this.pinchDist()
        if (this.pinch) {
          const [a, b] = [...this.pointers.values()]
          this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / this.pinch)
        }
        this.pinch = d
      } else if (this.dragMoved > 4) {
        this.view.x += dx; this.view.y += dy
        this.clamp()
        this.handlers.onHover?.(-1, e.clientX, e.clientY)
      }
    })
    const up = (e: PointerEvent) => {
      const had = this.pointers.delete(e.pointerId)
      this.pinch = 0
      if (had && this.dragMoved <= 6 && this.pointers.size === 0 && e.type === 'pointerup') {
        this.handlers.onClick?.(this.cellAt(e.clientX, e.clientY), e.clientX, e.clientY, e.button)
      }
    }
    on('pointerup', up)
    on('pointercancel', up)
    on('pointerleave', (e) => { if (!this.pointers.size) this.handlers.onHover?.(-1, e.clientX, e.clientY) })
    on('wheel', (e) => { e.preventDefault(); this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)) }, { passive: false })
    on('contextmenu', (e) => e.preventDefault())
  }

  private pinchDist() {
    const [a, b] = [...this.pointers.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  private zoomAt(clientX: number, clientY: number, factor: number) {
    const r = this.canvas.getBoundingClientRect()
    const px = clientX - r.left, py = clientY - r.top
    const k = Math.max(this.minK, Math.min(32, this.view.k * factor))
    const f = k / this.view.k
    this.view.x = px - (px - this.view.x) * f
    this.view.y = py - (py - this.view.y) * f
    this.view.k = k
    this.clamp()
  }

  zoomBy(factor: number) {
    const r = this.canvas.getBoundingClientRect()
    this.zoomAt(r.left + this.cw / 2, r.top + this.ch / 2, factor)
  }

  resetView() {
    this.view.k = this.minK
    this.clamp()
  }

  private clamp() {
    const { w, h } = this.scene.map
    const { k } = this.view
    const mw = w * k, mh = h * k
    this.view.x = mw <= this.cw ? (this.cw - mw) / 2 : Math.min(0, Math.max(this.cw - mw, this.view.x))
    this.view.y = mh <= this.ch ? (this.ch - mh) / 2 : Math.min(0, Math.max(this.ch - mh, this.view.y))
  }

  private resize(initial = false) {
    const r = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.cw = Math.max(1, r.width); this.ch = Math.max(1, r.height)
    this.canvas.width = Math.round(this.cw * this.dpr)
    this.canvas.height = Math.round(this.ch * this.dpr)
    const { w, h } = this.scene.map
    const prevMin = this.minK
    this.minK = Math.min(this.cw / w, this.ch / h)
    if (initial || Math.abs(this.view.k - prevMin) < 1e-6) this.view.k = this.minK
    this.view.k = Math.max(this.view.k, this.minK)
    this.clamp()
  }

  // ---- drawing -------------------------------------------------------------

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame)
    if (this.drift) {
      const t = (now - this.t0) / 1000
      this.view.k = this.minK * 1.9
      const { w, h } = this.scene.map
      this.view.x = -((Math.sin(t * 0.05) * 0.3 + 0.5) * (w * this.view.k - this.cw))
      this.view.y = -((Math.cos(t * 0.04) * 0.25 + 0.4) * (h * this.view.k - this.ch))
      this.clamp()
    }
    this.syncOwners()
    this.syncHighlight()
    this.collectEffects(now)
    this.draw(now)
  }

  private collectEffects(now: number) {
    const st = this.scene.state
    if (!st) return
    for (const e of st.events) {
      if (e.seq < this.lastSeq) continue
      if (e.kind === 'conquer') {
        const t = this.scene.map.territories[e.territory]
        this.effects.push({ x: t.cx, y: t.cy, color: st.empires[e.a].color, t0: now })
      }
    }
    this.lastSeq = st.nextSeq
    this.effects = this.effects.filter((f) => now - f.t0 < 1400)
  }

  private draw(now: number) {
    const { ctx, view } = this
    const { map, state } = this.scene
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.fillStyle = '#0b1623'
    ctx.fillRect(0, 0, this.cw, this.ch)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(this.off, view.x, view.y, map.w * view.k, map.h * view.k)
    ctx.drawImage(this.hi, view.x, view.y, map.w * view.k, map.h * view.k)

    this.drawLabels()
    if (state) {
      this.drawInvasions(now)
      this.drawEffects(now)
    }
  }

  private drawLabels() {
    if (this.drift) return
    const { ctx, view } = this
    const { map, state } = this.scene
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    for (const t of map.territories) {
      const sx = view.x + t.cx * view.k, sy = view.y + t.cy * view.k
      if (sx < -80 || sy < -40 || sx > this.cw + 80 || sy > this.ch + 40) continue
      const width = t.labelW * view.k * 0.92
      const size = Math.min(19, width / (t.name.length * 0.6), 13 + view.k * 0.4)
      if (size < 6.5) continue
      const owned = state?.territories[t.id]
      ctx.font = `700 ${size}px "Montserrat Variable", sans-serif`
      ctx.lineWidth = Math.max(2, size / 4)
      ctx.strokeStyle = 'rgba(8,12,20,0.85)'
      ctx.fillStyle = '#fff'
      const hasNum = !!owned && size >= 8
      const y = hasNum ? sy - size * 0.55 : sy
      ctx.strokeText(t.name, sx, y)
      ctx.fillText(t.name, sx, y)
      if (hasNum && owned) {
        ctx.font = `700 ${size * 0.88}px "Montserrat Variable", sans-serif`
        const txt = fmt(owned.garrison)
        ctx.strokeText(txt, sx, sy + size * 0.5)
        ctx.fillStyle = owned.owner < 0 ? '#d8d3c0' : '#ffe08a'
        ctx.fillText(txt, sx, sy + size * 0.5)
        // City (gold) and fortification (steel) pips.
        const pip = Math.max(2, size * 0.3)
        const total = owned.cities + owned.fort
        let px = sx - (total * (pip + 1.5)) / 2
        const py = sy + size * 1.15
        for (let i = 0; i < owned.cities; i++, px += pip + 1.5) { ctx.fillStyle = '#ffd24d'; ctx.strokeRect(px, py, pip, pip); ctx.fillRect(px, py, pip, pip) }
        for (let i = 0; i < owned.fort; i++, px += pip + 1.5) { ctx.fillStyle = '#8fb4ff'; ctx.strokeRect(px, py, pip, pip); ctx.fillRect(px, py, pip, pip) }
      }
    }
  }

  private drawInvasions(now: number) {
    const { ctx, view } = this
    const { map, state } = this.scene
    if (!state) return
    const phase = (now / 40) % 24
    for (const inv of state.invasions) {
      const a = map.territories[inv.from], b = map.territories[inv.target]
      const col = state.empires[inv.attacker].color
      const ax = view.x + a.cx * view.k, ay = view.y + a.cy * view.k
      const bx = view.x + b.cx * view.k, by = view.y + b.cy * view.k
      const mx = (ax + bx) / 2, my = (ay + by) / 2 - Math.hypot(bx - ax, by - ay) * 0.12
      const mine = state.empires[inv.attacker].isPlayer
      ctx.save()
      ctx.lineCap = 'round'
      ctx.strokeStyle = 'rgba(0,0,0,0.55)'
      ctx.lineWidth = mine ? 7 : 5
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke()
      ctx.strokeStyle = col
      ctx.lineWidth = mine ? 4 : 2.5
      ctx.setLineDash(inv.sea ? [3, 8] : [10, 7])
      ctx.lineDashOffset = -phase
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke()
      ctx.setLineDash([])
      // Arrow head
      const ang = Math.atan2(by - my, bx - mx)
      ctx.fillStyle = col
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(bx, by)
      ctx.lineTo(bx - Math.cos(ang - 0.45) * 15, by - Math.sin(ang - 0.45) * 15)
      ctx.lineTo(bx - Math.cos(ang + 0.45) * 15, by - Math.sin(ang + 0.45) * 15)
      ctx.closePath(); ctx.stroke(); ctx.fill()
      // Pulse at the target and a progress bar.
      const pulse = (now % 900) / 900
      ctx.globalAlpha = 1 - pulse
      ctx.lineWidth = 3
      ctx.strokeStyle = col
      ctx.beginPath(); ctx.arc(bx, by, 8 + pulse * 26, 0, Math.PI * 2); ctx.stroke()
      ctx.globalAlpha = 1
      const t = state.territories[inv.target]
      const prog = Math.max(0, Math.min(1, 1 - t.garrison / Math.max(1, inv.defStart)))
      const bw = 54
      ctx.fillStyle = 'rgba(8,12,20,0.85)'
      ctx.fillRect(bx - bw / 2 - 2, by + 14, bw + 4, 12)
      ctx.fillStyle = col
      ctx.fillRect(bx - bw / 2, by + 16, bw * prog, 8)
      ctx.font = '700 11px "Montserrat Variable", sans-serif'
      ctx.textAlign = 'center'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(8,12,20,0.9)'
      ctx.fillStyle = '#fff'
      const txt = fmt(inv.troops)
      ctx.strokeText(txt, mx, my - 8); ctx.fillText(txt, mx, my - 8)
      ctx.restore()
    }
  }

  private drawEffects(now: number) {
    const { ctx, view } = this
    for (const f of this.effects) {
      const p = (now - f.t0) / 1400
      const x = view.x + f.x * view.k, y = view.y + f.y * view.k
      ctx.save()
      ctx.globalAlpha = 1 - p
      ctx.strokeStyle = f.color
      ctx.lineWidth = 5 * (1 - p) + 1
      ctx.beginPath(); ctx.arc(x, y, 10 + p * 90, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#fff'
      ctx.globalAlpha = Math.max(0, 0.7 - p * 2)
      ctx.beginPath(); ctx.arc(x, y, 10 + p * 40, 0, Math.PI * 2); ctx.fill()
      ctx.restore()
    }
  }
}
