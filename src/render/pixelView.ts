import { B, WEAPON_INFO } from '../sim/balance'
import { HILL_TIME } from '../sim/content'
import { rangeOf } from '../sim/buildings'
import { blastRadius } from '../sim/missiles'
import { display, onDisplay } from '../game/display'
import { GLYPHS } from './glyphs'
import type { BuildingType, GameState, Weapon } from '../sim/types'
import { sound } from '../audio/sound'
import { fmt } from '../ui/format'
import type { World } from '../world/types'
import { MapLayer } from './mapLayer'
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
  /** countries at peace with the player (drawn with a treaty mark) */
  peaceWith?: (id: number) => boolean
  /** missile targeting reticle */
  aiming?: { weapon: Weapon; x: number; y: number } | null
  mapMode?: MapMode
  /** country colour override for the current map mode */
  tint?: (id: number) => [number, number, number] | null
}

export const MAP_MODES = ['countries', 'relations', 'strength', 'wealth', 'science', 'traits', 'terrain'] as const
export type MapMode = (typeof MAP_MODES)[number]
/** What the colours of each map mode mean. */
export const MAP_LEGEND: Partial<Record<MapMode, string>> = {
  relations: 'Teal: ally · green: treaty · red: at war with you · orange: dislikes you · grey: neutral',
  strength: 'Green: weaker than you · yellow: your equal · red: twice your army',
  wealth: 'Green: highest income · red: lowest',
  science: 'Brighter: more technologies',
  traits: 'Same colour: same national trait',
  terrain: 'The land itself, borders only',
}

