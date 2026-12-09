/**
 * All game audio is synthesised with Web Audio: no files to load, and every sound is short,
 * soft and pitched to sit together. A small generative score plays underneath at low volume.
 */

export type Sfx =
  | 'click' | 'select' | 'attack' | 'capture' | 'boom' | 'build' | 'coin' | 'alert'
  | 'goal' | 'rank' | 'conquer' | 'annex' | 'boat' | 'land' | 'error' | 'victory' | 'defeat' | 'hire' | 'spawn' | 'launch' | 'nuke' | 'intercept' | 'siren'

export interface AudioSettings { master: number; sfx: number; music: number; muted: boolean }

const KEY = 'conquer.audio.v1'
const DEFAULTS: AudioSettings = { master: 0.8, sfx: 0.8, music: 0.35, muted: false }

class Sound {
  settings: AudioSettings
  private ctx: AudioContext | null = null
  private out!: GainNode
  private sfxBus!: GainNode
  private musicBus!: GainNode
  private noise!: AudioBuffer
  private last = new Map<Sfx, number>()
  private musicTimer = 0
  private bar = 0
  private wantMusic = false

  constructor() {
    let saved: Partial<AudioSettings> = {}
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { /* defaults */ }
    this.settings = { ...DEFAULTS, ...saved }
  }

