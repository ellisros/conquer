import type { World } from '../world/types'

const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`

/**
 * Owned land is the country colour laid over the terrain, outlined with a solid darker border;
 * borders facing another country are darker still. Freshly captured pixels glow, then settle.
 */
const FRAG = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D;
uniform usampler2D uMap; uniform sampler2D uBase, uPal;
uniform ivec2 uSize; uniform vec2 uOrigin; uniform float uStep, uHeight, uTick, uTime;
out vec4 o;
float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 at(ivec2 p) {
  if (p.x < 0 || p.y < 0 || p.x >= uSize.x || p.y >= uSize.y) return vec3(.114, .298, .486);
  vec4 b = texelFetch(uBase, p, 0);
  uvec2 m = texelFetch(uMap, p, 0).rg;
  uint v = m.r;
  if (v == 0u) {
    if (b.a < .5 && uTime >= 0.) { // sunlight twinkling on the sea
      float ph = hash(vec3(p, 1.));
      float t = uTime * .35 + ph * 40.;
      if (hash(vec3(p, floor(t))) > .996) return b.rgb + .16 * sin(fract(t) * 3.1416);
    }
    return b.rgb;
  }
  uint l = p.x > 0 ? texelFetch(uMap, p - ivec2(1, 0), 0).r : 0u, r = p.x < uSize.x - 1 ? texelFetch(uMap, p + ivec2(1, 0), 0).r : 0u;
  uint u = p.y > 0 ? texelFetch(uMap, p - ivec2(0, 1), 0).r : 0u, d = p.y < uSize.y - 1 ? texelFetch(uMap, p + ivec2(0, 1), 0).r : 0u;
  vec4 c = texelFetch(uPal, ivec2(int(v), 0), 0);
  vec3 col;
  if (l == v && r == v && u == v && d == v) col = mix(b.rgb, c.rgb, c.a);
  else {
    bool foreign = (l != 0u && l != v) || (r != 0u && r != v) || (u != 0u && u != v) || (d != 0u && d != v);
    col = c.rgb * (foreign ? .52 : .72);
  }
  if (m.g > 0u) {
    float f = 1. - mod(uTick - float(m.g) + 255., 255.) / 12.;
    if (f > 0.) col = mix(col, mix(c.rgb, vec3(1), .68), f * f * .9);
  }
  return col;
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);
  // Zoomed out past one map pixel per screen pixel: average a small grid so borders don't flicker.
  int n = uStep <= 1.05 ? 1 : uStep <= 2. ? 2 : 3;
  vec3 sum = vec3(0);
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++)
    sum += at(ivec2(floor(uOrigin + (px - .5 + (vec2(x, y) + .5) / float(n)) * uStep)));
  o = vec4(sum / float(n * n), 1);
}`

const BAND = 32
/** Capture stamps run 1..255 at this rate, so the shader can fade the glow smoothly. */
const TICKS = 20
const GLOW = 12

/**
 * The map itself, drawn by a shader: who owns each pixel and when it was captured live in one small
 * texture, colours in another. Changing hands costs two bytes; tint, borders and glow are free.
 */
export class MapLayer {
  readonly canvas = document.createElement('canvas')
  readonly ok: boolean
  private gl: WebGL2RenderingContext | null
  private prog: WebGLProgram | null = null
  private u: Record<string, WebGLUniformLocation | null> = {}
  /** owner, capture stamp per pixel */
  private data: Uint8Array
  private bands: Uint8Array
  private pal = new Uint8Array(256 * 4)
  private palDirty = true
  /** captures whose glow still has to be cleared before the stamp clock wraps */
  private hot: { p: number; tick: number }[] = []
  private sweepAt = 0

