import test from 'node:test'
import assert from 'node:assert/strict'
import { Match, simulate, damage, carve, center, initialAim } from '../src/game.ts'
import { add, dist, mul, unit, generate, defaults, len } from '../src/world.ts'

const config = { preset: 'Earth', mode: 'play', seed: 142, difficulty: 'Medium' }
const until = (g, phase) => {
  for (let i = 0; i < 2000 && g.phase !== phase; i++) g.tick(0.05)
  assert.equal(g.phase, phase)
}

test('seeds reproduce terrain and pads', () => {
  const a = generate(34, 'Earth'),
    b = generate(34, 'Earth'),
    c = generate(35, 'Earth')
  assert.deepEqual(a.positions, b.positions)
  assert.notEqual(a.radius, c.radius)
  for (let k = 0; k < 140; k++) {
    const p = unit([Math.sin(k), Math.cos(k), 0.6])
    assert.equal(a.height(p), b.height(p))
  }
  assert.ok(a.positions.every((p) => len(p) > a.radius))
  assert.ok(generate(34, 'Mars').gravity < a.gravity)
})
test('shell lands, wind changes track and zero variance reproduces preview', () => {
  const g = new Match(config, { ...defaults, scatter: 0 })
  until(g, 'aim')
  const aim = initialAim()
  const a = simulate(g.world, 0, aim, [0, 0, 0])
  const b = simulate(g.world, 0, aim, [0, 0, 0.7])
  assert.ok(b.hit[2] > a.hit[2])
  assert.ok(Math.abs(len(a.hit) - g.world.ground(unit(a.hit))) < 0.03)
  const preview = simulate(g.world, 0, g.aim, g.wind)
  g.fire()
  assert.deepEqual(g.shot, preview)
  for (const preset of ['Earth', 'Mars']) {
    const w = generate(33, preset)
    for (let p = 40; p <= 100; p += 5) {
      const shot = simulate(w, 1, { ...aim, elevation: 2, power: p }, g.wind)
      assert.ok(shot.path.length < 1601)
    }
  }
})
test('permanent cumulative craters leave tank supports intact', () => {
  const w = generate(77, 'Mars')
  const hit = unit([0, 1, 0])
  const before = w.ground(hit)
  for (let k = 1; k <= 12; k++) {
    carve(w, { hit, water: false }, 10)
    assert.ok(Math.abs(w.ground(hit) - (before - k * 4.8)) < 0.001)
  }
  w.positions.forEach((p, i) => {
    carve(w, { hit: p, water: false }, 12)
    assert.ok(Math.abs(w.ground(w.bases[i]) - len(p)) < 1e-6)
  })
})
test('water causes no carving and blast damage still falls off', () => {
  const w = generate(876, 'Earth')
  const hit = center(w, 0)
  const splash = { hit, water: true, direct: -1 }
  carve(w, splash, 14)
  assert.equal(w.craters.length, 0)
  assert.deepEqual(damage(w, splash, defaults), [defaults.damage, 0])
  const close = damage(w, { ...splash, hit: add(hit, mul(w.bases[0], 11)) }, defaults)[0]
  assert.ok(close > 0 && close < defaults.damage)
})
test('charge starts at zero, fires once, locks input, saves power and passes turn', () => {
  const g = new Match(config)
  until(g, 'aim')
  g.press('ArrowUp')
  g.tick(0.25)
  g.release('ArrowUp')
  assert.ok(g.aim.elevation > 35)
  g.press('Space')
  assert.equal(g.power, 0)
  g.tick(g.tuning.chargeSeconds * 0.56)
  g.release('Space')
  assert.equal(g.phase, 'flight')
  assert.ok(Math.abs(g.power - 56) < 0.001)
  const aim = { ...g.aim }
  g.press('ArrowLeft')
  g.press('Space')
  assert.deepEqual(g.aim, aim)
  assert.equal(g.charge, null)
  g.pause()
  g.tick(10)
  assert.equal(g.age, 0)
  g.pause()
  until(g, 'aim')
  assert.equal(g.side, 1)
  until(g, 'flight')
  until(g, 'aim')
  assert.deepEqual(g.aim, aim)
  assert.equal(g.side, 0)
  assert.equal(g.memories[1].turns, 1)
})
test('demo ignores player input, waits on pause and uses independent AI memory', () => {
  const g = new Match({ ...config, mode: 'demo' })
  until(g, 'aim')
  assert.equal(g.side, 0)
  g.press('Space')
  g.press('ArrowRight')
  g.release('Space')
  assert.deepEqual(g.aim, initialAim())
  g.pause()
  g.tick(9)
  assert.equal(g.phase, 'aim')
  g.pause()
  until(g, 'flight')
  assert.ok(dist(g.shot.hit, g.world.positions[0]) > 20)
  until(g, 'aim')
  assert.deepEqual(
    g.memories.map((m) => m.turns),
    [1, 0],
  )
  assert.equal(g.side, 1)
  const replacement = new Match(config)
  assert.deepEqual(
    replacement.memories.map((m) => m.turns),
    [0, 0],
  )
  assert.equal(replacement.shot, undefined)
})
test('all three AI levels finish matches on either preset', () => {
  for (const preset of ['Earth', 'Mars'])
    for (const difficulty of ['Easy', 'Medium', 'Hard']) {
      const g = new Match({ ...config, preset, difficulty, mode: 'demo' })
      for (let i = 0; i < 5000 && g.phase !== 'over'; i++) g.tick(0.1)
      assert.equal(g.phase, 'over')
      assert.equal(Math.min(...g.hp), 0)
      assert.ok(g.turn >= 2)
    }
})

test('a simulated shoreline splash resolves damage without modifying the seabed', () => {
  const g = new Match({ ...config, seed: 0 }, { ...defaults, scatter: 0 })
  until(g, 'aim')
  g.aims[0] = { bearing: 120, elevation: 35, power: 1 }
  g.fire()
  assert.ok(g.shot.water)
  until(g, 'impact')
  assert.ok(g.hp[0] < g.maxHp)
  assert.equal(g.world.craters.length, 0)
})
