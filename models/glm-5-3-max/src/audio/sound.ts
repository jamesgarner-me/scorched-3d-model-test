/**
 * Synthesised sound effects via WebAudio — firing, flight, impact, explosion,
 * destruction, splash and UI blips. No audio assets; the AudioContext is
 * created lazily on the first user gesture to satisfy autoplay policies.
 */
import { tuning } from '../game/tuning'

class SoundEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null
  private whoosh: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null =
    null
  enabled = true

  /** Call from a user gesture (pointerdown/keydown). Safe to call repeatedly. */
  ensure(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    try {
      this.ctx = new AudioContext()
    } catch {
      return
    }
    this.master = this.ctx.createGain()
    this.master.gain.value = tuning.get('volume')
    this.master.connect(this.ctx.destination)
    const len = this.ctx.sampleRate * 2
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
    const data = this.noiseBuf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  }

  setVolume(v: number): void {
    if (this.master) this.master.gain.value = v
  }

  private ready(): boolean {
    return this.enabled && this.ctx !== null && this.ctx.state === 'running'
  }

  private tone(
    freq: number,
    freqEnd: number,
    dur: number,
    gain: number,
    type: OscillatorType = 'sine',
    delay = 0,
  ): void {
    if (!this.ctx || !this.master) return
    const t0 = this.ctx.currentTime + delay
    const osc = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t0)
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur)
    g.gain.setValueAtTime(0, t0)
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    osc.connect(g).connect(this.master)
    osc.start(t0)
    osc.stop(t0 + dur + 0.05)
  }

  private noise(
    dur: number,
    gain: number,
    filter: BiquadFilterType,
    freq: number,
    freqEnd: number,
    delay = 0,
    q = 0.8,
  ): void {
    if (!this.ctx || !this.master || !this.noiseBuf) return
    const t0 = this.ctx.currentTime + delay
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuf
    src.loop = true
    const f = this.ctx.createBiquadFilter()
    f.type = filter
    f.Q.value = q
    f.frequency.setValueAtTime(freq, t0)
    f.frequency.exponentialRampToValueAtTime(Math.max(10, freqEnd), t0 + dur)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, t0)
    g.gain.linearRampToValueAtTime(gain, t0 + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    src.connect(f).connect(g).connect(this.master)
    src.start(t0)
    src.stop(t0 + dur + 0.05)
  }

  fire(power: number): void {
    if (!this.ready()) return
    const p = 0.4 + (power / 100) * 0.6
    this.tone(120 * p, 38, 0.3, 0.5 * p)
    this.noise(0.16, 0.28 * p, 'highpass', 700, 1800)
  }

  whooshStart(): void {
    if (!this.ready() || !this.ctx || !this.master || !this.noiseBuf || this.whoosh) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuf
    src.loop = true
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 1.4
    filter.frequency.value = 500
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0, this.ctx.currentTime)
    gain.gain.linearRampToValueAtTime(0.09, this.ctx.currentTime + 0.25)
    src.connect(filter).connect(gain).connect(this.master)
    src.start()
    this.whoosh = { src, gain, filter }
  }

  whooshSetIntensity(speed: number): void {
    if (this.whoosh) this.whoosh.filter.frequency.value = 300 + speed * 26
  }

  whooshStop(): void {
    if (!this.whoosh || !this.ctx) return
    const { src, gain } = this.whoosh
    const t = this.ctx.currentTime
    gain.gain.cancelScheduledValues(t)
    gain.gain.setValueAtTime(gain.gain.value, t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2)
    src.stop(t + 0.3)
    this.whoosh = null
  }

  impact(): void {
    if (!this.ready()) return
    this.tone(70, 32, 0.22, 0.5)
    this.noise(0.28, 0.4, 'lowpass', 500, 120)
  }

  explosion(scale = 1): void {
    if (!this.ready()) return
    this.tone(110 * (1 / scale), 26, 0.55 * scale, 0.7)
    this.noise(0.7 * scale, 0.7, 'lowpass', 1100 / scale, 70)
    this.noise(0.2, 0.3, 'highpass', 900, 2500)
  }

  destruction(): void {
    if (!this.ready()) return
    this.explosion(2.1)
    this.noise(2.6, 0.4, 'lowpass', 220, 45, 0.12)
    for (let i = 0; i < 5; i++) {
      this.noise(0.12, 0.22, 'bandpass', 1400 + i * 500, 500, 0.15 + i * 0.12, 2)
    }
    this.tone(52, 24, 1.8, 0.4, 'triangle', 0.05)
  }

  splash(): void {
    if (!this.ready()) return
    this.noise(0.5, 0.4, 'bandpass', 950, 260, 0, 1.2)
    this.noise(0.3, 0.2, 'highpass', 1600, 3000)
  }

  turn(): void {
    if (!this.ready()) return
    this.tone(520, 660, 0.09, 0.12, 'sine')
  }

  win(): void {
    if (!this.ready()) return
    this.tone(392, 392, 0.16, 0.2, 'triangle')
    this.tone(523, 523, 0.16, 0.2, 'triangle', 0.14)
    this.tone(659, 659, 0.34, 0.22, 'triangle', 0.28)
  }

  ui(): void {
    if (!this.ready()) return
    this.tone(760, 620, 0.05, 0.08, 'square')
  }

  charge(): void {
    if (!this.ready()) return
    this.tone(160, 320, 0.5, 0.06, 'sawtooth')
  }
}

export const sound = new SoundEngine()
