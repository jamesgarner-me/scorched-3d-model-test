import type { Match, MatchEvent } from '../sim/match';
import { dot, len, norm } from '../sim/vec';

/** Every sound is synthesised, so there are no audio files to load. */
export class Sfx {
  muted = false;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private whistle: { osc: OscillatorNode; gain: GainNode; hiss: AudioBufferSourceNode; hissGain: GainNode } | null = null;

  /** Browsers only allow audio after a gesture; call this from input handlers. */
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.02);
  }

  private burst(o: { dur: number; gain: number; from: number; to: number; type?: BiquadFilterType; delay?: number }): void {
    const { ctx, master, noise } = this;
    if (!ctx || !master || !noise) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'lowpass';
    f.frequency.setValueAtTime(o.from, t);
    f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random());
    src.stop(t + o.dur + 0.05);
  }

  private thump(from: number, to: number, dur: number, gain: number, delay = 0): void {
    const { ctx, master } = this;
    if (!ctx || !master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  play(e: MatchEvent): void {
    if (this.ctx?.state !== 'running') return;
    if (e.type === 'fire') {
      this.thump(170, 38, 0.4, 0.9);
      this.burst({ dur: 0.45, gain: 0.7, from: 3200, to: 180 });
    } else if (e.type === 'impact') {
      this.stopFlight();
      const { hit, damage } = e.report;
      if (hit.kind === 'water') {
        this.burst({ dur: 0.9, gain: 0.45, from: 500, to: 2600, type: 'bandpass' });
        this.burst({ dur: 1.4, gain: 0.2, from: 3000, to: 700, type: 'bandpass', delay: 0.15 });
      } else if (hit.kind !== 'lost') {
        this.thump(95, 26, 0.9, 1);
        this.burst({ dur: 1.3, gain: 0.8, from: 1500, to: 60 });
      }
      if (damage[0] + damage[1] > 0) this.burst({ dur: 0.25, gain: 0.35, from: 2400, to: 900, type: 'bandpass' });
    } else if (e.type === 'destroyed') {
      for (const d of [0.15, 0.55, 0.9, 1.5]) {
        this.thump(80 - d * 20, 22, 1.4, 1, d);
        this.burst({ dur: 1.8, gain: 0.85, from: 1100, to: 45, delay: d });
      }
      this.burst({ dur: 4, gain: 0.2, from: 900, to: 200, delay: 1.2, type: 'bandpass' });
    } else if (e.type === 'turn') {
      this.thump(e.tank === 0 ? 520 : 390, e.tank === 0 ? 660 : 330, 0.16, 0.1);
    }
  }

  /** A falling whistle whose pitch follows the shell. */
  flight(m: Match): void {
    const { ctx, master, noise } = this;
    if (m.phase !== 'flight' || !m.shell || !ctx || !master || ctx.state !== 'running') {
      if (this.whistle) this.stopFlight();
      return;
    }
    if (!this.whistle) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(master);
      const hiss = ctx.createBufferSource();
      hiss.buffer = noise;
      hiss.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      const hissGain = ctx.createGain();
      hissGain.gain.value = 0;
      hiss.connect(f).connect(hissGain).connect(master);
      osc.start();
      hiss.start();
      this.whistle = { osc, gain, hiss, hissGain };
    }
    const climb = dot(m.shell.v, norm(m.shell.p));
    const t = ctx.currentTime;
    this.whistle.osc.frequency.setTargetAtTime(Math.max(260, 780 + climb * 22), t, 0.08);
    this.whistle.gain.gain.setTargetAtTime(climb < 0 ? 0.07 : 0.018, t, 0.25);
    this.whistle.hissGain.gain.setTargetAtTime(Math.min(0.1, len(m.shell.v) * 0.004), t, 0.1);
  }

  stopFlight(): void {
    const { ctx, whistle } = this;
    this.whistle = null;
    if (!ctx || !whistle) return;
    const t = ctx.currentTime;
    whistle.gain.gain.setTargetAtTime(0, t, 0.02);
    whistle.hissGain.gain.setTargetAtTime(0, t, 0.02);
    whistle.osc.stop(t + 0.15);
    whistle.hiss.stop(t + 0.15);
  }
}
