import type { Game, GameEvent } from './game';

/** Synthesised sound effects. Nothing is downloaded, and everything runs through one master gain. */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private flight: { stop: () => void; pitch: AudioParam } | null = null;
  /** One-shots still sounding, so a new match can silence the old one. */
  private readonly playing = new Set<AudioScheduledSourceNode>();

  constructor(private readonly game: Game) {}

  connect(): () => void {
    // Browsers only allow sound after a gesture; try again on each until it takes.
    const unlock = (): void => {
      if (!this.ctx) this.start();
      if (this.ctx?.state === 'suspended' && !this.game.menuOpen) void this.ctx.resume();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    const offEvents = this.game.on((e) => this.handle(e));
    const offUi = this.game.subscribe(() => this.trackShot());
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      offEvents();
      offUi();
      this.silence();
      void this.ctx?.close();
      this.ctx = null;
    };
  }

  private start(): void {
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = this.game.muted ? 0 : 0.55;
    const limiter = ctx.createDynamicsCompressor();
    master.connect(limiter).connect(ctx.destination);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.ctx = ctx;
    this.master = master;
    this.noise = noise;
  }

  private handle(e: GameEvent): void {
    const { ctx, master } = this;
    if (e.type === 'mute') {
      if (ctx && master) master.gain.setTargetAtTime(e.muted ? 0 : 0.55, ctx.currentTime, 0.02);
      return;
    }
    if (!ctx) return;
    switch (e.type) {
      case 'pause':
        if (e.paused) void ctx.suspend();
        else {
          if (!this.game.match) this.silence();
          void ctx.resume();
        }
        break;
      case 'fire':
        this.burst(0.35, 1400, 160, 0.9);
        this.thump(130, 38, 0.32, 0.9);
        this.whistle();
        break;
      case 'impact':
        this.endFlight();
        if (e.impact.kind === 'water') {
          this.burst(1.1, 2600, 500, 0.42, 'bandpass');
          this.thump(90, 45, 0.3, 0.4);
        } else {
          this.burst(1.5, 1100, 70, 1);
          this.thump(85, 26, 0.7, 1);
        }
        break;
      case 'destroy':
        this.burst(3.4, 900, 45, 1.1, 'lowpass', 0.12);
        this.thump(62, 20, 1.6, 1.1, 0.1);
        this.burst(2.6, 3800, 700, 0.16, 'bandpass', 0.5);
        this.burst(1.1, 700, 80, 0.6, 'lowpass', 0.85);
        break;
      default:
        break;
    }
  }

  private track(node: AudioScheduledSourceNode): void {
    this.playing.add(node);
    node.onended = () => this.playing.delete(node);
  }

  private silence(): void {
    this.endFlight();
    for (const n of this.playing) n.stop();
    this.playing.clear();
  }

  private burst(
    seconds: number,
    from: number,
    to: number,
    gain: number,
    type: BiquadFilterType = 'lowpass',
    delay = 0,
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    src.connect(filter).connect(g).connect(this.master!);
    src.start(t, Math.random());
    src.stop(t + seconds + 0.05);
    this.track(src);
  }

  private thump(from: number, to: number, seconds: number, gain: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + seconds + 0.05);
    this.track(osc);
  }

  /** Airy whistle that rises as the shell climbs and drops as it dives. */
  private whistle(): void {
    this.endFlight();
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 14;
    filter.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.5);
    src.connect(filter).connect(g).connect(this.master!);
    src.start();
    this.track(src);
    this.flight = {
      pitch: filter.frequency,
      stop: () => {
        g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03);
        src.stop(ctx.currentTime + 0.2);
      },
    };
  }

  private endFlight(): void {
    this.flight?.stop();
    this.flight = null;
  }

  /** Follows the live shot's vertical speed. */
  trackShot(): void {
    const shot = this.game.match?.shot;
    if (!this.flight || !this.ctx || !shot) return;
    const { p, v } = shot.body;
    const climb = (p.x * v.x + p.y * v.y + p.z * v.z) / Math.hypot(p.x, p.y, p.z);
    this.flight.pitch.setTargetAtTime(Math.max(260, 880 + climb * 26), this.ctx.currentTime, 0.05);
  }
}
