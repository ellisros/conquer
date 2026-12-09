import { B } from '../sim/balance'
import type { Building, BuildingType, GameState } from '../sim/types'
import { fmt } from '../ui/format'
import type { World } from '../world/types'
import { terrainOf } from './terrain'

/** Everything the view needs to draw a frame. The match and the setup screen both provide one. */
export interface Scene {
  world: World
  state: GameState | null
  playerId: number
  selectedBuilding: number
  /** empire drawn brighter (selected country) */
  highlightEmpire: number
  placing: { type: BuildingType; x: number; y: number; ok: boolean } | null
  /** attack target marker, or the chosen capital in setup */
  focus: { x: number; y: number } | null
}

export interface ViewHandlers {
  onHover?: (x: number, y: number, clientX: number, clientY: number) => void
  onClick?: (x: number, y: number, clientX: number, clientY: number, button: number) => void
  onDoubleClick?: (x: number, y: number) => void
}

const TILE = 64
const FLASH = 0.35
const FONT = '"Montserrat Variable", sans-serif'

const hexToRgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]

interface Shot { x0: number; y0: number; x1: number; y1: number; t0: number; color: string }
interface Boom { x: number; y: number; t0: number; sparks: [number, number][] }

export class PixelView {
  scene: Scene
  handlers: ViewHandlers = {}
  /** slow automatic drift for the main-menu backdrop */
  drift = false
  view = { x: 0, y: 0, k: 1 }

  private ctx: CanvasRenderingContext2D
  private off: HTMLCanvasElement
  private offCtx: CanvasRenderingContext2D
  private img: ImageData
  private px: Uint32Array
  private base: Uint32Array
  private shade: Uint8Array
  private flashT: Float32Array
  private flashQ: { i: number; t: number }[] = []
  private flashHead = 0
  private dirty: Uint8Array
  private tilesX: number
  private pal: [number, number, number][] = []
  private lit = -1
  private raf = 0
  private minK = 1
  private targetK = 1
  private anchor = { x: 0, y: 0 }
  private dpr = 1
  private cw = 1
  private ch = 1
  private t0 = performance.now()
  private ro: ResizeObserver
  private cleanup: (() => void)[] = []
  private pointers = new Map<number, { x: number; y: number }>()
  private moved = 0
  private pinch = 0
  private lastClick = { t: 0, x: 0, y: 0 }
  private shots: Shot[] = []
  private booms: Boom[] = []
  private seenBuildings = new Map<number, number>()
  private seeded = false
  private anchors = new Map<number, { x: number; y: number; t: number }>()
  private pendingPaint = false
  private fronts = new Map<number, { x: number; y: number; r: number }>()
  private floaters: { x: number; y: number; t0: number; text: string; color: string }[] = []

  constructor(private canvas: HTMLCanvasElement, scene: Scene) {
    this.scene = scene
    const { w, h } = scene.world
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.off = document.createElement('canvas')
    this.off.width = w; this.off.height = h
    this.offCtx = this.off.getContext('2d')!
    this.img = this.offCtx.createImageData(w, h)
    this.px = new Uint32Array(this.img.data.buffer)
    const t = terrainOf(scene.world)
    this.base = t.base; this.shade = t.shade
    this.flashT = new Float32Array(w * h)
    this.tilesX = Math.ceil(w / TILE)
    this.dirty = new Uint8Array(this.tilesX * Math.ceil(h / TILE))
    this.px.set(this.base)
    this.offCtx.putImageData(this.img, 0, 0)
    this.pendingPaint = true

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    this.resize(true)
    this.bind()
    this.raf = requestAnimationFrame(this.frame)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.cleanup.forEach((f) => f())
  }

  setScene(scene: Scene) {
    this.scene = scene
    this.pendingPaint = true
  }

  // ---- camera --------------------------------------------------------------

  focus(x: number, y: number, k?: number) {
    this.targetK = this.view.k = Math.max(this.minK, Math.min(k ?? this.minK * 3, 40))
    this.view.x = this.cw / 2 - x * this.view.k
    this.view.y = this.ch / 2 - y * this.view.k
    this.clamp()
  }

  zoomBy(f: number) { this.setZoom(this.cw / 2, this.ch / 2, this.targetK * f) }

