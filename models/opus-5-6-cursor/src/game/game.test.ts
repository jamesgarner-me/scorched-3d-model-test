import { describe, expect, it } from 'vitest';
import { norm, scale } from '../sim/vec';
import { Game, sideNames, type GameEvent, type MatchOptions } from './game';
import { modeFromSearch, searchForMode } from './mode';

const STEP = 1 / 60;

function start(options: MatchOptions = {}): { game: Game; events: GameEvent[] } {
  const game = new Game();
  const events: GameEvent[] = [];
  game.on((e) => events.push(e));
  game.newMatch({ mode: 'play', seed: 'GAME', ...options });
  begin(game);
  return { game, events };
}

/** Finishes generation and the flyover. */
function begin(game: Game): void {
  while (!game.match) game.tick(STEP);
  game.rendererReady();
  game.skipFlyover();
}

function until(game: Game, done: () => boolean, seconds = 90): void {
  for (let t = 0; t < seconds && !done(); t += STEP) game.tick(STEP);
  expect(done()).toBe(true);
}

const phase = (game: Game): string | undefined => game.match?.phase;
const fired = (events: GameEvent[]): GameEvent[] => events.filter((e) => e.type === 'fire');

/** Charges to a power by holding Space for real ticks, then lets go. */
function shoot(game: Game, power: number): void {
  game.pressFire();
  while (game.match!.power < power) game.tick(STEP);
  game.releaseFire();
}

describe('player versus computer', () => {
  it('runs loading, flyover, player turn, shot, AI turn and back to the player', () => {
    const game = new Game();
    game.newMatch({ mode: 'play', seed: 'GAME' });
    expect(game.getUi().loading).toBe(true);
    let last = 0;
    while (!game.match) {
      game.tick(STEP);
      expect(game.getUi().progress).toBeGreaterThanOrEqual(last);
      last = game.getUi().progress;
    }
    game.rendererReady();
    expect(phase(game)).toBe('flyover');
    until(game, () => phase(game) === 'aim', 10);
    expect(game.match!.turn).toBe(0);
    shoot(game, 0.6);
    expect(phase(game)).toBe('flight');
    until(game, () => phase(game) === 'think');
    expect(game.match!.turn).toBe(1);
    until(game, () => phase(game) === 'flight');
    until(game, () => phase(game) === 'aim');
    expect(game.match!.shots).toBe(2);
    // The guide goes back to the last shot's power.
    expect(game.getUi().lastPower).toBeCloseTo(0.6, 1);
  });

  it('ignores aiming and firing outside the player turn', () => {
    const { game, events } = start();
    shoot(game, 0.5);
    const { bearing } = game.match!.tanks[0];
    game.setAimKey('left', true);
    game.pressFire();
    game.tick(STEP);
    game.releaseFire();
    until(game, () => phase(game) === 'think');
    game.setAimKey('left', true);
    game.pressFire();
    game.tick(STEP);
    game.releaseFire();
    expect(game.match!.tanks[0].bearing).toBe(bearing);
    expect(fired(events)).toHaveLength(1);
    expect(game.guide()).toBeNull();
  });

  it('cancels a slip of the Space bar and a charge interrupted by the menu', () => {
    const { game, events } = start();
    game.pressFire();
    game.tick(STEP);
    game.releaseFire();
    expect(phase(game)).toBe('aim');
    game.pressFire();
    for (let i = 0; i < 40; i++) game.tick(STEP);
    game.toggleMenu();
    game.releaseFire();
    game.toggleMenu();
    game.releaseFire();
    expect(phase(game)).toBe('aim');
    expect(fired(events)).toHaveLength(0);
  });

  it('ends at zero health with the right winner, and New Match keeps the mode', () => {
    const { game, events } = start();
    const m = game.match!;
    m.tanks[1].health = 40;
    shoot(game, 0.5);
    // Steer the live shell on to the target: the rules after impact are what is under test.
    const target = m.tanks[1];
    m.shot!.body.p = scale(target.dir, m.planet.radius + m.planet.maxHeight + 6);
    m.shot!.body.v = scale(norm(target.dir), -20);
    until(game, () => phase(game) === 'over');
    expect(target.health).toBe(0);
    expect(m.winner).toBe(0);
    expect(events.some((e) => e.type === 'destroy' && e.side === 1)).toBe(true);
    game.newMatch();
    begin(game);
    expect(game.mode).toBe('play');
    expect(game.match!.id).not.toBe(m.id);
    expect(game.match!.seed).not.toBe(m.seed);
    expect(game.match!.tanks.map((t) => t.health)).toEqual([400, 400]);
  });
});

describe('demo', () => {
  it('plays a whole match by itself, blue first, taking turns', () => {
    const { game, events } = start({ mode: 'demo', difficulty: 'hard' });
    expect(phase(game)).toBe('think');
    expect(game.match!.turn).toBe(0);
    until(game, () => phase(game) === 'over', 900);
    const sides = fired(events).map((e) => (e.type === 'fire' ? e.side : -1));
    expect(sides.length).toBeGreaterThan(1);
    sides.forEach((s, i) => expect(s).toBe(i % 2));
    expect(game.match!.winner).not.toBeNull();
    expect(sideNames(game.mode)).toEqual(['Blue', 'Red']);
  });

  it('disables aiming and firing, and never fires while paused', () => {
    const { game, events } = start({ mode: 'demo' });
    const { bearing } = game.match!.tanks[0];
    game.setAimKey('right', true);
    game.pressFire();
    game.toggleMenu();
    for (let i = 0; i < 1200; i++) game.tick(STEP);
    expect(game.match!.tanks[0].bearing).toBe(bearing);
    expect(fired(events)).toHaveLength(0);
    game.toggleMenu();
    until(game, () => phase(game) === 'flight');
    expect(fired(events)).toHaveLength(1);
  });

  it.each(['think', 'traverse', 'flight'])(
    'leaves nothing running when the mode changes during %s',
    (when) => {
      const { game, events } = start({ mode: 'demo' });
      until(game, () => phase(game) === when);
      const before = fired(events).length;
      game.toggleMenu();
      game.newMatch({ mode: 'play' });
      expect(game.match).toBeNull();
      begin(game);
      for (let i = 0; i < 900; i++) game.tick(STEP);
      expect(phase(game)).toBe('aim');
      expect(fired(events)).toHaveLength(before);
      expect(game.match!.memories.every((x) => x.shots === 0 && x.arcFix === 0)).toBe(true);
      game.setAimKey('right', true);
      const { bearing } = game.match!.tanks[0];
      game.tick(STEP);
      expect(game.match!.tanks[0].bearing).not.toBe(bearing);
    },
  );
});

describe('mode in the URL', () => {
  it('starts a demo only for the exact query', () => {
    expect(modeFromSearch('?mode=demo')).toBe('demo');
    expect(modeFromSearch('?a=1&mode=demo')).toBe('demo');
    for (const s of ['', '?mode=Demo', '?mode=demo2', '?mode', '?demo', '?xmode=demo']) {
      expect(modeFromSearch(s)).toBe('play');
    }
  });

  it('changes only the mode and leaves the rest untouched', () => {
    expect(searchForMode('', 'demo')).toBe('?mode=demo');
    expect(searchForMode('?ref=a%20b&mode=demo&x', 'play')).toBe('?ref=a%20b&x');
    expect(searchForMode('?ref=a%20b', 'demo')).toBe('?ref=a%20b&mode=demo');
    expect(searchForMode('?mode=demo', 'play')).toBe('');
  });
});
