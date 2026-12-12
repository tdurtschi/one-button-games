import test from 'node:test'
import assert from 'node:assert/strict'

import {
  PAIRS,
  pairFor,
  WORLD,
  PHYSICS,
  SPEED,
  airTime,
  jumpTimes,
  jumpWindow,
  speedAt,
  createRun,
  press,
  step,
  score,
} from '../jump-run/domain.js'

const DT = 1 / 60
const APEX = (PHYSICS.jumpVelocity ** 2) / (2 * PHYSICS.gravity)

function seededRandom(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

// Distance from the runner's front edge to an obstacle's leading edge.
function distanceAhead(run, obstacle) {
  return obstacle.x - (WORLD.runnerX + run.pair.runner.width)
}

// The first obstacle the runner has not passed yet.
function nextObstacle(run) {
  return run.obstacles.find((obstacle) => obstacle.x + obstacle.width > WORLD.runnerX)
}

// Play a whole run with a bot. The bot jumps the moment an obstacle's safe
// jump window opens at the chosen edge: 'first' jumps as early as the arc
// allows, 'last' waits for the final safe moment. The simulated arc runs a
// hair below the closed-form one, so both edges keep two ticks of grace;
// the window test guarantees the window is wider than that.
function playRun(pair, seed, edge, targetDistance) {
  const run = createRun(pair.id, { random: seededRandom(seed) })
  press(run)
  while (run.state === 'running' && run.distance < targetDistance) {
    const obstacle = nextObstacle(run)
    if (obstacle && !run.runner.airborne) {
      const speed = speedAt(run.distance)
      const window = jumpWindow(speed, obstacle, pair.runner.width)
      const edgeDistance =
        edge === 'first' ? window.latest - 2 * speed * DT : window.earliest + 2 * speed * DT
      if (distanceAhead(run, obstacle) <= edgeDistance) press(run)
    }
    step(run, DT)
  }
  return run
}

// Distance to cover before the speed ramp is exhausted and the run has
// played at the cap for a while.
const distancePastCap = () => (SPEED.max - SPEED.start) / SPEED.rampPerUnit + 10000

test('the game ships at least three character and obstacle pairs', () => {
  assert.ok(PAIRS.length >= 3, 'the toggle needs at least three pairs')
  assert.equal(new Set(PAIRS.map((pair) => pair.id)).size, PAIRS.length)
  for (const pair of PAIRS) {
    assert.ok(pair.name.length > 0, 'each pair needs a name for the toggle')
    assert.ok(pair.runner.width > 0 && pair.runner.height > 0)
    assert.ok(pair.obstacles.length >= 2, `${pair.id} needs obstacle variety`)
    for (const shape of pair.obstacles) {
      assert.ok(shape.width > 0 && shape.height > 0)
      assert.ok(
        shape.height * 1.15 <= APEX,
        `${pair.id} obstacle ${shape.width}x${shape.height} is too tall to jump over`,
      )
    }
  }
})

test('an unknown pair id falls back to the first pair', () => {
  assert.equal(pairFor('nope').id, PAIRS[0].id)
  assert.equal(pairFor(null).id, PAIRS[0].id)
})

test('a new run waits for a press before anything moves', () => {
  const run = createRun(PAIRS[0].id, { random: seededRandom(1) })
  assert.equal(run.state, 'ready')
  assert.equal(run.distance, 0)
  assert.equal(run.obstacles.length, 0)
  assert.equal(run.runner.height, 0)
  assert.equal(run.runner.airborne, false)
  step(run, 1)
  assert.equal(run.state, 'ready')
  assert.equal(run.distance, 0)
  assert.equal(run.obstacles.length, 0)
})

test('the button starts the run, and each later press jumps', () => {
  const run = createRun(PAIRS[0].id, { random: seededRandom(1) })
  press(run)
  assert.equal(run.state, 'running')
  step(run, DT)
  assert.ok(run.obstacles.length >= 1, 'the first obstacle should be on its way')

  press(run)
  assert.equal(run.runner.airborne, true)
  const before = run.runner.height
  step(run, DT)
  assert.ok(run.runner.height > before, 'the runner should rise after a jump')
})

test('a press while airborne does not jump again', () => {
  const run = createRun(PAIRS[0].id, { random: seededRandom(1) })
  press(run)
  step(run, DT)
  press(run)
  assert.equal(run.runner.airborne, true)
  const vy = run.runner.vy
  press(run)
  assert.equal(run.runner.vy, vy)
  assert.equal(run.runner.airborne, true)
})

test('gravity brings the runner back down without sinking past the ground', () => {
  const run = createRun(PAIRS[0].id, { random: seededRandom(1) })
  press(run)
  step(run, DT)
  press(run)
  assert.equal(run.runner.airborne, true, 'the jump should be under way')
  let lowest = run.runner.height
  for (let i = 0; i < 120 && run.runner.airborne; i++) {
    step(run, DT)
    lowest = Math.min(lowest, run.runner.height)
  }
  assert.equal(run.runner.airborne, false, 'the runner should have landed')
  assert.equal(run.runner.height, 0)
  assert.ok(lowest >= 0, 'the runner sank below the ground')
})

test('obstacles scroll toward the runner and the score climbs with distance', () => {
  const run = createRun(PAIRS[0].id, { random: seededRandom(3) })
  press(run)
  step(run, DT)
  assert.ok(run.obstacles.length >= 1, 'the first obstacle should have spawned')
  const obstacle = run.obstacles[0]
  for (let i = 0; i < 60; i++) step(run, DT)
  assert.ok(obstacle.x < WORLD.spawnX, 'the obstacle should have moved left')
  assert.ok(run.distance > 0)
  assert.equal(score(run), Math.floor(run.distance / 10))
  assert.ok(score(run) > 0)
})

test('speed rises gradually with distance and stops at its cap', () => {
  assert.equal(speedAt(0), SPEED.start)
  assert.ok(speedAt(1000) > speedAt(0))
  assert.ok(speedAt(1000) - speedAt(0) <= 12, 'the ramp should be very gradual')
  assert.equal(speedAt(Number.MAX_SAFE_INTEGER), SPEED.max)
  const distanceToCap = (SPEED.max - SPEED.start) / SPEED.rampPerUnit
  assert.ok(distanceToCap > 30000, 'reaching top speed should take a long run')
})

test('running into an obstacle ends the run and freezes the world', () => {
  const run = createRun(PAIRS[0].id, { random: seededRandom(1) })
  press(run)
  run.obstacles.push({ x: WORLD.runnerX + 4, width: 16, height: 34 })
  step(run, DT)
  assert.equal(run.state, 'over')
  const distance = run.distance
  step(run, DT)
  assert.equal(run.distance, distance, 'the world should be frozen after a crash')
})

test('a press after a crash starts a fresh run', () => {
  const run = createRun(PAIRS[0].id, { random: seededRandom(1) })
  press(run)
  run.obstacles.push({ x: WORLD.runnerX + 4, width: 16, height: 34 })
  step(run, DT)
  assert.equal(run.state, 'over')

  press(run)
  assert.equal(run.state, 'running')
  assert.equal(run.distance, 0)
  assert.equal(run.obstacles.length, 0)
  step(run, DT)
  assert.ok(run.obstacles.length >= 1, 'a fresh run sends a new first obstacle')
})

test('each pair starts a fresh run with its own runner size', () => {
  for (const pair of PAIRS) {
    const run = createRun(pair.id)
    assert.equal(run.pair.id, pair.id)
    assert.deepEqual(run.pair.runner, pair.runner)
    assert.equal(run.state, 'ready')
    assert.equal(run.obstacles.length, 0)
  }
})

test('every obstacle shape leaves a jump window several ticks wide at every speed', () => {
  for (const pair of PAIRS) {
    for (const shape of pair.obstacles) {
      for (let i = 0; i <= 24; i++) {
        const speed = SPEED.start + ((SPEED.max - SPEED.start) * i) / 24
        const window = jumpWindow(speed, shape, pair.runner.width)
        const width = window.latest - window.earliest
        assert.ok(
          width > 3 * speed * DT,
          `${pair.id} shape ${shape.width}x${shape.height} at speed ${speed.toFixed(0)}: ` +
            `jump window only ${width.toFixed(1)} wide`,
        )
      }
    }
  }
})

test('spawned obstacles keep more than a full jump arc between them', () => {
  for (const pair of PAIRS) {
    const run = createRun(pair.id, { random: seededRandom(7) })
    press(run)
    const travel = WORLD.spawnX - (WORLD.runnerX + pair.runner.width)
    let previous = null
    let checked = 0

    // Watch obstacles appear. Keep a bot running so the world stays alive,
    // and check the gap between each new obstacle and the one before it.
    for (let i = 0; i < 6000 && checked < 40; i++) {
      step(run, DT)
      const spawned = run.obstacles[run.obstacles.length - 1]
      if (run.obstacles.length > 0 && spawned !== previous) {
        if (previous) {
          const edgeGap = spawned.x - (previous.x + previous.width)
          // Both obstacles travel together, so this gap never changes.
          const arrival = speedAt(run.distance + travel)
          const before = jumpTimes(previous.height)
          const after = jumpTimes(spawned.height)
          // Worst case: the player jumps the instant the window opens for
          // the first obstacle, lands a full air time later, and needs to
          // rise clear of the second one right away.
          const required = arrival * (airTime() + after.rise - before.rise) - previous.width
          assert.ok(
            edgeGap >= required,
            `${pair.id}: gap ${edgeGap.toFixed(1)} between obstacles is too tight ` +
              `(needs ${required.toFixed(1)})`,
          )
          checked++
        }
        previous = spawned
      }
      const obstacle = nextObstacle(run)
      if (obstacle && !run.runner.airborne) {
        const speed = speedAt(run.distance)
        const window = jumpWindow(speed, obstacle, pair.runner.width)
        if (distanceAhead(run, obstacle) <= window.latest - 2 * speed * DT) press(run)
      }
      assert.equal(run.state, 'running', 'the observer bot should never crash')
    }
    assert.ok(checked >= 20, `${pair.id} did not spawn enough obstacles to check`)
  }
})

test('a player who jumps at the first safe moment survives to top speed', () => {
  const target = distancePastCap()
  for (const pair of PAIRS) {
    for (const seed of [1, 2, 3]) {
      const run = playRun(pair, seed, 'first', target)
      assert.equal(run.state, 'running', `${pair.id} seed ${seed}: crashed at ${run.distance}`)
      assert.ok(run.distance >= target, `${pair.id} seed ${seed}: stopped early`)
    }
  }
})

test('a player who jumps at the last safe moment also survives', () => {
  const target = distancePastCap()
  for (const pair of PAIRS) {
    for (const seed of [1, 2, 3]) {
      const run = playRun(pair, seed, 'last', target)
      assert.equal(run.state, 'running', `${pair.id} seed ${seed}: crashed at ${run.distance}`)
      assert.ok(run.distance >= target, `${pair.id} seed ${seed}: stopped early`)
    }
  }
})