export interface ViewHandlers {
  onHover?: (x: number, y: number, clientX: number, clientY: number) => void
  onClick?: (x: number, y: number, clientX: number, clientY: number, button: number) => void
  onDoubleClick?: (x: number, y: number) => void
}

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
  private map: MapLayer
  private pal: [number, number, number][] = []
  private tintKey = ''
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  private icons = new Map<string, HTMLCanvasElement>()
  private raf = 0
  private lastFrame = 0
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
  private downAt = 0
  private shots: Shot[] = []
  private booms: Boom[] = []
  /** warhead detonations: w = weapon index (0 strike, 1 atom, 2 hydrogen) */
  private blasts: { x: number; y: number; r: number; t0: number; w: number; tint?: string }[] = []
  private shake = { t0: 0, mag: 0 }
  /** sim time interpolation, so missiles glide between 10 Hz sim steps */
  private clock = { t: 0, wall: 0, rate: 1 }
  private seenBuildings = new Map<number, number>()
  private seeded = false
  private pendingPaint = false
  private fronts = new Map<number, { x: number; y: number; r: number }>()
  private floaters: { x: number; y: number; t0: number; text: string; color: string; big: boolean }[] = []
  private rings: { x: number; y: number; r0: number; t0: number; dur: number; color: string }[] = []
  private palInk: string[] = []
  private labels = new Map<number, { x: number; y: number; r: number }>()
  private lblOwner: Uint8Array | null = null
  private lblDist: Uint16Array | null = null
  private labelsAt = 0
  private mini: ImageData | null = null
  private fly: { t0: number; dur: number; x0: number; y0: number; k0: number; x1: number; y1: number; k1: number } | null = null

  constructor(private canvas: HTMLCanvasElement, scene: Scene) {
    this.scene = scene
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.map = new MapLayer(scene.world, terrainOf(scene.world))
    this.pendingPaint = true

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    this.cleanup.push(onDisplay(() => this.resize()))
    this.resize(true)
    this.bind()
    this.raf = requestAnimationFrame(this.frame)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.cleanup.forEach((f) => f())
    this.map.destroy()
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

  /** Animated camera move to a world point (eased, zoom interpolated in log space). */
  flyTo(x: number, y: number, k?: number, dur = 750) {
    const k1 = Math.max(this.minK, Math.min(40, k ?? Math.max(this.view.k, this.minK * 3)))
    this.fly = { t0: performance.now(), dur, x0: (this.cw / 2 - this.view.x) / this.view.k, y0: (this.ch / 2 - this.view.y) / this.view.k, k0: this.view.k, x1: x, y1: y, k1 }
  }

  zoomBy(f: number) { this.setZoom(this.cw / 2, this.ch / 2, this.targetK * f) }

  resetView() { this.setZoom(this.cw / 2, this.ch / 2, this.minK) }

  /** Smooth zoom toward a screen anchor (eased each frame). */
  private setZoom(sx: number, sy: number, k: number) {
    this.fly = null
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
    this.dpr = Math.max(0.35, Math.min(window.devicePixelRatio || 1, 2) * display.scale)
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
      this.downAt = performance.now()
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
        this.fly = null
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
      // A long press (touch has no right button) inspects instead of acting.
      const button = now - this.downAt > 450 ? 2 : e.button
      this.handlers.onClick?.(x, y, e.clientX, e.clientY, button)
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
    this.palInk = ['#000']
    if (st) for (const e of st.empires) {
      const c = hexToRgb(e.color)
      this.pal.push(c)
      this.palInk.push(`rgb(${(c[0] * 0.38) | 0},${(c[1] * 0.38) | 0},${(c[2] * 0.38) | 0})`)
    }
  }

  private syncPixels(nowMs: number) {
    const st = this.scene.state
    if (this.pendingPaint || st?.fullRepaint) {
      this.map.setAll(st?.owner ?? null)
      this.pendingPaint = false
      this.labelsAt = 0
      if (st) { st.fullRepaint = false; st.changed.length = 0 }
    } else if (st?.changed.length) {
      this.map.setPixels(st.owner, st.changed, nowMs, st.changed.length < 20000)
      st.changed.length = 0
    }
    if (st) this.paintTints(st, nowMs)
  }

  /** Country colours for the shader: refreshed on selection, map mode changes and a few times a second. */
  private paintTints(st: GameState, nowMs: number) {
    const lit = this.scene.highlightEmpire, mode = this.scene.mapMode ?? 'countries'
    const key = `${mode}|${lit}|${st.empires.length}|${mode === 'countries' || mode === 'terrain' ? 0 : (nowMs / 400) | 0}`
    if (key === this.tintKey) return
    this.tintKey = key
    if (st.empires.length + 1 !== this.pal.length) this.rebuildPalette()
    for (const e of st.empires) {
      const c = this.scene.tint?.(e.id) ?? this.pal[e.id + 1]
      const al = mode === 'terrain' ? 0.16 : mode !== 'countries' ? 0.8 : e.id === lit ? 0.76 : e.id === this.scene.playerId ? 0.68 : 0.52
      this.map.tint(e.id + 1, c[0], c[1], c[2], e.id === lit ? Math.max(al, 0.6) : al)
    }
  }

  // ---- labels ---------------------------------------------------------------

  /**
   * Label anchors: a coarse distance transform of every country at once. The deepest interior cell
   * of each country is where its name goes, and its depth (inscribed radius) caps the label size,
   * so long thin or tiny countries get small names instead of names spilling over neighbours.
   */
  private computeLabels() {
    const st = this.scene.state
    if (!st) return
    const { w, h } = this.scene.world
    const C = 4
    const gw = Math.ceil(w / C), gh = Math.ceil(h / C)
    if (!this.lblOwner || this.lblOwner.length !== gw * gh) { this.lblOwner = new Uint8Array(gw * gh); this.lblDist = new Uint16Array(gw * gh) }
    const own = this.lblOwner, dist = this.lblDist!
    for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
      const x = Math.min(w - 1, cx * C + 2), y = Math.min(h - 1, cy * C + 2)
      own[cy * gw + cx] = st.owner[y * w + x]
    }
    const INF = 60000
    for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
      const i = cy * gw + cx, v = own[i]
      if (!v || cx === 0 || cy === 0 || cx === gw - 1 || cy === gh - 1) { dist[i] = 0; continue }
      dist[i] = own[i - 1] !== v || own[i + 1] !== v || own[i - gw] !== v || own[i + gw] !== v ? 1 : INF
    }
    for (let cy = 1; cy < gh - 1; cy++) for (let cx = 1; cx < gw - 1; cx++) {
      const i = cy * gw + cx
      if (dist[i] <= 1) continue
      let d = dist[i]
      const a = dist[i - 1] + 1, b = dist[i - gw] + 1, c = dist[i - gw - 1] + 1.4, e = dist[i - gw + 1] + 1.4
      if (a < d) d = a
      if (b < d) d = b
      if (c < d) d = c
      if (e < d) d = e
      dist[i] = d
    }
    const best = new Map<number, { d: number; i: number }>()
    for (let cy = gh - 2; cy >= 1; cy--) for (let cx = gw - 2; cx >= 1; cx--) {
      const i = cy * gw + cx
      if (dist[i] > 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1, dist[i + gw] + 1, dist[i + gw + 1] + 1.4, dist[i + gw - 1] + 1.4)
      const v = own[i]
      if (!v) continue
      const b = best.get(v)
      if (!b || dist[i] > b.d) best.set(v, { d: dist[i], i })
    }
    this.labels.clear()
    for (const [v, b] of best) this.labels.set(v - 1, { x: (b.i % gw) * C + C / 2, y: ((b.i / gw) | 0) * C + C / 2, r: Math.max(1.5, (b.d - 0.5) * C) })
  }

  private drawLabels(st: GameState, now: number) {
    if (!display.labels) return
    if (now - this.labelsAt > 600) { this.computeLabels(); this.labelsAt = now }
    const { ctx, view } = this
    const k = view.k
    const leader = st.empires.reduce((a, e) => (e.alive && e.pixels > a.pixels ? e : a), st.empires[0])
    const cands: { e: (typeof st.empires)[number]; x: number; y: number; fs: number }[] = []
    for (const [id, l] of this.labels) {
      const e = st.empires[id]
      if (!e?.alive) continue
      const you = id === this.scene.playerId
      const rs = l.r * k
      const len = Math.max(3, e.name.length)
      let fs = Math.min(26, rs * 0.6, (2.3 * rs) / (0.6 * len))
      if (you) fs = Math.max(fs, Math.min(13, rs * 1.2))
      if (fs < (you ? 7 : 8.5)) continue
      fs = Math.round(fs * 2) / 2 // few distinct sizes keep the browser's glyph cache warm
      const x = view.x + l.x * k, y = view.y + l.y * k
      if (x < -200 || y < -60 || x > this.cw + 200 || y > this.ch + 60) continue
      cands.push({ e, x, y, fs })
    }
    cands.sort((a, b) => (b.e.id === this.scene.playerId ? 1 : 0) - (a.e.id === this.scene.playerId ? 1 : 0) || b.fs - a.fs)
    const taken: [number, number, number, number][] = []
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
    for (const c of cands) {
      const troops = display.troops && c.fs >= 10
      const hw = (0.6 * c.e.name.length * c.fs) / 2 + 2, hh = c.fs * (troops ? 0.95 : 0.6)
      const box: [number, number, number, number] = [c.x - hw, c.y - hh, c.x + hw, c.y + hh]
      if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue
      taken.push(box)
      const you = c.e.id === this.scene.playerId
      const ny = troops ? c.y - c.fs * 0.32 : c.y
      ctx.font = `800 ${c.fs}px ${FONT}`
      ctx.lineWidth = Math.max(2, c.fs * 0.2)
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'
      ctx.strokeText(c.e.name, c.x, ny)
      ctx.fillStyle = this.palInk[c.e.id + 1] ?? '#111'
      ctx.fillText(c.e.name, c.x, ny)
      if (troops) {
        ctx.font = `700 ${c.fs * 0.62}px ${FONT}`
        const sub = fmt(c.e.troops)
        ctx.lineWidth = Math.max(2, c.fs * 0.16)
        ctx.strokeText(sub, c.x, c.y + c.fs * 0.58)
        ctx.fillText(sub, c.x, c.y + c.fs * 0.58)
      }
      if (c.e === leader && leader.pixels > 200) this.crown(c.x, ny - c.fs * 0.95, c.fs * 0.9)
      if (you && c.e.rank > 0) this.chevrons(c.x - hw - c.fs * 0.5, ny, c.fs * 0.8, c.e.rank)
      if (!you && this.scene.peaceWith?.(c.e.id)) this.treaty(c.x + hw + c.fs * 0.5, ny, c.fs * 0.8)
    }
  }

  private crown(x: number, y: number, s: number) {
    const { ctx } = this
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = '#f2c14e'; ctx.strokeStyle = 'rgba(60,40,0,0.8)'; ctx.lineWidth = Math.max(1, s * 0.08)
    ctx.beginPath()
    ctx.moveTo(-s * 0.5, s * 0.3); ctx.lineTo(-s * 0.55, -s * 0.25); ctx.lineTo(-s * 0.22, 0); ctx.lineTo(0, -s * 0.4)
    ctx.lineTo(s * 0.22, 0); ctx.lineTo(s * 0.55, -s * 0.25); ctx.lineTo(s * 0.5, s * 0.3); ctx.closePath()
    ctx.fill(); ctx.stroke()
    ctx.restore()
  }

  /** Treaty mark: a small white flag on a teal disc. */
  private treaty(x: number, y: number, s: number) {
    const { ctx } = this
    ctx.save()
    ctx.translate(x, y)
    ctx.beginPath(); ctx.arc(0, 0, s * 0.62, 0, Math.PI * 2)
    ctx.fillStyle = '#0f3b2c'; ctx.fill()
    ctx.strokeStyle = '#3ddc97'; ctx.lineWidth = Math.max(1, s * 0.1); ctx.stroke()
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, s * 0.09); ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(-s * 0.2, s * 0.35); ctx.lineTo(-s * 0.2, -s * 0.35); ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.35); ctx.lineTo(s * 0.32, -s * 0.2); ctx.lineTo(-s * 0.2, -s * 0.02); ctx.closePath(); ctx.fill()
    ctx.restore()
  }

  /** Rank insignia: one chevron per rank above Settlement. */
  private chevrons(x: number, y: number, s: number, n: number) {
    const { ctx } = this
    ctx.save()
    ctx.translate(x, y)
    ctx.beginPath(); ctx.arc(0, 0, s * 0.62, 0, Math.PI * 2)
    ctx.fillStyle = '#1b2a1a'; ctx.fill()
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = Math.max(1.2, s * 0.12); ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    const rows = Math.min(n, 4)
    for (let i = 0; i < rows; i++) {
      const cy = (i - (rows - 1) / 2) * s * 0.22 + s * 0.05
      ctx.beginPath(); ctx.moveTo(-s * 0.3, cy + s * 0.1); ctx.lineTo(0, cy - s * 0.1); ctx.lineTo(s * 0.3, cy + s * 0.1); ctx.stroke()
    }
    if (n > 4) { ctx.fillStyle = '#f2c14e'; ctx.beginPath(); ctx.arc(0, -s * 0.38, s * 0.08, 0, Math.PI * 2); ctx.fill() }
    ctx.restore()
  }

  // ---- frame ---------------------------------------------------------------

  private frame = (nowMs: number) => {
    this.raf = requestAnimationFrame(this.frame)
    // A few ms of slack: rAF timestamps jitter around the display's own interval.
    if (display.fps && nowMs - this.lastFrame < 1000 / display.fps - 4) return
    this.lastFrame = nowMs
    if (this.drift) {
      const t = (nowMs - this.t0) / 1000
      const { w, h } = this.scene.world
      this.view.k = this.targetK = this.minK * 2.4
      this.view.x = -((Math.sin(t * 0.04) * 0.4 + 0.5) * (w * this.view.k - this.cw))
      this.view.y = -((Math.cos(t * 0.03) * 0.3 + 0.45) * (h * this.view.k - this.ch))
      this.clamp()
    } else if (this.fly) {
      const f = this.fly
      const t = Math.min(1, (nowMs - f.t0) / f.dur)
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
      // Interpolate the world point at screen centre and the zoom (log-space feels even).
      const k = Math.exp(Math.log(f.k0) + (Math.log(f.k1) - Math.log(f.k0)) * e)
      const cx = f.x0 + (f.x1 - f.x0) * e, cy = f.y0 + (f.y1 - f.y0) * e
      this.view.k = this.targetK = k
      this.view.x = this.cw / 2 - cx * k
      this.view.y = this.ch / 2 - cy * k
      this.clamp()
      if (t >= 1) this.fly = null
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
    const me = this.scene.playerId
    for (const f of st.fx) {
      if (f.k === 'shot') { if (this.shots.length < 120) this.shots.push({ x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1, t0: now + Math.random() * 180, color: st.empires[f.c].color }) }
      else if (f.k === 'gold') { if (display.floaters && (f.c === me || f.p === me) && this.floaters.length < 40) this.floaters.push({ x: f.x, y: f.y, t0: now, text: `+${f.c === me ? f.n : Math.round(f.n * B.TRADE_PARTNER_SHARE)}`, color: '#f2c14e', big: false }) }
      else if (f.k === 'annex') {
        if (f.n < 25) continue
        this.rings.push({ x: f.x, y: f.y, r0: Math.sqrt(f.n / Math.PI), t0: now, dur: 900, color: st.empires[f.c].color })
        if (f.c === me || this.view.k > 1.2) this.floaters.push({ x: f.x, y: f.y, t0: now, text: `+${fmt(f.n)} px`, color: f.c === me ? '#bff7ff' : '#fff', big: f.c === me })
      } else if (f.k === 'blast') {
        this.blasts.push({ x: f.x, y: f.y, r: f.r, t0: now, w: f.w, tint: f.tint })
        const sx = this.view.x + f.x * this.view.k, sy = this.view.y + f.y * this.view.k
        const near = sx > -200 && sy > -200 && sx < this.cw + 200 && sy < this.ch + 200
        if (near) { sound.play(f.w ? 'nuke' : 'boom'); this.shake = { t0: now, mag: [3, 9, 18][f.w] } }
      } else if (f.k === 'level') {
        this.rings.push({ x: f.x, y: f.y, r0: 3, t0: now, dur: 700, color: '#f2c14e' })
        if (f.c === me) this.floaters.push({ x: f.x, y: f.y, t0: now, text: 'Level up', color: '#f2c14e', big: false })
      } else if (f.k === 'intercept') {
        this.rings.push({ x: f.x, y: f.y, r0: 2, t0: now, dur: 600, color: '#ffffff' })
        this.rings.push({ x: f.x, y: f.y, r0: 1, t0: now + 90, dur: 500, color: '#7fd3ff' })
        sound.play('intercept')
      } else if (f.k === 'fall') {
        this.rings.push({ x: f.x, y: f.y, r0: 6, t0: now, dur: 1300, color: '#ffffff' })
        this.rings.push({ x: f.x, y: f.y, r0: 3, t0: now + 160, dur: 1100, color: st.empires[f.c].color })
      }
    }
    st.fx.length = 0
  }

  private draw(now: number) {
    const { ctx, view } = this
    const { state } = this.scene
    const k = view.k
    const st = (now - this.shake.t0) / 700
    const mag = display.shake && st < 1 ? this.shake.mag * (1 - st) ** 2 : 0
    const ox = mag ? (Math.random() - 0.5) * mag : 0, oy = mag ? (Math.random() - 0.5) * mag : 0
    ctx.setTransform(this.dpr, 0, 0, this.dpr, ox * this.dpr, oy * this.dpr)
    if (mag) { ctx.fillStyle = '#1d4c7c'; ctx.fillRect(-20, -20, this.cw + 40, this.ch + 40) }
    if (!this.map.ok) {
      ctx.fillStyle = '#0b0d14'; ctx.fillRect(0, 0, this.cw, this.ch)
      ctx.fillStyle = '#fff'; ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'center'
      ctx.fillText('The map needs WebGL 2. Turn on hardware acceleration or try another browser.', this.cw / 2, this.ch / 2)
      return
    }
    this.map.render(now, view, this.cw, this.ch, this.dpr, !this.calm && display.sparkle)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(this.map.canvas, 0, 0, this.cw, this.ch)
    ctx.imageSmoothingEnabled = true

    if (!state) { this.drawFocus(now); return }
    if (!this.seeded) { for (const b of state.buildings) this.seenBuildings.set(b.id, -1e9); this.seeded = true }

    ctx.save()
    ctx.translate(view.x, view.y)
    ctx.scale(k, k)
    this.drawRails(state)
    this.drawPostRadius(state)
    ctx.restore()

    this.drawCraters(state, now)
    this.drawHill(state, now)
    this.drawRings(now)
    this.drawShips(state)
    this.drawBoats(state)
    this.drawBuildings(state, now)
    this.drawLabels(state, now)
    this.drawAttacks(state)
    this.drawVfx(now)
    this.drawMissiles(state, now)
    this.drawBlasts(now)
    this.drawFloaters(now)
    this.drawGhost()
    this.drawAim(state, now)
    this.drawFocus(now)
  }

  private drawFocus(now: number) {
    const f = this.scene.focus
    if (!f) return
    const { ctx, view } = this
    const x = view.x + (f.x + 0.5) * view.k, y = view.y + (f.y + 0.5) * view.k
    const p = (now % 1200) / 1200
    ctx.save()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.5
    ctx.globalAlpha = (1 - p) * 0.9
    ctx.beginPath(); ctx.arc(x, y, 4 + p * 12, 0, Math.PI * 2); ctx.stroke()
    ctx.globalAlpha = 1
    ctx.fillStyle = '#ffffff'
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'
    ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.stroke(); ctx.fill()
    ctx.restore()
  }

  // ---- infrastructure ------------------------------------------------------

  private drawRails(st: GameState) {
    const { ctx } = this
    const k = this.view.k
    if (k < 0.8) return
    const lw = Math.max(0.35, 1.1 / k)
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
      ctx.strokeStyle = r.broken ? 'rgba(120,40,40,0.8)' : 'rgba(40,32,26,0.85)'
      ctx.lineWidth = lw * 2.2
      ctx.stroke()
      ctx.strokeStyle = r.broken ? '#d48a8a' : '#efe3c4'
      ctx.lineWidth = lw
      ctx.setLineDash([lw * 1.5, lw * 2])
      ctx.stroke()
      ctx.setLineDash([])
      if (frac < 1) {
        ctx.fillStyle = '#ffd24d'
        ctx.beginPath(); ctx.arc(hx, hy, lw * 2.2, 0, Math.PI * 2); ctx.fill()
      }
    }
  }

  private drawPostRadius(st: GameState) {
    const sel = st.byId.get(this.scene.selectedBuilding)
    const me = this.scene.playerId
    const pl = this.scene.placing
    if (sel && rangeOf(st, sel.owner, sel.type)) this.radius(sel.x + 0.5, sel.y + 0.5, st.empires[sel.owner].color, rangeOf(st, sel.owner, sel.type, sel.level))
    if (!pl || !rangeOf(st, me, pl.type)) return
    if (pl.x >= 0) this.radius(pl.x + 0.5, pl.y + 0.5, pl.ok ? '#6bff9a' : '#ff6b6b', rangeOf(st, me, pl.type))
    // Show the cover your existing sites of this kind give.
    for (const b of st.byType[pl.type]) if (b.owner === me) this.radius(b.x + 0.5, b.y + 0.5, '#7fd3ff', rangeOf(st, me, b.type, b.level))
  }

  /** King of the hill: the zone, its holder's colour, and how far the leader's clock has run. */
  private drawHill(st: GameState, now: number) {
    const h = st.hill
    if (!h) return
    const { ctx, view } = this
    const x = view.x + (h.x + 0.5) * view.k, y = view.y + (h.y + 0.5) * view.k, r = h.r * view.k
    const color = h.by >= 0 ? st.empires[h.by].color : '#f2c14e'
    ctx.fillStyle = color + '26'; ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 3
    ctx.setLineDash([10, 7]); ctx.lineDashOffset = -now / 50
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash([])
    const held = h.by >= 0 ? h.held[h.by] ?? 0 : 0
    if (held) { ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, held / HILL_TIME)); ctx.stroke() }
    ctx.font = `800 12px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    const text = h.by >= 0 ? `${st.empires[h.by].name} · ${held}/${HILL_TIME} s` : 'The hill: nobody holds it'
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,14,24,0.85)'; ctx.strokeText(text, x, y - r - 18); ctx.fillStyle = '#fff'; ctx.fillText(text, x, y - r - 18)
  }

  private radius(x: number, y: number, color: string, R: number) {
    const { ctx } = this
    const k = this.view.k
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2)
    ctx.fillStyle = color + '1c'; ctx.fill()
    ctx.strokeStyle = color
    ctx.lineWidth = 1.5 / k
    ctx.setLineDash([6 / k, 5 / k]); ctx.stroke(); ctx.setLineDash([])
  }

  private drawShips(st: GameState) {
    const { ctx, view } = this
    if (view.k < 0.6) return
    const s = Math.max(5, Math.min(10, view.k * 3))
    for (const sh of st.ships) {
      const x = view.x + sh.x * view.k, y = view.y + sh.y * view.k
      if (x < -30 || y < -30 || x > this.cw + 30 || y > this.ch + 30) continue
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(sh.angle)
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'
      ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.moveTo(-s * 0.7, 0); ctx.lineTo(-s * 2, 0); ctx.stroke()
      ctx.fillStyle = '#f4f1e8'
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(-s * 0.7, -s * 0.3); ctx.lineTo(s * 0.4, -s * 0.3); ctx.lineTo(s * 0.8, 0); ctx.lineTo(s * 0.4, s * 0.3); ctx.lineTo(-s * 0.7, s * 0.3)
      ctx.closePath(); ctx.fill(); ctx.stroke()
      ctx.fillStyle = st.empires[sh.owner].color
      ctx.fillRect(-s * 0.3, -s * 0.13, s * 0.55, s * 0.26)
      ctx.restore()
    }
  }

  /** Troop boats: darker hull in the owner's colour, wake, and the troop count. */
  private drawBoats(st: GameState) {
    const { ctx, view } = this
    const s = Math.max(6, Math.min(12, view.k * 3.4))
    for (const b of st.boats) {
      const mine = b.owner === this.scene.playerId, hostile = b.target === this.scene.playerId
      if (view.k < 0.7 && !mine && !hostile) continue
      const x = view.x + b.x * view.k, y = view.y + b.y * view.k
      if (x < -40 || y < -40 || x > this.cw + 40 || y > this.ch + 40) continue
      const col = st.empires[b.owner].color
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(b.angle)
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.moveTo(-s * 0.8, -s * 0.25); ctx.lineTo(-s * 2.4, -s * 0.6); ctx.moveTo(-s * 0.8, s * 0.25); ctx.lineTo(-s * 2.4, s * 0.6); ctx.stroke()
      ctx.fillStyle = col; ctx.strokeStyle = 'rgba(10,14,24,0.85)'; ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(-s * 0.8, -s * 0.38); ctx.lineTo(s * 0.45, -s * 0.38); ctx.lineTo(s, 0); ctx.lineTo(s * 0.45, s * 0.38); ctx.lineTo(-s * 0.8, s * 0.38)
      ctx.closePath(); ctx.fill(); ctx.stroke()
      ctx.restore()
      if (mine || hostile || view.k > 1.6) {
        ctx.font = `800 10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,14,24,0.85)'
        const t = fmt(b.troops)
        ctx.strokeText(t, x, y - s - 6); ctx.fillStyle = hostile ? '#ffb0b2' : '#fff'; ctx.fillText(t, x, y - s - 6)
      }
    }
  }

  private drawBuildings(st: GameState, now: number) {
    if (!display.icons) return
    const { ctx, view } = this
    const k = view.k
    const icons = k >= 1.4
    const sz = Math.max(9, Math.min(26, k * 3.2))
    for (const b of st.buildings) {
      const x = view.x + (b.x + 0.5) * k, y = view.y + (b.y + 0.5) * k
      if (x < -40 || y < -40 || x > this.cw + 40 || y > this.ch + 40) continue
      const e = st.empires[b.owner]
      const mine = b.owner === this.scene.playerId
      let seen = this.seenBuildings.get(b.id)
      if (seen === undefined) { seen = now; this.seenBuildings.set(b.id, now) }
      const age = Math.max(0, now - seen) / 1000
      if (!icons) {
        if (k < 0.9 && !mine) continue
        const d = b.type === 'city' ? 3 : 2
        ctx.fillStyle = '#fff'; ctx.strokeStyle = this.palInk[b.owner + 1] ?? '#000'; ctx.lineWidth = 1
        ctx.fillRect(x - d / 2, y - d / 2, d, d); ctx.strokeRect(x - d / 2 - 0.5, y - d / 2 - 0.5, d + 1, d + 1)
        continue
      }
      const pop = age < 0.5 ? Math.min(1, age / 0.18) * (1 + 0.3 * Math.sin((age / 0.5) * Math.PI)) : 1
      if (age < 0.9) {
        ctx.strokeStyle = e.color; ctx.globalAlpha = 1 - age / 0.9; ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(x, y, sz * 0.6 + age * sz * 1.2, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1
      }
      const off = b.off > st.time
      if (pop > 0.05) this.badge(b.type, x, y, sz * pop, off ? '#5b6072' : e.color, off ? 0.45 : 1)
      if (b.level > 1) {
        // one gold pip per level above the first
        const n = b.level - 1, d = Math.max(2, Math.round(sz * 0.17)), x0 = Math.round(x - (n * (d + 1) - 1) / 2), y0 = Math.round(y + sz * 0.62)
        ctx.fillStyle = '#1a1408'; ctx.fillRect(x0 - 1, y0 - 1, n * (d + 1) + 1, d + 2)
        ctx.fillStyle = '#f2c14e'; for (let i = 0; i < n; i++) ctx.fillRect(x0 + i * (d + 1), y0, d, d)
      }
      if (off && Math.floor(now / 250) % 3) {
        ctx.strokeStyle = '#7fd3ff'; ctx.lineWidth = 2
        ctx.beginPath(); ctx.moveTo(x + sz * 0.15, y - sz * 0.45); ctx.lineTo(x - sz * 0.15, y); ctx.lineTo(x + sz * 0.15, y); ctx.lineTo(x - sz * 0.15, y + sz * 0.45); ctx.stroke()
      }
      if (b.id === this.scene.selectedBuilding) {
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2
        ctx.setLineDash([4, 3]); ctx.lineDashOffset = -now / 60
        ctx.beginPath(); ctx.arc(x, y, sz * 0.8, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([])
      }
    }
  }

  /** A building marker: a ring in the owner's colour under a pre-drawn icon. */
  private badge(type: BuildingType, x: number, y: number, s: number, color: string, alpha: number) {
    const { ctx } = this
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.beginPath(); ctx.arc(x, y, s * 0.56 + Math.max(0.7, s * 0.055), 0, Math.PI * 2); ctx.fill()
    const px = Math.max(8, Math.round(s * this.dpr))
    const key = type + px
    let img = this.icons.get(key)
    if (!img) {
      img = document.createElement('canvas')
      img.width = img.height = Math.ceil(px * 1.12)
      const c = img.getContext('2d')!
      c.translate(img.width / 2, img.height / 2)
      this.icon(c, type, px)
      this.icons.set(key, img)
    }
    const d = s * 1.12
    ctx.drawImage(img, x - d / 2, y - d / 2, d, d)
    ctx.globalAlpha = 1
  }

  private icon(ctx: CanvasRenderingContext2D, type: BuildingType, s: number) {
    ctx.fillStyle = '#f8f6f0'
    ctx.beginPath(); ctx.arc(0, 0, s * 0.51, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#2a2d38'; ctx.strokeStyle = '#2a2d38'
    const u = s / 10
    const g = GLYPHS[type]
    if (g) {
      // Whole device pixels, so the art stays crisp.
      const c = Math.max(1, Math.round((s * 0.72) / 9)), o = -Math.round((c * 9) / 2)
      for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) {
        if (g[j][i] === '.') continue
        ctx.fillStyle = g[j][i] === 'r' ? '#d9363c' : '#2a2d38'
        ctx.fillRect(o + i * c, o + j * c, c, c)
      }
    } else if (type === 'city') {
      ctx.fillRect(-4 * u, -1 * u, 2.4 * u, 5 * u); ctx.fillRect(-1.2 * u, -4 * u, 2.6 * u, 8 * u); ctx.fillRect(1.8 * u, 0.5 * u, 2.4 * u, 3.5 * u)
    } else if (type === 'factory') {
      ctx.fillRect(-4 * u, 0, 8 * u, 4 * u); ctx.fillRect(-3.4 * u, -3.6 * u, 1.8 * u, 3.8 * u)
      ctx.beginPath(); ctx.moveTo(-1 * u, 0); ctx.lineTo(1 * u, -2 * u); ctx.lineTo(1 * u, 0); ctx.lineTo(3 * u, -2 * u); ctx.lineTo(3 * u, 0); ctx.closePath(); ctx.fill()
    } else if (type === 'port') {
      ctx.lineWidth = Math.max(1, u * 0.9)
      ctx.beginPath(); ctx.arc(0, -3 * u, 1.1 * u, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, -2 * u); ctx.lineTo(0, 3.6 * u); ctx.moveTo(-1.8 * u, -0.3 * u); ctx.lineTo(1.8 * u, -0.3 * u)
      ctx.moveTo(-3.4 * u, 1.2 * u); ctx.quadraticCurveTo(0, 5.8 * u, 3.4 * u, 1.2 * u); ctx.stroke()
    } else if (type === 'barracks') {
      // tent
      ctx.beginPath(); ctx.moveTo(0, -4 * u); ctx.lineTo(4.2 * u, 3.4 * u); ctx.lineTo(-4.2 * u, 3.4 * u); ctx.closePath(); ctx.fill()
      ctx.fillStyle = '#f8f6f0'; ctx.beginPath(); ctx.moveTo(0, -0.4 * u); ctx.lineTo(1.4 * u, 3.4 * u); ctx.lineTo(-1.4 * u, 3.4 * u); ctx.closePath(); ctx.fill()
    } else if (type === 'sam') {
      // radar dish on a mast
      ctx.lineWidth = Math.max(1, u * 0.9)
      ctx.beginPath(); ctx.arc(-0.6 * u, -0.8 * u, 3.4 * u, Math.PI * 0.15, Math.PI * 1.15); ctx.closePath(); ctx.fill()
      ctx.beginPath(); ctx.moveTo(-0.6 * u, -0.8 * u); ctx.lineTo(2.6 * u, -3.6 * u); ctx.moveTo(0, 1.6 * u); ctx.lineTo(0, 4 * u); ctx.moveTo(-2.4 * u, 4 * u); ctx.lineTo(2.4 * u, 4 * u); ctx.stroke()
    } else if (type === 'silo') {
      // missile
      ctx.beginPath(); ctx.moveTo(0, -4.6 * u); ctx.quadraticCurveTo(1.6 * u, -3 * u, 1.4 * u, 2 * u); ctx.lineTo(-1.4 * u, 2 * u); ctx.quadraticCurveTo(-1.6 * u, -3 * u, 0, -4.6 * u); ctx.fill()
      ctx.beginPath(); ctx.moveTo(-1.4 * u, 0.4 * u); ctx.lineTo(-3 * u, 3.8 * u); ctx.lineTo(3 * u, 3.8 * u); ctx.lineTo(1.4 * u, 0.4 * u); ctx.closePath(); ctx.fill()
      ctx.fillStyle = '#e5484d'; ctx.fillRect(-1.2 * u, -1.6 * u, 2.4 * u, 1 * u)
    } else {
      ctx.beginPath()
      ctx.moveTo(0, -4 * u); ctx.lineTo(3.4 * u, -2.6 * u); ctx.lineTo(3 * u, 1.2 * u); ctx.quadraticCurveTo(2 * u, 3.4 * u, 0, 4.4 * u)
      ctx.quadraticCurveTo(-2 * u, 3.4 * u, -3 * u, 1.2 * u); ctx.lineTo(-3.4 * u, -2.6 * u); ctx.closePath(); ctx.fill()
    }
  }

  private drawGhost() {
    const g = this.scene.placing
    if (!g || g.x < 0) return
    const { view } = this
    const sz = Math.max(12, Math.min(26, view.k * 3.2))
    const x = view.x + (g.x + 0.5) * view.k, y = view.y + (g.y + 0.5) * view.k
    this.badge(g.type, x, y, sz, g.ok ? '#3ddc97' : '#e5484d', 0.85)
  }

  // ---- strategic weapons -----------------------------------------------------

  /** Sim time, interpolated between steps at the observed sim rate. */
  private simTime(st: GameState, now: number) {
    const c = this.clock
    if (st.time !== c.t) {
      const dw = (now - c.wall) / 1000
      if (c.wall && dw > 0 && dw < 1 && st.time > c.t) c.rate = c.rate * 0.7 + ((st.time - c.t) / dw) * 0.3
      c.t = st.time; c.wall = now
    }
    return c.t + Math.min(0.25, ((now - c.wall) / 1000) * c.rate)
  }

  /** Radioactive ground: a sickly glow with a hazard ring, fading as the fallout decays. */
  private drawCraters(st: GameState, now: number) {
    if (!st.craters.length) return
    const { ctx, view } = this
    for (const c of st.craters) {
      const left = Math.max(0, Math.min(1, (c.until - st.time) / B.FALLOUT))
      const x = view.x + (c.x + 0.5) * view.k, y = view.y + (c.y + 0.5) * view.k, r = c.r * view.k
      if (x < -r || y < -r || x > this.cw + r || y > this.ch + r) continue
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(40,28,18,${0.55 * left})`)
      g.addColorStop(0.55, `rgba(120,160,40,${0.35 * left})`)
      g.addColorStop(1, 'rgba(160,220,60,0)')
      ctx.fillStyle = g
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
      if (r > 10) {
        ctx.globalAlpha = left * (0.45 + 0.25 * Math.sin(now / 300))
        ctx.strokeStyle = '#c8ff4a'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5])
        ctx.beginPath(); ctx.arc(x, y, r * 0.92, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1
      }
    }
  }

  /** Missiles arc over the map with a smoke trail; their target is marked so the victim can see it coming. */
  private drawMissiles(st: GameState, now: number) {
    if (!st.missiles.length) return
    const { ctx, view } = this
    const t = this.simTime(st, now)
    const me = this.scene.playerId
    for (const m of st.missiles) {
      const u = Math.max(0, Math.min(1, (t - m.t0) / m.dur))
      const d = Math.hypot(m.x1 - m.x0, m.y1 - m.y0)
      const lift = Math.min(160, d * 0.35)
      const at = (q: number): [number, number] => [view.x + (m.x0 + (m.x1 - m.x0) * q + 0.5) * view.k, view.y + (m.y0 + (m.y1 - m.y0) * q + 0.5) * view.k - Math.sin(q * Math.PI) * lift * view.k]
      if (u <= 0 && t < m.t0) continue // a later warhead of the same launch
      const big = WEAPON_INFO[m.weapon].size > 0 || m.weapon === 'airdrop'
      const color = st.empires[m.owner].color
      // target marker
      const tx = view.x + (m.x1 + 0.5) * view.k, ty = view.y + (m.y1 + 0.5) * view.k
      const rr = Math.max(6, blastRadius(st, m.owner, m.weapon) * view.k)
      const danger = st.owner[m.y1 * this.scene.world.w + m.x1] === me + 1
      ctx.strokeStyle = danger ? '#ff4d4d' : 'rgba(255,255,255,0.7)'; ctx.lineWidth = danger ? 2 : 1.2
      ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(now / (danger ? 120 : 250)))
      ctx.setLineDash([6, 4]); ctx.lineDashOffset = now / 40
      ctx.beginPath(); ctx.arc(tx, ty, rr, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([])
      ctx.beginPath(); ctx.moveTo(tx - 5, ty); ctx.lineTo(tx + 5, ty); ctx.moveTo(tx, ty - 5); ctx.lineTo(tx, ty + 5); ctx.stroke()
      ctx.globalAlpha = 1
      if (m.weapon === 'laser') {
        // a beam from the sky, widening until it burns through
        const g = ctx.createLinearGradient(tx - 14, 0, tx + 14, 0)
        g.addColorStop(0, 'rgba(125,255,234,0)'); g.addColorStop(0.5, `rgba(235,255,252,${0.4 + u * 0.6})`); g.addColorStop(1, 'rgba(125,255,234,0)')
        ctx.fillStyle = g; ctx.fillRect(tx - 14, 0, 28, ty)
        continue
      }
      // trail
      ctx.lineCap = 'round'
      for (let i = 0; i < 18; i++) {
        const q0 = u - (i + 1) * 0.02, q1 = u - i * 0.02
        if (q1 <= 0) break
        const [ax, ay] = at(Math.max(0, q0)), [bx, by] = at(q1)
        ctx.strokeStyle = i < 2 ? '#ffd27a' : 'rgba(220,220,220,1)'
        ctx.globalAlpha = (1 - i / 18) * 0.7
        ctx.lineWidth = (big ? 3.2 : 2) * (1 + i * 0.08)
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke()
      }
      ctx.globalAlpha = 1
      const [hx, hy] = at(u)
      if (m.weapon === 'airdrop') {
        // transport plane, nose toward the target
        const [px, py] = at(Math.max(0, u - 0.02))
        ctx.save(); ctx.translate(hx, hy); ctx.rotate(Math.atan2(hy - py, hx - px))
        ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2
        ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(3, 2); ctx.lineTo(-1, 9); ctx.lineTo(-4, 9); ctx.lineTo(-2, 2); ctx.lineTo(-7, 2); ctx.lineTo(-9, 4); ctx.lineTo(-10, 4)
        ctx.lineTo(-9, 0); ctx.lineTo(-10, -4); ctx.lineTo(-9, -4); ctx.lineTo(-7, -2); ctx.lineTo(-2, -2); ctx.lineTo(-4, -9); ctx.lineTo(-1, -9); ctx.lineTo(3, -2); ctx.closePath()
        ctx.fill(); ctx.stroke(); ctx.restore()
        continue
      }
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(hx, hy, big ? 4.5 : 3, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx, hy, big ? 2.2 : 1.4, 0, Math.PI * 2); ctx.fill()
    }
  }

  /** Detonations: flash, fireball, shockwave, then a smoke ring. Sized to the weapon, not the zoom. */
  private drawBlasts(now: number) {
    const { ctx, view } = this
    this.blasts = this.blasts.filter((b) => now - b.t0 < 2600)
    for (const b of this.blasts) {
      const t = (now - b.t0) / 2600
      const x = view.x + (b.x + 0.5) * view.k, y = view.y + (b.y + 0.5) * view.k
      const r = Math.max(5, b.r * view.k)
      if (display.flash && b.w && t < 0.06) {
        ctx.globalAlpha = (1 - t / 0.06) * (b.w === 2 ? 0.75 : 0.4)
        ctx.fillStyle = b.tint ?? '#fffbe8'; ctx.fillRect(0, 0, this.cw, this.ch)
      }
      if (b.tint) {
        // energy weapons: a coloured burst with rings, no fireball or smoke
        const q = Math.min(1, t / 0.5), R = r * (0.3 + 0.7 * (1 - (1 - q) ** 3)), fade = Math.max(0, 1 - t * 1.3)
        const hex = (a: number) => b.tint + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')
        const e = ctx.createRadialGradient(x, y, 0, x, y, R)
        e.addColorStop(0, `rgba(255,255,255,${fade * 0.9})`); e.addColorStop(0.4, hex(fade * 0.6)); e.addColorStop(1, hex(0))
        ctx.globalAlpha = 1; ctx.fillStyle = e; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = b.tint; ctx.lineWidth = 2.5
        for (let i = 0; i < 3; i++) { ctx.globalAlpha = Math.max(0, fade * (1 - i * 0.28)); ctx.beginPath(); ctx.arc(x, y, Math.max(0, R * (1 - i * 0.24)), 0, Math.PI * 2); ctx.stroke() }
        ctx.globalAlpha = 1
        continue
      }
      const fire = Math.min(1, t / 0.12)
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * (0.4 + fire * 0.75))
      g.addColorStop(0, `rgba(255,255,235,${Math.max(0, 1 - t * 1.6)})`)
      g.addColorStop(0.35, `rgba(255,190,80,${Math.max(0, 0.95 - t * 1.4)})`)
      g.addColorStop(0.75, `rgba(230,80,30,${Math.max(0, 0.7 - t * 1.1)})`)
      g.addColorStop(1, 'rgba(60,30,20,0)')
      ctx.globalAlpha = 1; ctx.fillStyle = g
      ctx.beginPath(); ctx.arc(x, y, r * (0.4 + fire * 0.75), 0, Math.PI * 2); ctx.fill()
      const sw = Math.min(1, t / 0.45)
      ctx.globalAlpha = Math.max(0, 1 - sw)
      ctx.strokeStyle = '#fff3d0'; ctx.lineWidth = 2 + (b.w ? 3 : 1) * (1 - sw)
      ctx.beginPath(); ctx.arc(x, y, r * (0.5 + sw * 1.8), 0, Math.PI * 2); ctx.stroke()
      if (t > 0.15) {
        const sm = (t - 0.15) / 0.85
        ctx.globalAlpha = 0.45 * (1 - sm)
        ctx.fillStyle = '#4a4440'
        for (let i = 0; i < 8; i++) {
          const a = i * 0.785 + b.x
          ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * (0.6 + sm * 0.5), y + Math.sin(a) * r * (0.6 + sm * 0.5) - sm * r * 0.4, r * (0.22 + sm * 0.2), 0, Math.PI * 2); ctx.fill()
        }
      }
      ctx.globalAlpha = 1
    }
  }

  /** Launch reticle: blast radius at the cursor, and enemy air defence that covers it. */
  private drawAim(st: GameState, now: number) {
    const a = this.scene.aiming
    if (!a || a.x < 0) return
    const { ctx, view } = this
    ctx.save()
    ctx.setLineDash([4, 4])
    for (const b of st.byType.sam) {
      if (b.owner === this.scene.playerId) continue
      const bx = view.x + (b.x + 0.5) * view.k, by = view.y + (b.y + 0.5) * view.k, R0 = rangeOf(st, b.owner, 'sam', b.level), R = R0 * view.k
      if (b.off > st.time) continue
      if (bx < -R || by < -R || bx > this.cw + R || by > this.ch + R) continue
      const covers = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 <= R0 ** 2
      ctx.strokeStyle = covers ? 'rgba(127,211,255,0.95)' : 'rgba(127,211,255,0.35)'; ctx.lineWidth = covers ? 2 : 1
      ctx.beginPath(); ctx.arc(bx, by, R, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.setLineDash([])
    const x = view.x + (a.x + 0.5) * view.k, y = view.y + (a.y + 0.5) * view.k
    const r = Math.max(6, blastRadius(st, this.scene.playerId, a.weapon) * view.k)
    ctx.fillStyle = 'rgba(255,80,60,0.16)'; ctx.strokeStyle = '#ff5a3c'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    const s = 9 + Math.sin(now / 150) * 2
    ctx.beginPath()
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * (r + 3), y + dy * (r + 3)); ctx.lineTo(x + dx * (r + 3 + s), y + dy * (r + 3 + s)) }
    ctx.stroke()
    ctx.restore()
  }

  // ---- fronts, vfx ---------------------------------------------------------

  /** Crossed swords for a front marker. */
  private swords(x: number, y: number, s: number, color: string) {
    const { ctx } = this
    ctx.save()
    ctx.translate(x, y)
    ctx.lineCap = 'round'
    for (const dir of [1, -1]) {
      ctx.save()
      ctx.rotate(dir * Math.PI / 4)
      ctx.strokeStyle = 'rgba(10,14,24,0.85)'; ctx.lineWidth = s * 0.34
      ctx.beginPath(); ctx.moveTo(0, -s * 0.62); ctx.lineTo(0, s * 0.5); ctx.stroke()
      ctx.strokeStyle = color; ctx.lineWidth = s * 0.16
      ctx.beginPath(); ctx.moveTo(0, -s * 0.6); ctx.lineTo(0, s * 0.3); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(-s * 0.2, s * 0.3); ctx.lineTo(s * 0.2, s * 0.3); ctx.stroke()
      ctx.restore()
    }
    ctx.restore()
  }

  /** Fronts: a faint area over the fighting plus a compact swords-and-troops marker that glides. */
  private drawAttacks(st: GameState) {
    const { ctx, view } = this
    const live = new Set<number>()
    for (const a of st.attacks) {
      if (a.lx < 0) continue
      live.add(a.id)
      let m = this.fronts.get(a.id)
      if (!m) { m = { x: a.lx, y: a.ly, r: a.lr }; this.fronts.set(a.id, m) }
      m.x += (a.lx - m.x) * 0.05; m.y += (a.ly - m.y) * 0.05; m.r += (a.lr - m.r) * 0.05
      const mine = a.attacker === this.scene.playerId
      const incoming = a.target === this.scene.playerId
      // Rival expansion into empty land is noise; rival wars show only up close.
      if (!mine && !incoming && (a.target < 0 || view.k < 2.5)) continue
      const x = view.x + (m.x + 0.5) * view.k, y = view.y + (m.y + 0.5) * view.k
      const r = Math.max(8, Math.min(140, (m.r + 3) * view.k))
      if (x < -r - 60 || y < -r - 60 || x > this.cw + r + 60 || y > this.ch + r + 60) continue
      const col = incoming ? '#ff6b6e' : mine ? '#ffffff' : st.empires[a.attacker].color
      ctx.save()
      if (mine || incoming) {
        ctx.globalAlpha = 0.07
        ctx.fillStyle = incoming ? '#ff3b3f' : '#ffffff'
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
        ctx.globalAlpha = 0.28
        ctx.strokeStyle = col; ctx.lineWidth = 1.2
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke()
        ctx.globalAlpha = 1
        const txt = fmt(a.troops)
        ctx.font = `800 12px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
        const tw = ctx.measureText(txt).width
        const bx = x - (tw + 24) / 2, by = y - r - 12
        ctx.fillStyle = incoming ? 'rgba(90,16,20,0.88)' : 'rgba(14,18,28,0.82)'
        ctx.beginPath(); ctx.roundRect(bx, by - 10, tw + 26, 20, 10); ctx.fill()
        this.swords(bx + 11, by, 11, incoming ? '#ffb0b2' : '#e8ecf4')
        ctx.fillStyle = incoming ? '#ffd0d1' : '#ffffff'
        ctx.fillText(txt, bx + 21, by + 0.5)
      } else {
        ctx.globalAlpha = 0.75
        this.swords(x, y, 9, col)
      }
      ctx.restore()
    }
    for (const id of this.fronts.keys()) if (!live.has(id)) this.fronts.delete(id)
    this.drawThreats(st)
  }

  /**
   * Attacks on the player and hostile boats that are off screen get an arrow at the screen edge,
   * pointing at them, with their troop count: nothing sneaks up unseen.
   */
  private drawThreats(st: GameState) {
    const { ctx, view } = this
    const me = this.scene.playerId
    const items: { x: number; y: number; n: number; boat: boolean }[] = []
    for (const a of st.attacks) if (a.target === me && a.lx >= 0) items.push({ x: a.lx, y: a.ly, n: a.troops, boat: false })
    for (const b of st.boats) if (b.target === me) items.push({ x: b.x, y: b.y, n: b.troops, boat: true })
    // Keep clear of the HUD: top bar above, dock below.
    const L = 22, R = this.cw - 22, T = 78, Bt = this.ch - 130
    if (R <= L || Bt <= T) return
    const cx = this.cw / 2, cy = (T + Bt) / 2
    for (const it of items) {
      const sx = view.x + it.x * view.k, sy = view.y + it.y * view.k
      if (sx >= 0 && sy >= 0 && sx <= this.cw && sy <= this.ch) continue
      const dx = sx - cx, dy = sy - cy
      const t = Math.min((dx > 0 ? R - cx : L - cx) / (dx || 1e-9), (dy > 0 ? Bt - cy : T - cy) / (dy || 1e-9))
      const x = cx + dx * t, y = cy + dy * t
      const ang = Math.atan2(dy, dx)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(ang)
      ctx.fillStyle = '#e5484d'
      ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(8, -7); ctx.lineTo(8, 7); ctx.closePath(); ctx.fill()
      ctx.restore()
      ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(90,16,20,0.92)'; ctx.fill()
      ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 1.5; ctx.stroke()
      ctx.font = `800 10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillStyle = '#fff'; ctx.fillText(it.boat ? '⛵' : '!', x, y + 0.5)
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,14,24,0.9)'
      const label = fmt(it.n)
      const ly = y + (y > cy ? -19 : 19)
      ctx.strokeText(label, x, ly); ctx.fillStyle = '#ffb0b2'; ctx.fillText(label, x, ly)
    }
  }

  // ---- minimap -------------------------------------------------------------

  /** Whole-world thumbnail with the current view outlined. */
  paintMinimap(ctx: CanvasRenderingContext2D, mw: number, mh: number) {
    const { w, h, land } = this.scene.world
    const own = this.pal.length ? this.scene.state?.owner : undefined // no colours before the first frame
    const W = ctx.canvas.width, H = ctx.canvas.height
    if (this.mini?.width !== W || this.mini.height !== H) this.mini = ctx.createImageData(W, H)
    const px = new Uint32Array(this.mini.data.buffer)
    for (let y = 0, i = 0; y < H; y++) {
      const row = Math.floor(((y + 0.5) * h) / H) * w
      for (let x = 0; x < W; x++, i++) {
        const p = row + Math.floor(((x + 0.5) * w) / W)
        const v = own ? own[p] : 0
        if (v) { const c = this.pal[v]; px[i] = (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0] }
        else px[i] = land[p] ? 0xff6f8a72 : 0xff7c4c1d
      }
    }
    ctx.putImageData(this.mini, 0, 0)
    const sx = mw / w, sy = mh / h
    const x0 = (-this.view.x / this.view.k) * sx, y0 = (-this.view.y / this.view.k) * sy
    const vw = (this.cw / this.view.k) * sx, vh = (this.ch / this.view.k) * sy
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3; ctx.strokeRect(x0, y0, vw, vh)
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.strokeRect(x0, y0, vw, vh)
  }

  /** Centre the view on a world point at the current zoom. */
  centerOn(x: number, y: number) {
    this.fly = null
    this.view.x = this.cw / 2 - x * this.view.k
    this.view.y = this.ch / 2 - y * this.view.k
    this.clamp()
  }

  private drawRings(now: number) {
    const { ctx, view } = this
    this.rings = this.rings.filter((r) => now - r.t0 < r.dur)
    for (const r of this.rings) {
      const t = (now - r.t0) / r.dur
      if (t < 0) continue
      const x = view.x + (r.x + 0.5) * view.k, y = view.y + (r.y + 0.5) * view.k
      const rad = Math.max(4, r.r0 * view.k) * (1 + t * 1.2)
      ctx.globalAlpha = (1 - t) * 0.8
      ctx.strokeStyle = r.color; ctx.lineWidth = 2.5 * (1 - t) + 0.5
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  private drawFloaters(now: number) {
    const { ctx, view } = this
    this.floaters = this.floaters.filter((f) => now - f.t0 < 1500)
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
    for (const f of this.floaters) {
      const t = (now - f.t0) / 1500
      const x = view.x + (f.x + 0.5) * view.k, y = view.y + (f.y + 0.5) * view.k - 8 - (1 - (1 - t) ** 3) * 26
      ctx.font = `800 ${f.big ? 15 : 11}px ${FONT}`
      ctx.globalAlpha = t < 0.65 ? Math.min(1, t * 8) : 1 - (t - 0.65) / 0.35
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,14,24,0.85)'; ctx.strokeText(f.text, x, y)
      ctx.fillStyle = f.color; ctx.fillText(f.text, x, y)
    }
    ctx.globalAlpha = 1
  }

  /** Defence-post fire: thin arcing tracer, then a small puff scaled to the zoom (never map-covering). */
  private drawVfx(now: number) {
    const { ctx, view } = this
    if (view.k < 0.7) { this.shots.length = 0; this.booms.length = 0; return }
    const live: Shot[] = []
    const scale = Math.max(1, Math.min(3.2, view.k * 0.7))
    for (const s of this.shots) {
      const t = (now - s.t0) / 420
      if (t < 0) { live.push(s); continue }
      if (t >= 1) {
        const bx = view.x + s.x1 * view.k, by = view.y + s.y1 * view.k
        if (bx > 0 && by > 0 && bx < this.cw && by < this.ch) sound.play('boom')
        if (this.booms.length < 100) this.booms.push({ x: s.x1, y: s.y1, t0: now, sparks: [0, 1, 2].map((i) => [Math.cos(i * 2.1 + s.x1), Math.sin(i * 2.1 + s.y1)] as [number, number]) })
        continue
      }
      live.push(s)
      const d = Math.hypot(s.x1 - s.x0, s.y1 - s.y0)
      const at = (u: number): [number, number] => [view.x + (s.x0 + (s.x1 - s.x0) * u + 0.5) * view.k, view.y + (s.y0 + (s.y1 - s.y0) * u + 0.5) * view.k - Math.sin(u * Math.PI) * d * 0.22 * view.k]
      const [x, y] = at(t), [tx, ty] = at(Math.max(0, t - 0.12))
      ctx.strokeStyle = s.color; ctx.lineWidth = 1.4; ctx.globalAlpha = 0.85
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke(); ctx.globalAlpha = 1
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 1.3 * Math.min(2, scale), 0, Math.PI * 2); ctx.fill()
    }
    this.shots = live
    this.booms = this.booms.filter((b) => now - b.t0 < 420)
    for (const b of this.booms) {
      const t = (now - b.t0) / 420
      const x = view.x + (b.x + 0.5) * view.k, y = view.y + (b.y + 0.5) * view.k
      const r = (1 + t * 2.6) * scale
      ctx.globalAlpha = 1 - t
      ctx.fillStyle = t < 0.3 ? '#fff6d0' : '#ffa24a'
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
      ctx.strokeStyle = '#ff6a2a'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#ffd77a'
      for (const [dx, dy] of b.sparks) ctx.fillRect(x + dx * r * 2.2 - 0.75, y + dy * r * 2.2 - 0.75, 1.5, 1.5)
      ctx.globalAlpha = 1
    }
  }
}