  constructor(private world: World, private base: Uint32Array) {
    this.data = new Uint8Array(world.w * world.h * 2)
    this.bands = new Uint8Array(Math.ceil(world.h / BAND)).fill(1)
    this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' })
    this.ok = !!this.gl
    if (!this.gl) return
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.prog = null })
    this.canvas.addEventListener('webglcontextrestored', () => this.init())
    this.init()
  }

  private init() {
    const gl = this.gl!
    const { w, h, land } = this.world
    const prog = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const sh = gl.createShader(type)!
      gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Map shader: ${gl.getShaderInfoLog(sh)}`)
    }
    gl.linkProgram(prog); gl.useProgram(prog)
    for (const n of ['uMap', 'uBase', 'uPal', 'uSize', 'uOrigin', 'uStep', 'uHeight', 'uTick', 'uTime']) this.u[n] = gl.getUniformLocation(prog, n)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    for (let unit = 0; unit < 3; unit++) {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    }
    gl.activeTexture(gl.TEXTURE0); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8UI, w, h)
    // Terrain, with alpha marking land so the shader can animate the sea only.
    const rgba = new Uint8Array(this.base.slice().buffer)
    for (let i = 0; i < land.length; i++) if (!land[i]) rgba[i * 4 + 3] = 0
    gl.activeTexture(gl.TEXTURE1); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
    gl.activeTexture(gl.TEXTURE2); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 1)
    gl.uniform1i(this.u.uMap, 0); gl.uniform1i(this.u.uBase, 1); gl.uniform1i(this.u.uPal, 2)
    gl.uniform2i(this.u.uSize, w, h)
    this.bands.fill(1); this.palDirty = true
    this.prog = prog
  }

  /** Colour and tint strength (0..1) of the country stored as `v` (empire id + 1). */
  tint(v: number, r: number, g: number, b: number, a: number) {
    const i = v * 4, al = Math.round(a * 255)
    const { pal } = this
    if (pal[i] === r && pal[i + 1] === g && pal[i + 2] === b && pal[i + 3] === al) return
    pal[i] = r; pal[i + 1] = g; pal[i + 2] = b; pal[i + 3] = al
    this.palDirty = true
  }

  /** Copies the whole ownership map, without glow. */
  setAll(owner: Uint8Array | null) {
    const { data } = this
    if (owner) for (let i = 0; i < owner.length; i++) { data[i * 2] = owner[i]; data[i * 2 + 1] = 0 }
    else data.fill(0)
    this.hot = []
    this.bands.fill(1)
  }

  setPixels(owner: Uint8Array, changed: number[], nowMs: number, glow: boolean) {
    const { data, bands } = this
    const row = this.world.w * BAND
    const tick = Math.floor((nowMs / 1000) * TICKS)
    const stamp = glow ? (tick % 255) + 1 : 0
    for (const p of changed) {
      data[p * 2] = owner[p]; data[p * 2 + 1] = stamp
      bands[(p / row) | 0] = 1
      if (glow) this.hot.push({ p, tick })
    }
  }

  /** Forgets old stamps once a second: left alone they would glow again when the clock wraps. */
  private sweep(nowMs: number) {
    if (nowMs < this.sweepAt) return
    this.sweepAt = nowMs + 1000
    const tick = Math.floor((nowMs / 1000) * TICKS)
    const row = this.world.w * BAND
    let i = 0
    for (; i < this.hot.length && tick - this.hot[i].tick > GLOW; i++) {
      const h = this.hot[i], k = h.p * 2 + 1
      if (this.data[k] === (h.tick % 255) + 1) { this.data[k] = 0; this.bands[(h.p / row) | 0] = 1 }
    }
    if (i) this.hot = this.hot.slice(i)
  }

  /** Draws the view (CSS px: origin x/y, scale k) at device resolution. */
  render(nowMs: number, view: { x: number; y: number; k: number }, cw: number, ch: number, dpr: number, sparkle: boolean) {
    const gl = this.gl
    if (!gl || !this.prog) return
    const { w, h } = this.world
    this.sweep(nowMs)
    const W = Math.round(cw * dpr), H = Math.round(ch * dpr)
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H }
    gl.viewport(0, 0, W, H)
    gl.activeTexture(gl.TEXTURE0)
    for (let b = 0; b < this.bands.length; b++) {
      if (!this.bands[b]) continue
      let e = b
      while (e < this.bands.length && this.bands[e]) this.bands[e++] = 0
      const y0 = b * BAND, y1 = Math.min(h, e * BAND)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, w, y1 - y0, gl.RG_INTEGER, gl.UNSIGNED_BYTE, this.data, y0 * w * 2)
      b = e
    }
    if (this.palDirty) {
      gl.activeTexture(gl.TEXTURE2)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pal)
      this.palDirty = false
    }
    gl.uniform2f(this.u.uOrigin, -view.x / view.k, -view.y / view.k)
    gl.uniform1f(this.u.uStep, 1 / (view.k * dpr))
    gl.uniform1f(this.u.uHeight, H)
    gl.uniform1f(this.u.uTick, (((nowMs / 1000) * TICKS) % 255) + 1)
    gl.uniform1f(this.u.uTime, sparkle ? (nowMs / 1000) % 3600 : -1)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  destroy() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext()
    this.prog = null
  }
}