  resetView() { this.setZoom(this.cw / 2, this.ch / 2, this.minK) }

  /** Smooth zoom toward a screen anchor (eased each frame). */
  private setZoom(sx: number, sy: number, k: number) {
    this.targetK = Math.max(this.minK, Math.min(40, k))
    this.anchor = { x: sx, y: sy }
  }

  private clamp() {
    const { w, h } = this.scene.world
    const { k } = this.view
    const mw = w * k, mh = h * k
    this.view.x = mw <= this.cw ? (this.cw - mw) / 2 : Math.min(40, Math.max(this.cw - mw - 40, this.view.x))
    this.view.y = mh <= this.ch ? (this.ch - mh) / 2 : Math.min(40, Math.max(this.ch - mh - 40, this.view.y))
  }

  private resize(initial = false) {
    const r = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.cw = Math.max(1, r.width); this.ch = Math.max(1, r.height)
    this.canvas.width = Math.round(this.cw * this.dpr)
    this.canvas.height = Math.round(this.ch * this.dpr)
    const { w, h } = this.scene.world
    const prev = this.minK
    this.minK = Math.min(this.cw / w, this.ch / h)
    if (initial || Math.abs(this.view.k - prev) < 1e-6) this.view.k = this.targetK = this.minK
    this.view.k = Math.max(this.view.k, this.minK)
    this.targetK = Math.max(this.targetK, this.minK)
    this.clamp()
  }

  private worldAt(clientX: number, clientY: number): [number, number] {
    const r = this.canvas.getBoundingClientRect()
    const x = Math.floor((clientX - r.left - this.view.x) / this.view.k)
    const y = Math.floor((clientY - r.top - this.view.y) / this.view.k)
    const { w, h } = this.scene.world
    return x < 0 || y < 0 || x >= w || y >= h ? [-1, -1] : [x, y]
  }

  // ---- input ---------------------------------------------------------------

