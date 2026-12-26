import { describe, expect, it } from 'vitest';
import { SKILLS, solveAim, type Difficulty } from '../src/sim/ai';
import { traceShot } from '../src/sim/ballistics';
import { generateWorldSync } from '../src/sim/generate';
import { Match } from '../src/sim/match';
import type { Preset } from '../src/sim/planet';
import { TuningRegistry } from '../src/sim/tuning';
import { dist } from '../src/sim/vec';

const tuning = new TuningRegistry();
const N = Number(process.env.SEEDS ?? 6);

function play(preset: Preset, seed: number, difficulty: Difficulty) {
  const match = new Match({ world: generateWorldSync(preset, seed, tuning), seed, difficulty, controllers: ['ai', 'ai'], tuning });
  let lost = 0, wet = 0, solve = 0;
  match.on((e) => {
    if (e.type === 'impact') {
      if (e.report.hit.kind === 'lost') lost++;
      if (e.report.hit.kind === 'water') wet++;
      solve = Math.max(solve, match.aiSolveMs);
    }
  });
  match.begin();
  while (match.phase !== 'over' && match.time < 3600) match.update(1 / 30);
  return { over: match.phase === 'over', turns: match.turnCount, time: match.time, lost, wet, solve };
}

describe('balance', () => {
  it.each(['earth', 'mars'] as Preset[])('every %s matchup can be solved with the shared simulation', (preset) => {
    let good = 0;
    for (let s = 1; s <= N * 2; s++) {
      const m = new Match({ world: generateWorldSync(preset, s, tuning), seed: s, difficulty: 'hard', controllers: ['ai', 'ai'], tuning });
      for (const id of [0, 1]) {
        const self = m.tanks[id].body, target = m.tanks[1 - id].body;
        const { hit } = traceShot(m.env(), self, solveAim({ ...m.env(), tanks: [self] }, self, target.dir));
        if (hit.kind !== 'lost' && dist(hit.point, target.ground) < 3.5) good++;
        else console.log('unsolved', preset, s, id, hit.kind, dist(hit.point, target.ground).toFixed(1));
      }
    }
    expect(good).toBe(N * 4);
  });

  it.each(['earth', 'mars'] as Preset[])('AI duels on %s finish, and better AIs finish sooner', (preset) => {
    const avg = {} as Record<Difficulty, number>;
    for (const d of Object.keys(SKILLS) as Difficulty[]) {
      let turns = 0, time = 0, lost = 0, wet = 0, solve = 0;
      for (let s = 1; s <= N; s++) {
        const r = play(preset, s, d);
        expect(r.over).toBe(true);
        turns += r.turns; time += r.time; lost += r.lost; wet += r.wet; solve = Math.max(solve, r.solve);
      }
      avg[d] = turns / N;
      console.log(preset, d, `turns ${avg[d].toFixed(1)} time ${(time / N).toFixed(0)}s lost ${lost} wet ${wet} maxSolve ${solve.toFixed(0)}ms`);
      expect(lost / turns).toBeLessThan(0.08);
    }
    expect(avg.hard).toBeLessThan(avg.medium);
    expect(avg.medium).toBeLessThan(avg.easy);
  });
});