  /** Browsers only allow audio after a user gesture: call from input handlers. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    const ctx = new AC()
    this.ctx = ctx
    this.out = ctx.createGain()
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -18; comp.ratio.value = 4
    this.out.connect(comp).connect(ctx.destination)
    this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.out)
    this.musicBus = ctx.createGain(); this.musicBus.connect(this.out)
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.apply()
    if (this.wantMusic) this.startMusic()
  }

  set(patch: Partial<AudioSettings>) {
    this.settings = { ...this.settings, ...patch }
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)) } catch { /* not persisted */ }
    this.apply()
  }

  private apply() {
    if (!this.ctx) return
    const s = this.settings
    const t = this.ctx.currentTime
    this.out.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.05)
    this.sfxBus.gain.setTargetAtTime(s.sfx, t, 0.05)
    this.musicBus.gain.setTargetAtTime(s.music * 0.5, t, 0.3)
  }

  // ---- building blocks -----------------------------------------------------

  private tone(freq: number, dur: number, opts: { type?: OscillatorType; vol?: number; at?: number; to?: number; attack?: number; bus?: GainNode; filter?: number } = {}) {
    const ctx = this.ctx!
    const t = ctx.currentTime + (opts.at ?? 0)
    const o = ctx.createOscillator()
    o.type = opts.type ?? 'sine'
    o.frequency.setValueAtTime(freq, t)
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur)
    const g = ctx.createGain()
    const a = opts.attack ?? 0.005
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(opts.vol ?? 0.2, t + a)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    let node: AudioNode = o
    if (opts.filter) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.filter; o.connect(f); node = f }
    node.connect(g).connect(opts.bus ?? this.sfxBus)
    o.start(t); o.stop(t + dur + 0.05)
  }

  private hiss(dur: number, opts: { vol?: number; at?: number; freq?: number; q?: number; type?: BiquadFilterType } = {}) {
    const ctx = this.ctx!
    const t = ctx.currentTime + (opts.at ?? 0)
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const f = ctx.createBiquadFilter()
    f.type = opts.type ?? 'bandpass'; f.frequency.value = opts.freq ?? 800; f.Q.value = opts.q ?? 1
    const g = ctx.createGain()
    g.gain.setValueAtTime(opts.vol ?? 0.2, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    src.connect(f).connect(g).connect(this.sfxBus)
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05)
  }

  // ---- effects ---------------------------------------------------------------

  /** `pitch` (0..1) lets repeated sounds rise, e.g. capture ticks as a front speeds up. */
  play(name: Sfx, pitch = 0) {
    if (!this.ctx || this.settings.muted) return
    const now = performance.now()
    const gap: Partial<Record<Sfx, number>> = { capture: 110, boom: 90, coin: 150, alert: 2500, click: 40, attack: 250 }
    if (now - (this.last.get(name) ?? 0) < (gap[name] ?? 30)) return
    this.last.set(name, now)
    switch (name) {
      case 'click': this.tone(880, 0.05, { vol: 0.05, type: 'triangle' }); break
      case 'select': this.tone(520, 0.07, { vol: 0.06, type: 'triangle' }); this.tone(780, 0.08, { vol: 0.05, type: 'triangle', at: 0.04 }); break
      case 'capture': this.tone(300 + pitch * 500, 0.07, { vol: 0.035, type: 'triangle', to: 340 + pitch * 560 }); break
      case 'attack':
        this.tone(110, 0.25, { vol: 0.28, to: 55 }); this.hiss(0.12, { vol: 0.18, freq: 220, q: 0.8 })
        this.tone(110, 0.22, { vol: 0.2, to: 55, at: 0.12 }); break
      case 'boom': this.hiss(0.16, { vol: 0.08, freq: 500 + Math.random() * 300, q: 0.7 }); this.tone(90, 0.12, { vol: 0.06, to: 50 }); break
      case 'build': this.tone(170, 0.14, { vol: 0.22, to: 70 }); this.tone(1050, 0.12, { vol: 0.07, at: 0.08, type: 'triangle' }); this.tone(1400, 0.12, { vol: 0.05, at: 0.13, type: 'triangle' }); break
      case 'coin': this.tone(1320, 0.08, { vol: 0.06, type: 'triangle' }); this.tone(1760, 0.14, { vol: 0.06, at: 0.06, type: 'triangle' }); break
      case 'hire': this.tone(660, 0.08, { vol: 0.08, type: 'square', filter: 1800 }); this.tone(990, 0.12, { vol: 0.08, at: 0.07, type: 'square', filter: 1800 }); this.hiss(0.1, { vol: 0.08, freq: 3000, at: 0.02 }); break
      case 'alert': this.tone(660, 0.14, { vol: 0.09, type: 'square', filter: 1400 }); this.tone(440, 0.22, { vol: 0.09, type: 'square', filter: 1400, at: 0.16 }); break
      case 'error': this.tone(220, 0.12, { vol: 0.08, type: 'square', filter: 900 }); break
      case 'goal': [523, 659, 784].forEach((f, i) => this.tone(f, 0.18, { vol: 0.08, type: 'triangle', at: i * 0.07 })); break
      case 'rank': [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, { vol: 0.09, type: 'triangle', at: i * 0.08 })); this.hiss(0.6, { vol: 0.04, freq: 6000, type: 'highpass', at: 0.3 }); break
      case 'conquer':
        this.tone(98, 0.5, { vol: 0.25, to: 49 }); this.hiss(0.45, { vol: 0.12, freq: 300, q: 0.6 })
        ;[392, 494, 587, 784].forEach((f, i) => this.tone(f, 0.45, { vol: 0.07, type: 'sawtooth', filter: 2200, at: 0.12 + i * 0.05 })); break
      case 'annex': this.tone(330, 0.3, { vol: 0.08, type: 'triangle', to: 660 }); this.tone(990, 0.2, { vol: 0.05, type: 'triangle', at: 0.15 }); break
      case 'boat': this.tone(175, 0.5, { vol: 0.12, type: 'sawtooth', filter: 700, attack: 0.08 }); this.tone(233, 0.5, { vol: 0.08, type: 'sawtooth', filter: 700, attack: 0.08 }); break
      case 'land': this.hiss(0.35, { vol: 0.14, freq: 900, q: 0.5 }); this.tone(130, 0.2, { vol: 0.2, to: 65, at: 0.05 }); break
      case 'spawn': [262, 330, 392, 523].forEach((f, i) => this.tone(f, 0.35, { vol: 0.07, type: 'triangle', at: i * 0.06 })); break
      case 'victory': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.9, { vol: 0.1, type: 'triangle', at: i * 0.14 })); break
      case 'defeat': [392, 349, 311, 262].forEach((f, i) => this.tone(f, 0.8, { vol: 0.09, type: 'triangle', at: i * 0.22 })); break
      case 'launch': this.hiss(1.1, { vol: 0.16, freq: 700, q: 0.4, type: 'bandpass' }); this.tone(110, 1, { vol: 0.12, to: 320, type: 'sawtooth', filter: 900, attack: 0.15 }); break
      case 'nuke':
        this.tone(55, 2.2, { vol: 0.45, to: 28 }); this.hiss(2.6, { vol: 0.32, freq: 260, q: 0.4 })
        this.hiss(1.2, { vol: 0.18, freq: 1600, q: 0.5, at: 0.05 }); this.tone(80, 1.6, { vol: 0.2, to: 35, type: 'sawtooth', filter: 300, at: 0.1 }); break
      case 'intercept': this.tone(1400, 0.12, { vol: 0.07, type: 'square', filter: 3000, to: 700 }); this.hiss(0.3, { vol: 0.12, freq: 2200, q: 0.8, at: 0.08 }); break
      case 'siren': for (let i = 0; i < 3; i++) { this.tone(520, 0.32, { vol: 0.07, type: 'sawtooth', filter: 1500, to: 880, at: i * 0.6 }); this.tone(880, 0.26, { vol: 0.07, type: 'sawtooth', filter: 1500, to: 520, at: i * 0.6 + 0.32 }) } break
    }
  }

  // ---- music ---------------------------------------------------------------

  /** Slow pad chords (Am - F - C - G) with sparse pentatonic plucks: calm enough to play for an hour. */
  startMusic() {
    this.wantMusic = true
    if (!this.ctx || this.musicTimer) return
    const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [130.8, 196, 261.6], [196, 246.9, 293.7]]
    const PENTA = [440, 523.3, 587.3, 659.3, 784, 880]
    const barLen = 4.8
    const play = () => {
      if (!this.ctx) return
      const chord = CHORDS[this.bar % CHORDS.length]
      for (const f of chord) {
        this.tone(f, barLen + 1.5, { vol: 0.05, type: 'triangle', attack: 1.4, bus: this.musicBus, filter: 900 })
        this.tone(f / 2, barLen + 1.5, { vol: 0.035, type: 'sine', attack: 1.6, bus: this.musicBus })
      }
      const notes = 1 + Math.floor(Math.random() * 3)
      for (let i = 0; i < notes; i++) {
        this.tone(PENTA[Math.floor(Math.random() * PENTA.length)], 1.4, { vol: 0.025, type: 'sine', at: 0.6 + Math.random() * (barLen - 1.4), attack: 0.01, bus: this.musicBus })
      }
      this.bar++
    }
    play()
    this.musicTimer = window.setInterval(play, barLen * 1000)
  }

  stopMusic() {
    this.wantMusic = false
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = 0 }
  }
}

export const sound = new Sound()