  private bind() {
    const c = this.canvas
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      c.addEventListener(type, fn as EventListener, opts)
      this.cleanup.push(() => c.removeEventListener(type, fn as EventListener))
    }
    on('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      this.moved = 0
      this.pinch = this.pointers.size === 2 ? this.pinchDist() : 0
    })
    on('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId)
      if (!p) { const [x, y] = this.worldAt(e.clientX, e.clientY); this.handlers.onHover?.(x, y, e.clientX, e.clientY); return }
      const dx = e.clientX - p.x, dy = e.clientY - p.y
      p.x = e.clientX; p.y = e.clientY
      this.moved += Math.abs(dx) + Math.abs(dy)
      if (this.pointers.size === 2) {
        const d = this.pinchDist()
        const [a, b] = [...this.pointers.values()]
        const r = c.getBoundingClientRect()
        if (this.pinch) this.zoomNow((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / this.pinch)
        this.pinch = d
      } else if (this.moved > 5) {
        this.view.x += dx; this.view.y += dy
        this.clamp()
        this.handlers.onHover?.(-1, -1, e.clientX, e.clientY)
      }
    })
    const up = (e: PointerEvent) => {
      const had = this.pointers.delete(e.pointerId)
      this.pinch = 0
      if (!had || this.moved > 6 || this.pointers.size || e.type !== 'pointerup') return
      const [x, y] = this.worldAt(e.clientX, e.clientY)
      const now = performance.now()
      if (now - this.lastClick.t < 350 && Math.hypot(e.clientX - this.lastClick.x, e.clientY - this.lastClick.y) < 10) {
        this.handlers.onDoubleClick?.(x, y)
        this.lastClick.t = 0
      } else this.lastClick = { t: now, x: e.clientX, y: e.clientY }
      this.handlers.onClick?.(x, y, e.clientX, e.clientY, e.button)
    }
    on('pointerup', up)
    on('pointercancel', up)
    on('pointerleave', (e) => { if (!this.pointers.size) this.handlers.onHover?.(-1, -1, e.clientX, e.clientY) })
    on('wheel', (e) => {
      e.preventDefault()
      const r = c.getBoundingClientRect()
      this.setZoom(e.clientX - r.left, e.clientY - r.top, this.targetK * Math.exp(-e.deltaY * 0.0016))
    }, { passive: false })
    on('contextmenu', (e) => e.preventDefault())
  }

  private pinchDist() {
    const [a, b] = [...this.pointers.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  private zoomNow(px: number, py: number, f: number) {
    const k = Math.max(this.minK, Math.min(40, this.view.k * f))
    const r = k / this.view.k
    this.view.x = px - (px - this.view.x) * r
    this.view.y = py - (py - this.view.y) * r
    this.view.k = this.targetK = k
    this.clamp()
  }

  // ---- pixels --------------------------------------------------------------

  private rebuildPalette() {
    const st = this.scene.state
    this.pal = [[0, 0, 0]]
    if (st) for (const e of st.empires) this.pal.push(hexToRgb(e.color))
  }

  private paintPixel(i: number, now: number) {
    const st = this.scene.state
    const { w, h, land } = this.scene.world
    const v = st ? st.owner[i] : 0
    let out = this.base[i]
    if (v) {
      const x = i % w, y = (i / w) | 0
      let edge = 1
      const check = (j: number) => {
        const o = st!.owner[j]
        if (o === v) return
        edge = Math.min(edge, o ? 0.5 : land[j] ? 0.8 : 0.9)
      }
      if (x > 0) check(i - 1); else edge = Math.min(edge, 0.9)
      if (x < w - 1) check(i + 1); else edge = Math.min(edge, 0.9)
      if (y > 0) check(i - w); else edge = Math.min(edge, 0.9)
      if (y < h - 1) check(i + w); else edge = Math.min(edge, 0.9)
      const c = this.pal[v]
      let m = (0.9 + this.shade[i] * 0.0004) * edge
      let r = c[0], g = c[1], b = c[2]
      if (v - 1 === this.lit) { r += (255 - r) * 0.28; g += (255 - g) * 0.28; b += (255 - b) * 0.28 }
      const f = now - this.flashT[i]
      if (f < FLASH && this.flashT[i] > 0) {
        const t = 0.65 * (1 - f / FLASH)
        r += (255 - r) * t; g += (255 - g) * t; b += (255 - b) * t
        m = Math.max(m, 0.95)
      }
      r = Math.min(255, r * m); g = Math.min(255, g * m); b = Math.min(255, b * m)
      out = (255 << 24) | (b << 16) | (g << 8) | r
    }
    this.px[i] = out
    const { w: ww } = this.scene.world
    this.dirty[((i / ww / TILE) | 0) * this.tilesX + (((i % ww) / TILE) | 0)] = 1
  }

  private paintAround(i: number, now: number) {
    const { w, h } = this.scene.world
    const x = i % w, y = (i / w) | 0
    this.paintPixel(i, now)
    if (x > 0) this.paintPixel(i - 1, now)
    if (x < w - 1) this.paintPixel(i + 1, now)
    if (y > 0) this.paintPixel(i - w, now)
    if (y < h - 1) this.paintPixel(i + w, now)
  }

  private paintAll(now: number) {
    this.rebuildPalette()
    const n = this.scene.world.w * this.scene.world.h
    for (let i = 0; i < n; i++) this.paintPixel(i, now)
  }

  private syncPixels(nowMs: number) {
    const st = this.scene.state
    const now = nowMs / 1000
    if (this.pendingPaint || (st && st.fullRepaint)) {
      this.paintAll(now)
      this.pendingPaint = false
      if (st) { st.fullRepaint = false; st.changed.length = 0 }
    } else if (st && st.changed.length) {
      const flash = st.changed.length < 20000
      for (const p of st.changed) {
        if (flash) { this.flashT[p] = now; this.flashQ.push({ i: p, t: now }) }
        this.paintAround(p, now)
      }
      st.changed.length = 0
    }
    if (st && st.empires.length + 1 !== this.pal.length) this.rebuildPalette()
    const want = this.scene.highlightEmpire
    if (want !== this.lit) {
      const old = this.lit
      this.lit = want
      if (st) for (let i = 0; i < st.owner.length; i++) { const o = st.owner[i] - 1; if (o === old || o === want) this.paintPixel(i, now) }
    }
    // Expire capture flashes back to plain ownership colour.
    while (this.flashHead < this.flashQ.length && now - this.flashQ[this.flashHead].t >= FLASH) {
      this.paintPixel(this.flashQ[this.flashHead++].i, now)
    }
    if (this.flashHead > 50000) { this.flashQ = this.flashQ.slice(this.flashHead); this.flashHead = 0 }
    this.flush()
  }

  private flush() {
    const { w, h } = this.scene.world
    const ty = Math.ceil(h / TILE)
    for (let t = 0; t < this.dirty.length; t++) {
      if (!this.dirty[t]) continue
      this.dirty[t] = 0
      const x = (t % this.tilesX) * TILE, y = ((t / this.tilesX) | 0) * TILE
      this.offCtx.putImageData(this.img, 0, 0, x, y, Math.min(TILE, w - x), Math.min(TILE, h - y))
    }
    void ty
  }

  // ---- frame ---------------------------------------------------------------

  private frame = (nowMs: number) => {
    this.raf = requestAnimationFrame(this.frame)
    if (this.drift) {
      const t = (nowMs - this.t0) / 1000
      const { w, h } = this.scene.world
      this.view.k = this.targetK = this.minK * 2.4
      this.view.x = -((Math.sin(t * 0.04) * 0.4 + 0.5) * (w * this.view.k - this.cw))
      this.view.y = -((Math.cos(t * 0.03) * 0.3 + 0.45) * (h * this.view.k - this.ch))
      this.clamp()
    } else if (Math.abs(this.targetK - this.view.k) > 1e-4) {
      const k = this.view.k + (this.targetK - this.view.k) * 0.22
      const r = k / this.view.k
      this.view.x = this.anchor.x - (this.anchor.x - this.view.x) * r
      this.view.y = this.anchor.y - (this.anchor.y - this.view.y) * r
      this.view.k = Math.abs(this.targetK - k) < 1e-3 ? this.targetK : k
      this.clamp()
    }
    this.syncPixels(nowMs)
    this.collectFx(nowMs)
    this.draw(nowMs)
  }

  private collectFx(now: number) {
    const st = this.scene.state
    if (!st) return
    for (const f of st.fx) {
      if (f.k === 'shot' && this.shots.length < 160) this.shots.push({ x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1, t0: now, color: st.empires[f.c].color })
      else if (f.k === 'gold' && (f.c === this.scene.playerId || f.p === this.scene.playerId) && this.floaters.length < 40) this.floaters.push({ x: f.x, y: f.y, t0: now, text: `+${f.n} gold`, color: '#f2c14e' })
    }
    st.fx.length = 0
  }

  private draw(now: number) {
    const { ctx, view } = this
    const { world, state } = this.scene
    const k = view.k
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.fillStyle = '#0a1420'
    ctx.fillRect(0, 0, this.cw, this.ch)
    ctx.imageSmoothingEnabled = k < 1
    ctx.imageSmoothingQuality = 'medium'
    const sx = Math.max(0, Math.floor(-view.x / k)), sy = Math.max(0, Math.floor(-view.y / k))
    const ex = Math.min(world.w, Math.ceil((this.cw - view.x) / k)), ey = Math.min(world.h, Math.ceil((this.ch - view.y) / k))
    if (ex > sx && ey > sy) ctx.drawImage(this.off, sx, sy, ex - sx, ey - sy, view.x + sx * k, view.y + sy * k, (ex - sx) * k, (ey - sy) * k)

    if (!state) { this.drawFocus(now); return }
    if (!this.seeded) { for (const b of state.buildings) this.seenBuildings.set(b.id, -1e9); this.seeded = true }

    ctx.save()
    ctx.translate(view.x, view.y)
    ctx.scale(k, k)
    this.drawRails(state, now)
    this.drawPostRadius(state)
    ctx.restore()

    this.drawShips(state)
    this.drawBuildings(state, now)
    this.drawLabels(state, now)
    this.drawAttacks(state, now)
    this.drawVfx(now)
    this.drawFloaters(now)
    this.drawGhost()
    this.drawFocus(now)
  }

  private drawFocus(now: number) {
    const f = this.scene.focus
    if (!f) return
    const { ctx, view } = this
    const x = view.x + (f.x + 0.5) * view.k, y = view.y + (f.y + 0.5) * view.k
    const p = (now % 1100) / 1100
    ctx.save()
    ctx.strokeStyle = '#ffd24d'
    ctx.lineWidth = 2.5
    ctx.globalAlpha = 1 - p
    ctx.beginPath(); ctx.arc(x, y, 6 + p * 22, 0, Math.PI * 2); ctx.stroke()
    ctx.globalAlpha = 1
    ctx.fillStyle = '#ffd24d'
    ctx.strokeStyle = 'rgba(0,0,0,0.7)'
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.stroke(); ctx.fill()
    ctx.restore()
  }

  // ---- infrastructure ------------------------------------------------------

  private drawRails(st: GameState, _now: number) {
    const { ctx } = this
    const k = this.view.k
    if (k < 0.5) return
    const lw = Math.max(0.5, 1.5 / k)
    ctx.lineJoin = 'round'
    for (const r of st.rails) {
      const frac = Math.max(0, Math.min(1, (st.time - r.t0) / r.dur))
      const goal = r.len * frac
      ctx.beginPath()
      ctx.moveTo(r.pts[0], r.pts[1])
      let d = 0, hx = r.pts[0], hy = r.pts[1]
      for (let i = 2; i < r.pts.length; i += 2) {
        const seg = Math.hypot(r.pts[i] - r.pts[i - 2], r.pts[i + 1] - r.pts[i - 1])
        if (d + seg >= goal) {
          const t = seg ? (goal - d) / seg : 0
          hx = r.pts[i - 2] + (r.pts[i] - r.pts[i - 2]) * t; hy = r.pts[i - 1] + (r.pts[i + 1] - r.pts[i - 1]) * t
          ctx.lineTo(hx, hy)
          break
        }
        d += seg; hx = r.pts[i]; hy = r.pts[i + 1]
        ctx.lineTo(hx, hy)
      }
      ctx.strokeStyle = r.broken ? 'rgba(90,40,40,0.9)' : 'rgba(35,26,20,0.95)'
      ctx.lineWidth = lw * 2.4
      ctx.setLineDash([])
      ctx.stroke()
      ctx.strokeStyle = r.broken ? '#c26a6a' : '#ead9b0'
      ctx.lineWidth = lw * 1.2
      ctx.setLineDash([lw * 1.6, lw * 2.4])
      ctx.stroke()
      ctx.setLineDash([])
      if (frac < 1) {
        ctx.fillStyle = '#ffd24d'
        ctx.beginPath(); ctx.arc(hx, hy, lw * 2.6, 0, Math.PI * 2); ctx.fill()
      }
    }
  }

  private drawPostRadius(st: GameState) {
    const { ctx } = this
    const sel = st.buildings.find((b) => b.id === this.scene.selectedBuilding)
    const list: Building[] = sel?.type === 'post' ? [sel] : []
    const pl = this.scene.placing
    for (const b of list) this.radius(b.x + 0.5, b.y + 0.5, st.empires[b.owner].color)
    if (pl?.type === 'post' && pl.x >= 0) this.radius(pl.x + 0.5, pl.y + 0.5, pl.ok ? '#6bff9a' : '#ff6b6b')
    void ctx
  }

  private radius(x: number, y: number, color: string) {
    const { ctx } = this
    const k = this.view.k
    ctx.beginPath(); ctx.arc(x, y, B.POST_RADIUS, 0, Math.PI * 2)
    ctx.fillStyle = color + '24'; ctx.fill()
    ctx.strokeStyle = color
    ctx.lineWidth = 2 / k
    ctx.setLineDash([8 / k, 6 / k]); ctx.stroke(); ctx.setLineDash([])
  }

  private drawShips(st: GameState) {
    const { ctx, view } = this
    if (view.k < 0.45) return
    const s = Math.max(7, Math.min(14, view.k * 5))
    for (const sh of st.ships) {
      const x = view.x + sh.x * view.k, y = view.y + sh.y * view.k
      if (x < -30 || y < -30 || x > this.cw + 30 || y > this.ch + 30) continue
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(sh.angle)
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.moveTo(-s * 0.7, 0); ctx.lineTo(-s * 2.4, 0); ctx.stroke()
      ctx.fillStyle = '#f4f1e8'
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(-s * 0.7, -s * 0.32); ctx.lineTo(s * 0.4, -s * 0.32); ctx.lineTo(s * 0.8, 0); ctx.lineTo(s * 0.4, s * 0.32); ctx.lineTo(-s * 0.7, s * 0.32)
      ctx.closePath(); ctx.fill(); ctx.stroke()
      ctx.fillStyle = st.empires[sh.owner].color
      ctx.fillRect(-s * 0.3, -s * 0.14, s * 0.55, s * 0.28)
      ctx.restore()
    }
  }

  private drawBuildings(st: GameState, now: number) {
    const { ctx, view } = this
    const k = view.k
    const icons = k >= 1.4
    const sz = Math.max(9, Math.min(18, k * 3.2))
    for (const b of st.buildings) {
      const x = view.x + (b.x + 0.5) * k, y = view.y + (b.y + 0.5) * k
      if (x < -40 || y < -40 || x > this.cw + 40 || y > this.ch + 40) continue
      const e = st.empires[b.owner]
      const mine = b.owner === this.scene.playerId
      let seen = this.seenBuildings.get(b.id)
      if (seen === undefined) { seen = now; this.seenBuildings.set(b.id, now) }
      const age = (now - seen) / 1000
      if (!icons) {
        if (k < 0.9 && !mine) continue
        const d = b.type === 'city' ? 3 : 2
        ctx.fillStyle = '#fff'; ctx.strokeStyle = e.color; ctx.lineWidth = 1.5
        ctx.fillRect(x - d / 2, y - d / 2, d, d); ctx.strokeRect(x - d / 2 - 0.5, y - d / 2 - 0.5, d + 1, d + 1)
        continue
      }
      const pop = age < 0.6 ? 1 + 0.45 * Math.sin((age / 0.6) * Math.PI) * (1 - age / 0.6) - (1 - Math.min(1, age / 0.25)) * 0.8 : 1
      if (age < 1.2) {
        ctx.strokeStyle = e.color; ctx.globalAlpha = 1 - age / 1.2; ctx.lineWidth = 3
        ctx.beginPath(); ctx.arc(x, y, sz * 0.7 + age * sz * 1.4, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1
      }
      this.icon(b.type, x, y, sz * pop, e.color, 1)
      if (b.id === this.scene.selectedBuilding) {
        ctx.strokeStyle = '#ffd24d'; ctx.lineWidth = 2.5
        ctx.setLineDash([5, 4]); ctx.lineDashOffset = -now / 60
        ctx.beginPath(); ctx.arc(x, y, sz * 0.85, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([])
      }
    }
  }

  private icon(type: BuildingType, x: number, y: number, s: number, color: string, alpha: number) {
    const { ctx } = this
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(x, y)
    ctx.fillStyle = '#12151f'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, s * 0.1)
    ctx.beginPath(); ctx.arc(0, 0, s * 0.56, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'
    const u = s / 10
    if (type === 'city') {
      ctx.fillRect(-4 * u, -1 * u, 2.4 * u, 5 * u); ctx.fillRect(-1.2 * u, -4 * u, 2.6 * u, 8 * u); ctx.fillRect(1.8 * u, 0.5 * u, 2.4 * u, 3.5 * u)
    } else if (type === 'factory') {
      ctx.fillRect(-4 * u, 0, 8 * u, 4 * u); ctx.fillRect(-3.4 * u, -3.6 * u, 1.8 * u, 3.8 * u)
      ctx.beginPath(); ctx.moveTo(-1 * u, 0); ctx.lineTo(1 * u, -2 * u); ctx.lineTo(1 * u, 0); ctx.lineTo(3 * u, -2 * u); ctx.lineTo(3 * u, 0); ctx.closePath(); ctx.fill()
    } else if (type === 'port') {
      ctx.lineWidth = Math.max(1, u * 0.9)
      ctx.beginPath(); ctx.arc(0, -3 * u, 1.1 * u, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, -2 * u); ctx.lineTo(0, 3.6 * u); ctx.moveTo(-1.8 * u, -0.3 * u); ctx.lineTo(1.8 * u, -0.3 * u)
      ctx.moveTo(-3.4 * u, 1.2 * u); ctx.quadraticCurveTo(0, 5.8 * u, 3.4 * u, 1.2 * u); ctx.stroke()
    } else {
      ctx.fillRect(-2.6 * u, -1.8 * u, 5.2 * u, 5.6 * u)
      for (const dx of [-2.6, -0.6, 1.4]) ctx.fillRect(dx * u, -3.8 * u, 1.2 * u, 2 * u)
      ctx.fillStyle = '#12151f'; ctx.fillRect(-0.8 * u, 1 * u, 1.6 * u, 2.8 * u)
    }
    ctx.restore()
  }

  private drawGhost() {
    const g = this.scene.placing
    if (!g || g.x < 0) return
    const { view } = this
    const sz = Math.max(12, Math.min(18, view.k * 3.2))
    const x = view.x + (g.x + 0.5) * view.k, y = view.y + (g.y + 0.5) * view.k
    this.icon(g.type, x, y, sz, g.ok ? '#6bff9a' : '#ff6b6b', 0.85)
  }

  // ---- labels, attacks, vfx -----------------------------------------------

  private anchorOf(st: GameState, id: number, now: number) {
    const hit = this.anchors.get(id)
    if (hit && now - hit.t < 1500) return hit
    const e = st.empires[id]
    const { w, h } = this.scene.world
    let x = Math.round(e.sx / Math.max(1, e.pixels)), y = Math.round(e.sy / Math.max(1, e.pixels))
    if (!(x >= 0 && x < w && y >= 0 && y < h && st.owner[y * w + x] === id + 1) && e.edge.length) {
      // Centroid fell in the sea or abroad: use the owned pixel nearest to it.
      let best = e.edge[0], bd = Infinity
      for (let i = 0; i < e.edge.length; i += Math.max(1, (e.edge.length / 400) | 0)) {
        const p = e.edge[i]
        const d = ((p % w) - x) ** 2 + (((p / w) | 0) - y) ** 2
        if (d < bd) { bd = d; best = p }
      }
      x = best % w; y = (best / w) | 0
    }
    const a = { x, y, t: now }
    this.anchors.set(id, a)
    return a
  }

  private drawLabels(st: GameState, now: number) {
    const { ctx, view } = this
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
    ctx.globalAlpha = view.k > 5 ? Math.max(0.2, 1 - (view.k - 5) / 4) : 1
    for (const e of st.empires) {
      if (!e.alive || e.pixels < 40) continue
      const size = Math.min(40, Math.sqrt(e.pixels) * view.k * 0.42)
      if (size < 9) continue
      const a = this.anchorOf(st, e.id, now)
      const x = view.x + a.x * view.k, y = view.y + a.y * view.k
      if (x < -120 || y < -40 || x > this.cw + 120 || y > this.ch + 40) continue
      const you = e.id === this.scene.playerId
      ctx.font = `800 ${size}px ${FONT}`
      ctx.lineWidth = Math.max(3, size / 4)
      ctx.strokeStyle = 'rgba(8,12,20,0.9)'
      ctx.fillStyle = you ? '#ffe08a' : '#fff'
      ctx.strokeText(e.name.toUpperCase(), x, y); ctx.fillText(e.name.toUpperCase(), x, y)
      if (size >= 12) {
        ctx.font = `700 ${size * 0.6}px ${FONT}`
        const sub = fmt(e.troops)
        ctx.strokeText(sub, x, y + size * 0.85); ctx.fillStyle = you ? '#ffe08a' : '#ffd0a0'; ctx.fillText(sub, x, y + size * 0.85)
      }
    }
    ctx.globalAlpha = 1
  }

  /** Each front drawn as a soft area at the smoothed centre of recent captures (eased, so it glides). */
  private drawAttacks(st: GameState, now: number) {
    const { ctx, view } = this
    const phase = (now % 1400) / 1400
    const live = new Set<number>()
    for (const a of st.attacks) {
      if (a.lx < 0) continue
      live.add(a.id)
      let m = this.fronts.get(a.id)
      if (!m) { m = { x: a.lx, y: a.ly, r: a.lr }; this.fronts.set(a.id, m) }
      m.x += (a.lx - m.x) * 0.06; m.y += (a.ly - m.y) * 0.06; m.r += (a.lr - m.r) * 0.06
      const mine = a.attacker === this.scene.playerId
      const incoming = a.target === this.scene.playerId
      if (view.k < 1 && !mine && !incoming) continue
      const x = view.x + (m.x + 0.5) * view.k, y = view.y + (m.y + 0.5) * view.k
      const r = Math.max(10, Math.min(160, (m.r + 4) * view.k))
      if (x < -r - 60 || y < -r - 60 || x > this.cw + r + 60 || y > this.ch + r + 60) continue
      const col = incoming ? '#ff5a5f' : st.empires[a.attacker].color
      ctx.save()
      ctx.globalAlpha = mine || incoming ? 0.16 : 0.08
      ctx.fillStyle = col
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
      ctx.globalAlpha = mine || incoming ? 0.75 : 0.35
      ctx.strokeStyle = col
      ctx.lineWidth = 2
      ctx.setLineDash([6, 5]); ctx.lineDashOffset = -phase * 22
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([])
      ctx.globalAlpha = 1
      if (mine || incoming) {
        ctx.font = `800 11px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        const txt = `${incoming ? '⚠' : '⚔'} ${fmt(a.troops)}`
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,12,20,0.9)'
        ctx.strokeText(txt, x, y - r - 8); ctx.fillStyle = incoming ? '#ff9a9d' : '#fff'; ctx.fillText(txt, x, y - r - 8)
      }
      ctx.restore()
    }
    for (const id of this.fronts.keys()) if (!live.has(id)) this.fronts.delete(id)
  }

  private drawFloaters(now: number) {
    const { ctx, view } = this
    this.floaters = this.floaters.filter((f) => now - f.t0 < 1600)
    ctx.font = `800 12px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3
    for (const f of this.floaters) {
      const t = (now - f.t0) / 1600
      const x = view.x + (f.x + 0.5) * view.k, y = view.y + (f.y + 0.5) * view.k - 10 - t * 28
      ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3
      ctx.strokeStyle = 'rgba(8,12,20,0.9)'; ctx.strokeText(f.text, x, y)
      ctx.fillStyle = f.color; ctx.fillText(f.text, x, y)
    }
    ctx.globalAlpha = 1
  }

  private drawVfx(now: number) {
    const { ctx, view } = this
    // Projectiles
    const live: Shot[] = []
    for (const s of this.shots) {
      const t = (now - s.t0) / 380
      if (t >= 1) {
        if (this.booms.length < 120) this.booms.push({ x: s.x1, y: s.y1, t0: now, sparks: [0, 1, 2, 3].map((i) => [Math.cos(i * 1.7 + s.x1) * 1, Math.sin(i * 2.3 + s.y1) * 1] as [number, number]) })
        continue
      }
      live.push(s)
      const x = view.x + (s.x0 + (s.x1 - s.x0) * t) * view.k, y = view.y + (s.y0 + (s.y1 - s.y0) * t) * view.k - Math.sin(t * Math.PI) * Math.hypot(s.x1 - s.x0, s.y1 - s.y0) * 0.18 * view.k
      const tx = view.x + (s.x0 + (s.x1 - s.x0) * Math.max(0, t - 0.15)) * view.k, ty = view.y + (s.y0 + (s.y1 - s.y0) * Math.max(0, t - 0.15)) * view.k - Math.sin(Math.max(0, t - 0.15) * Math.PI) * Math.hypot(s.x1 - s.x0, s.y1 - s.y0) * 0.18 * view.k
      ctx.strokeStyle = s.color; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.8
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke(); ctx.globalAlpha = 1
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill()
    }
    this.shots = live
    // Explosions
    this.booms = this.booms.filter((b) => now - b.t0 < 520)
    for (const b of this.booms) {
      const t = (now - b.t0) / 520
      const x = view.x + (b.x + 0.5) * view.k, y = view.y + (b.y + 0.5) * view.k
      const r = 3 + t * Math.max(10, view.k * 5)
      ctx.globalAlpha = 1 - t
      ctx.fillStyle = t < 0.35 ? '#fff6c8' : '#ff9a3c'
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
      ctx.strokeStyle = '#ff5a1f'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(x, y, r * 1.5, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#ffd24d'
      for (const [dx, dy] of b.sparks) { ctx.fillRect(x + dx * r * 2 - 1, y + dy * r * 2 - 1, 2.5, 2.5) }
      ctx.globalAlpha = 1
    }
  }
}
