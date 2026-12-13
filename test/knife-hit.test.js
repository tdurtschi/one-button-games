import test from 'node:test'
import assert from 'node:assert/strict'

import {
  THEMES,
  themeFor,
  WORLD,
  TUNING,
  normalizeAngle,
  angularDistance,
  stickAngle,
  flightTime,
  speedFor,
  knivesFor,
  preCountFor,
  stagePlan,
  createRun,
  press,
  step,
  score,
} from '../knife-hit/domain.js'

const DT = 1 / 60
const RIM_Y = WORLD.targetY + WORLD.targetRadius

function seededRandom(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

function assertClose(actual, expected, grace, message) {
  assert.ok(Math.abs(actual - expected) <= grace, `${message}: ${actual} ≈ ${expected}`)
}

// The local angle halfway across the widest empty arc between stuck knives.
// With no knives stuck, every angle is safe.
function safestAngle(stuck) {
  const angles = stuck.map((knife) => normalizeAngle(knife.angle)).sort((a, b) => a - b)
  if (angles.length === 0) return 0
  let best = { start: angles[angles.length - 1] - 360, width: 0 }
  for (let i = 0; i < angles.length; i++) {
    const start = angles[i]
    const end = i + 1 < angles.length ? angles[i + 1] : angles[0] + 360
    if (end - start > best.width) best = { start, width: end - start }
  }
  return normalizeAngle(best.start + best.width / 2)
}

// Throw one knife at the chosen local angle. The bot waits until the
// predicted impact angle (the target keeps spinning during the flight)
// sits within one tick of the aim, then presses for real.
function throwAt(run, desired) {
  const omega = run.speed * run.direction
  let guard = 0
  while (run.state === 'running' && guard++ < 2000) {
    const predicted = stickAngle(run.rotation + omega * flightTime())
    if (angularDistance(predicted, desired) <= Math.abs(omega) * DT) {
      press(run)
      break
    }
    step(run, DT)
  }
  while (run.flight && run.state === 'running') step(run, DT)
}

function playSafe(run, stages) {
  let guard = 0
  while (run.state === 'running' && run.cleared < stages && guard++ < 200) {
    throwAt(run, safestAngle(run.stuck))
  }
  return run
}

test('the game ships at least three target themes', () => {
  assert.ok(THEMES.length >= 3, 'the toggle needs at least three themes')
  assert.equal(new Set(THEMES.map((theme) => theme.id)).size, THEMES.length)
  for (const theme of THEMES) assert.ok(theme.name.length > 0)
})

test('an unknown theme falls back to the first theme', () => {
  assert.equal(themeFor('nope'), THEMES[0])
  assert.equal(themeFor(null), THEMES[0])
  assert.equal(themeFor('toString'), THEMES[0])
})

test('angles normalize into [0, 360)', () => {
  assert.equal(normalizeAngle(0), 0)
  assert.equal(normalizeAngle(360), 0)
  assert.equal(normalizeAngle(370), 10)
  assert.equal(normalizeAngle(-10), 350)
  assert.equal(normalizeAngle(-370), 350)
})

test('angular distance takes the short way around the wrap', () => {
  assert.equal(angularDistance(359, 1), 2)
  assert.equal(angularDistance(1, 359), 2)
  assert.equal(angularDistance(10, 10), 0)
  assert.equal(angularDistance(0, 180), 180)
  assert.equal(angularDistance(180, 0), 180)
  assert.equal(angularDistance(350, 20), 30)
})

test('a knife from below sticks at the bottom of the target, minus its spin', () => {
  // The knife arrives at the rim's bottom point (90° in canvas angles).
  // The target's rotation carries that point back into local coordinates.
  assert.equal(stickAngle(0), 90)
  assert.equal(stickAngle(90), 0)
  assert.equal(stickAngle(100), 350)
  assert.equal(stickAngle(-90), 180)
})

test('a press starts a waiting run, and the world only spins while live', () => {
  const run = createRun('log', { random: seededRandom(1) })
  assert.equal(run.state, 'ready')
  step(run, DT)
  assert.equal(run.rotation, 0)
  press(run)
  assert.equal(run.state, 'running')
  step(run, DT)
  assertClose(run.rotation, run.speed * DT, 1e-9, 'one tick of spin')
})

test('a thrown knife flies up and sticks where the target was at impact', () => {
  const run = createRun('log', { random: seededRandom(1) })
  press(run)
  press(run)
  assert.ok(run.flight, 'the second press throws a knife')
  assert.equal(run.flight.y, WORLD.knifeY)

  // The target spins during the flight, so the stick angle must account
  // for the rotation at impact, not at the press.
  const expected = stickAngle(run.speed * run.direction * flightTime())
  let ticks = 0
  while (run.flight && ticks++ < 120) step(run, DT)
  assert.equal(run.flight, null, 'the knife lands')
  assert.equal(run.stuck.length, 1)
  assertClose(angularDistance(run.stuck[0].angle, expected), 0, 0.5, 'stick angle at impact')
  assertClose(ticks * DT, flightTime(), DT, 'flight lasts the promised time')
})

test('a press while a knife is in flight does nothing', () => {
  const run = createRun('log', { random: seededRandom(1) })
  press(run)
  press(run)
  const left = run.knivesLeft
  press(run)
  assert.equal(run.knivesLeft, left, 'no second knife leaves the hand')
  step(run, DT)
  press(run)
  assert.equal(run.knivesLeft, left, 'still only one knife in the air')
})

// Aim the run so the next knife lands at a chosen local angle.
function aimRun(run, desired) {
  const omega = run.speed * run.direction
  run.rotation = normalizeAngle(90 - desired - omega * flightTime())
}

function throwAndWait(run) {
  press(run)
  let guard = 0
  while (run.flight && guard++ < 120) step(run, DT)
}

test('landing on a stuck knife ends the run', () => {
  const run = createRun('log', { random: seededRandom(1) })
  press(run)
  run.stuck = [{ angle: 200 }]
  aimRun(run, 200)
  throwAndWait(run)
  assert.equal(run.state, 'over')
})

test('the collision tolerance works at the wrap-around', () => {
  const run = createRun('log', { random: seededRandom(1) })
  press(run)
  run.stuck = [{ angle: 359 }]
  aimRun(run, 1) // 2° apart, well inside the tolerance
  throwAndWait(run)
  assert.equal(run.state, 'over', '359° and 1° are neighbours, not opposites')
})

test('a knife just outside the tolerance sticks', () => {
  const run = createRun('log', { random: seededRandom(1) })
  press(run)
  run.stuck = [{ angle: 0 }]
  aimRun(run, TUNING.tolerance + 2)
  throwAndWait(run)
  assert.equal(run.state, 'running')
  assert.equal(run.stuck.length, 2)
})

test('a knife just inside the tolerance ends the run', () => {
  const run = createRun('log', { random: seededRandom(1) })
  press(run)
  run.stuck = [{ angle: 0 }]
  aimRun(run, TUNING.tolerance - 2)
  throwAndWait(run)
  assert.equal(run.state, 'over')
})

test('pre-stuck knives collide too', () => {
  const run = createRun('log', { random: seededRandom(1) })
  press(run)
  run.stuck = [{ angle: 123, pre: true }]
  aimRun(run, 123)
  throwAndWait(run)
  assert.equal(run.state, 'over')
})

test('one press after a crash restarts a fresh run on the same theme', () => {
  const run = createRun('apple', { random: seededRandom(1) })
  press(run)
  run.stuck = [{ angle: 50 }]
  aimRun(run, 50)
  throwAndWait(run)
  assert.equal(run.state, 'over')
  press(run)
  assert.equal(run.state, 'running')
  assert.equal(run.stage, 1)
  assert.equal(score(run), 0)
  assert.equal(run.theme.id, 'apple')
  assert.equal(run.stuck.length, preCountFor(1))
})

test('later stages spin faster, up to a cap', () => {
  assert.ok(speedFor(2) > speedFor(1))
  assert.ok(speedFor(5) > speedFor(2))
  for (let stage = 1; stage < 60; stage++) {
    assert.ok(speedFor(stage + 1) >= speedFor(stage), 'speed never drops')
    assert.ok(speedFor(stage) <= TUNING.speedMax)
  }
  assert.equal(speedFor(60), TUNING.speedMax)
})

test('later stages ask for more knives and add pre-stuck ones', () => {
  assert.ok(knivesFor(10) > knivesFor(1))
  assert.equal(preCountFor(1), 0, 'the first stage teaches the throw')
  assert.ok(preCountFor(9) > 0)
  for (let stage = 1; stage < 60; stage++) {
    assert.ok(knivesFor(stage + 1) >= knivesFor(stage))
    assert.ok(preCountFor(stage + 1) >= preCountFor(stage))
  }
})

test('early stages always spin one way; later ones may reverse', () => {
  for (let seed = 1; seed <= 5; seed++) {
    for (let stage = 1; stage <= 3; stage++) {
      assert.equal(stagePlan(stage, { random: seededRandom(seed) }).direction, 1)
    }
  }
  const directions = new Set()
  for (let seed = 1; seed <= 20; seed++) {
    directions.add(stagePlan(8, { random: seededRandom(seed) }).direction)
  }
  assert.deepEqual([...directions].sort(), [-1, 1], 'both spin directions occur')
})

test('clearing a stage advances the run and sets up the next stage', () => {
  const run = createRun('log', { random: seededRandom(3) })
  press(run)
  playSafe(run, 1)
  assert.equal(run.state, 'running')
  assert.equal(run.cleared, 1)
  assert.equal(score(run), 1)
  assert.equal(run.stage, 2)
  assert.equal(run.knivesLeft, knivesFor(2))
  assert.equal(run.stuck.length, preCountFor(2))
  assert.equal(run.speed, speedFor(2))
  assert.ok(run.speed > speedFor(1), 'the next stage spins faster')
})

// Fairness, by construction: sort the pre-stuck knives and measure the
// empty arc between neighbours (around the wrap too). An arc of width g
// safely holds floor((g - 2) / (2 * tolerance)) knives spaced well apart.
// The plan must leave room for every knife the player has to throw.
function gapCapacity(width) {
  return Math.max(0, Math.floor((width - 2) / (2 * TUNING.tolerance)))
}

test('every stage leaves room for every knife the player must throw', () => {
  for (let seed = 1; seed <= 8; seed++) {
    for (let stage = 1; stage <= 40; stage++) {
      const plan = stagePlan(stage, { random: seededRandom(seed * 100 + stage) })
      assert.equal(plan.preStuck.length, preCountFor(stage))
      assert.equal(plan.knives, knivesFor(stage))
      const angles = [...plan.preStuck].sort((a, b) => a - b)
      let capacity = 0
      if (angles.length === 0) {
        capacity = gapCapacity(360)
      } else {
        for (let i = 0; i < angles.length; i++) {
          const end = i + 1 < angles.length ? angles[i + 1] : angles[0] + 360
          capacity += gapCapacity(end - angles[i])
        }
        for (let i = 0; i < angles.length; i++) {
          for (let j = i + 1; j < angles.length; j++) {
            assert.ok(
              angularDistance(angles[i], angles[j]) > TUNING.tolerance,
              `stage ${stage} seed ${seed}: pre-stuck knives collide with each other`,
            )
          }
        }
      }
      assert.ok(
        capacity >= plan.knives,
        `stage ${stage} seed ${seed}: room for ${capacity} knives, needs ${plan.knives}`,
      )
    }
  }
})

// Fairness, end to end: a bot that only aims at the middle of the widest
// empty arc clears stage after stage, at speed and with reversals.
test('a bot aiming at the widest gap clears 15 stages on every theme', () => {
  for (const theme of THEMES) {
    for (const seed of [1, 7, 42]) {
      const run = createRun(theme.id, { random: seededRandom(seed) })
      press(run)
      playSafe(run, 15)
      assert.equal(run.state, 'running', `${theme.id} seed ${seed} died on stage ${run.stage}`)
      assert.ok(run.cleared >= 15, `${theme.id} seed ${seed} cleared ${run.cleared}`)
    }
  }
})