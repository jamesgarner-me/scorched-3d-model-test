import type { SoundEvent } from './game.ts'

export class AudioFX {
  ctx?: AudioContext
  muted = false
  running = new Set<AudioScheduledSourceNode>()
  unlock() {
    if (this.muted || !window.AudioContext) return
    this.ctx ??= new AudioContext()
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }
  stop() {
    this.running.forEach((s) => s.stop())
    this.running.clear()
  }
  play(event: SoundEvent, flight: number) {
    const ctx = this.ctx
    if (this.muted || !ctx) return
    if (event !== 'fire') this.stop()
    const sound = (freq: number, end: number, length: number, vol: number, delay = 0, noise = false) => {
      const start = ctx.currentTime + delay
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(vol, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.001, start + length)
      gain.connect(ctx.destination)
      let source: AudioScheduledSourceNode
      if (noise) {
        const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate)
        const data = buffer.getChannelData(0)
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
        const s = ctx.createBufferSource()
        s.buffer = buffer
        const filter = ctx.createBiquadFilter()
        filter.frequency.setValueAtTime(freq, start)
        filter.frequency.exponentialRampToValueAtTime(end, start + length)
        s.connect(filter).connect(gain)
        source = s
      } else {
        const s = ctx.createOscillator()
        s.frequency.setValueAtTime(freq, start)
        s.frequency.exponentialRampToValueAtTime(end, start + length)
        s.connect(gain)
        source = s
      }
      source.start(start)
      source.stop(start + length)
      this.running.add(source)
      source.onended = () => this.running.delete(source)
    }
    if (event === 'fire') {
      sound(154, 29, 0.6, 0.64)
      sound(4400, 120, 0.74, 0.82, 0, true)
      sound(1300, 270, flight, 0.058, 0.18)
      sound(2300, 520, flight, 0.16, 0.08, true)
    } else if (event === 'water') {
      sound(6400, 510, 1.4, 0.58, 0, true)
      sound(170, 650, 0.31, 0.13)
    } else {
      sound(107, 21, 1.25, 0.8)
      sound(2400, 68, 1.8, 1.05, 0, true)
      if (event === 'destroy')
        for (let k = 1; k < 6; k++) {
          sound(125, 25, 1.27, 0.48, k * 0.23)
          sound(3850, 79, 1.64, 0.7, k * 0.23, true)
        }
    }
  }
}
