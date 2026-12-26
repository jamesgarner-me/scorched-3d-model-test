export class GameAudio {
  private ctx: AudioContext | null = null
  enabled = true

  private ensure(): AudioContext | null {
    if (!this.enabled) return null
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as typeof window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      if (!Ctor) return null
      this.ctx = new Ctor()
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (!on && this.ctx) void this.ctx.suspend()
    if (on && this.ctx) void this.ctx.resume()
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    gain = 0.08,
    slide = 0,
  ): void {
    const ctx = this.ensure()
    if (!ctx) return
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = type
    osc.frequency.value = freq
    if (slide !== 0)
      osc.frequency.linearRampToValueAtTime(freq + slide, ctx.currentTime + dur)
    g.gain.value = gain
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur)
    osc.connect(g)
    g.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + dur)
  }

  private noise(dur: number, gain = 0.12, hp = 400): void {
    const ctx = this.ensure()
    if (!ctx) return
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = 'highpass'
    filter.frequency.value = hp
    const g = ctx.createGain()
    g.gain.value = gain
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur)
    src.connect(filter)
    filter.connect(g)
    g.connect(ctx.destination)
    src.start()
  }

  fire(): void {
    this.tone(140, 0.18, 'sawtooth', 0.09, -80)
    this.noise(0.12, 0.08, 200)
  }

  flight(): void {
    this.tone(420, 0.08, 'triangle', 0.03, -40)
  }

  impact(water: boolean): void {
    if (water) {
      this.noise(0.28, 0.1, 800)
      this.tone(220, 0.2, 'sine', 0.05, -90)
    } else {
      this.noise(0.22, 0.12, 180)
      this.tone(90, 0.25, 'square', 0.06, -40)
    }
  }

  explosion(): void {
    this.noise(0.45, 0.16, 80)
    this.tone(70, 0.4, 'sawtooth', 0.08, -50)
  }

  destruction(): void {
    this.noise(0.9, 0.2, 60)
    this.tone(55, 0.8, 'sawtooth', 0.1, -30)
    this.tone(110, 0.5, 'square', 0.05, -70)
  }
}

export const audio = new GameAudio()
