import test from 'node:test'
import assert from 'node:assert/strict'

import {
  PAIRS,
  pairFor,
  WORLD,
  PHYSICS,
  SPEED,
  SPAWN,
  flapApex,
  flapCycle,
  speedAt,
  gapRange,
  createGame,
  press,
  step,
  score,
} from '../flap/domain.js'

const DT = 1 / 60
// How far the edge bots aim from the gap centre, towards the top or bottom
// of the gap. Small enough that a full flap arc still fits inside the gap.
const EDGE_SLACK = 10

function seededRandom(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

// The first obstacle the flyer has not fully passed yet.
function nextObstacle(game) {
  return game.obstacles.find((obstacle) => obstacle.x + obstacle.width > WORLD.flyerX)
}

// Play a whole game with a bot. The bot flaps whenever the flyer sits below
// its target line, with a short cooldown so it flaps like a player, not
// every tick. The target is the next gap's centre, or a point EDGE_SLACK
// above or below it for the 'top' and 'bottom' bots. Between obstacles the
// bot holds the middle of the sky.
function playGame(pair, seed, aim, targetDistance) {
  const game = createGame(pair.id, { random: seededRandom(seed) })
  press(game)
  const slack = aim === 'top' ? -EDGE_SLACK : aim === 'bottom' ? EDGE_SLACK : 0
  let cooldown = 0
  while (game.state === 'running' && game.distance < targetDistance) {
    const obstacle = nextObstacle(game)
    const target = obstacle ? obstacle.gapY + slack : WORLD.groundY / 2
    cooldown -= DT
    if (game.flyer.y > target && cooldown <= 0) {
      press(game)
      cooldown = 0.15
    }
    step(game, DT)
  }
  return game
}

// Distance to cover before the speed ramp is exhausted and the game has
// played at the cap for a while.
const distancePastCap = () => (SPEED.max - SPEED.start) / SPEED.rampPerUnit + 10000

test('the game ships at least three character and obstacle pairs', () => {
  assert.ok(PAIRS.length >= 3, 'the toggle needs at least three pairs')
  assert.equal(new Set(PAIRS.map((pair) => pair.id)).size, PAIRS.length)
  for (const pair of PAIRS) {
    assert.ok(pair.name.length > 0, 'each pair needs a name for the toggle')
    assert.ok(pair.flyer.width > 0 && pair.flyer.height > 0)
    assert.ok(pair.obstacleWidths.length >= 2, `${pair.id} needs obstacle variety`)
    for (const width of pair.obstacleWidths) assert.ok(width > 0)
    // A flap from the target line rises one apex; a fall crosses the line
    // by at most a tick of speed. Both must fit inside the gap with the
    // flyer's own half-height and a little grace.
    const needed = flapApex() + pair.flyer.height / 2 + 12
    assert.ok(
      pair.gapHeight / 2 >= needed,
      `${pair.id} gap ${pair.gapHeight} is too tight (needs ${2 * needed})`,
    )
  }
})

test('an unknown pair id falls back to the first pair', () => {
  assert.equal(pairFor('nope').id, PAIRS[0].id)
  assert.equal(pairFor(null).id, PAIRS[0].id)
})

test('a new game waits for a press before anything moves', () => {
  const game = createGame(PAIRS[0].id, { random: seededRandom(1) })
  assert.equal(game.state, 'ready')
  assert.equal(game.distance, 0)
  assert.equal(game.obstacles.length, 0)
  assert.equal(score(game), 0)
  const y = game.flyer.y
  step(game, 1)
  assert.equal(game.state, 'ready')
  assert.equal(game.flyer.y, y)
  assert.equal(game.distance, 0)
})

test('the button starts the game with a flap, and each later press flaps', () => {
  const game = createGame(PAIRS[0].id, { random: seededRandom(1) })
  press(game)
  assert.equal(game.state, 'running')
  assert.ok(game.flyer.vy < 0, 'the starting press should flap upward')
  const before = game.flyer.y
  step(game, DT)
  assert.ok(game.flyer.y < before, 'the flyer should rise after a flap')
  assert.ok(game.obstacles.length >= 1, 'the first gate should be on its way')

  for (let i = 0; i < 20; i++) step(game, DT)
  assert.ok(game.flyer.vy > 0, 'gravity should have turned the flyer downward')
  press(game)
  assert.equal(game.flyer.vy, -PHYSICS.flapVelocity, 'a flap resets the fall')
})

test('gravity pulls the flyer down faster and faster', () => {
  const game = createGame(PAIRS[0].id, { random: seededRandom(1) })
  press(game)
  game.flyer.vy = 0
  step(game, DT)
  const first = game.flyer.vy
  step(game, DT)
  assert.ok(game.flyer.vy > first, 'the fall should accelerate')
  assert.ok(first > 0)
})

test('speed rises gradually with distance and stops at its cap', () => {
  assert.equal(speedAt(0), SPEED.start)
  assert.ok(speedAt(1000) > speedAt(0))
  assert.ok(speedAt(1000) - speedAt(0) <= 12, 'the ramp should be very gradual')
  assert.equal(speedAt(Number.MAX_SAFE_INTEGER), SPEED.max)
  const distanceToCap = (SPEED.max - SPEED.start) / SPEED.rampPerUnit
  assert.ok(distanceToCap > 30000, 'reaching top speed should take a long game')
})

test('hitting the ground ends the game and freezes the world', () => {
  const game = createGame(PAIRS[0].id, { random: seededRandom(1) })
  press(game)
  game.obstacles.length = 0
  game.nextSpawnDistance = Infinity
  for (let i = 0; i < 600 && game.state === 'running'; i++) step(game, DT)
  assert.equal(game.state, 'over')
  assert.ok(game.flyer.y + game.pair.flyer.height / 2 >= WORLD.groundY - 1)
  const distance = game.distance
  step(game, DT)
  assert.equal(game.distance, distance, 'the world should be frozen after a crash')
})

test('hitting the ceiling ends the game', () => {
  const game = createGame(PAIRS[0].id, { random: seededRandom(1) })
  press(game)
  game.obstacles.length = 0
  game.nextSpawnDistance = Infinity
  for (let i = 0; i < 600 && game.state === 'running'; i++) {
    press(game)
    step(game, DT)
  }
  assert.equal(game.state, 'over')
  assert.ok(game.flyer.y - game.pair.flyer.height / 2 <= 1)
})

test('hitting an obstacle ends the game; flying through the gap does not', () => {
  const pair = PAIRS[0]
  const game = createGame(pair.id, { random: seededRandom(1) })
  press(game)
  game.obstacles.length = 0
  game.nextSpawnDistance = Infinity
  game.obstacles.push({
    x: WORLD.flyerX + 30,
    width: 64,
    gapY: game.flyer.y + pair.gapHeight, // gap far below the flyer
    gapHeight: pair.gapHeight,
    passed: false,
  })
  for (let i = 0; i < 60 && game.state === 'running'; i++) step(game, DT)
  assert.equal(game.state, 'over')

  const safe = createGame(pair.id, { random: seededRandom(1) })
  press(safe)
  safe.obstacles.length = 0
  safe.nextSpawnDistance = Infinity
  safe.obstacles.push({
    x: WORLD.flyerX + 30,
    width: 64,
    gapY: WORLD.groundY / 2,
    gapHeight: pair.gapHeight,
    passed: false,
  })
  // Hold the flyer on the gap line while the gate scrolls past.
  for (let i = 0; i < 240 && safe.state === 'running'; i++) {
    if (safe.flyer.y > WORLD.groundY / 2) press(safe)
    step(safe, DT)
  }
  assert.equal(safe.state, 'running')
  assert.equal(score(safe), 1, 'the cleared gate should score exactly one point')
})

test('each cleared gate scores once, and a crash restart resets everything', () => {
  const pair = PAIRS[0]
  const game = createGame(pair.id, { random: seededRandom(2) })
  press(game)
  game.nextSpawnDistance = Infinity
  const gapY = WORLD.groundY / 2
  game.obstacles.length = 0
  for (const x of [WORLD.flyerX + 30, WORLD.flyerX + 400]) {
    game.obstacles.push({ x, width: 64, gapY, gapHeight: pair.gapHeight, passed: false })
  }
  for (let i = 0; i < 600 && game.state === 'running' && score(game) < 2; i++) {
    if (game.flyer.y > gapY) press(game)
    step(game, DT)
  }
  assert.equal(score(game), 2)
  for (let i = 0; i < 60; i++) {
    if (game.flyer.y > gapY) press(game)
    step(game, DT)
  }
  assert.equal(score(game), 2, 'a cleared gate must not score twice')

  game.flyer.y = WORLD.groundY // force a ground crash
  step(game, DT)
  assert.equal(game.state, 'over')
  press(game)
  assert.equal(game.state, 'running')
  assert.equal(game.distance, 0)
  assert.equal(score(game), 0)
  assert.equal(game.obstacles.length, 0)
  step(game, DT)
  assert.ok(game.obstacles.length >= 1, 'a fresh game sends a new first pair')
})

test('each pair starts a fresh game with its own flyer size', () => {
  for (const pair of PAIRS) {
    const game = createGame(pair.id)
    assert.equal(game.pair.id, pair.id)
    assert.deepEqual(game.pair.flyer, pair.flyer)
    assert.equal(game.state, 'ready')
    assert.equal(game.obstacles.length, 0)
  }
})

test('gap centres stay inside the sky with room for a full flap arc', () => {
  for (const pair of PAIRS) {
    const { min, max } = gapRange(pair)
    assert.ok(min - flapApex() - pair.flyer.height / 2 > 0, 'top gap must clear the ceiling')
    assert.ok(
      max + pair.flyer.height / 2 + 12 < WORLD.groundY,
      'bottom gap must clear the ground',
    )
    assert.ok(max - min >= SPAWN.maxShift, 'the gap range should allow the full shift')
  }
})

test('spawned pairs keep fair spacing and a reachable gap shift at every speed', () => {
  for (const pair of PAIRS) {
    const game = createGame(pair.id, { random: seededRandom(7) })
    press(game)
    const travel = WORLD.spawnX - (WORLD.flyerX + pair.flyer.width)
    let previous = null
    let checked = 0

    // Watch pairs appear. Keep a centre bot running so the world stays
    // alive, and check each new pair against the one before it.
    for (let i = 0; i < 9000 && checked < 40; i++) {
      step(game, DT)
      const spawned = game.obstacles[game.obstacles.length - 1]
      if (game.obstacles.length > 0 && spawned !== previous) {
        if (previous) {
          const edgeGap = spawned.x - (previous.x + previous.width)
          // Both pairs travel together, so this gap never changes.
          assert.ok(
            Math.abs(spawned.gapY - previous.gapY) <= SPAWN.maxShift,
            `${pair.id}: gap shift ${Math.abs(spawned.gapY - previous.gapY)} is too far`,
          )
          const arrival = speedAt(game.distance + travel)
          // Worst case: the flyer must climb the full shift at a player's
          // flap pace, then settle onto the new line before the pair arrives.
          const required =
            (SPAWN.maxShift / SPAWN.climbRate + SPAWN.fairness * flapCycle()) * arrival
          assert.ok(
            edgeGap >= required,
            `${pair.id}: gap ${edgeGap.toFixed(1)} between pairs is too tight ` +
              `(needs ${required.toFixed(1)})`,
          )
          checked++
        }
        previous = spawned
      }
      const obstacle = nextObstacle(game)
      const target = obstacle ? obstacle.gapY : WORLD.groundY / 2
      if (game.flyer.y > target && i % 9 === 0) press(game)
      assert.equal(game.state, 'running', 'the observer bot should never crash')
    }
    assert.ok(checked >= 20, `${pair.id} did not spawn enough pairs to check`)
  }
})

test('a bot aiming at gap centres survives to top speed', () => {
  const target = distancePastCap()
  for (const pair of PAIRS) {
    for (const seed of [1, 2, 3]) {
      const game = playGame(pair, seed, 'centre', target)
      assert.equal(game.state, 'running', `${pair.id} seed ${seed}: crashed at ${game.distance}`)
      assert.ok(game.distance >= target, `${pair.id} seed ${seed}: stopped early`)
      assert.ok(score(game) > 50, `${pair.id} seed ${seed}: should have cleared many pairs`)
    }
  }
})

test('bots aiming near the top and bottom of each gap also survive', () => {
  const target = distancePastCap()
  for (const pair of PAIRS) {
    for (const aim of ['top', 'bottom']) {
      for (const seed of [1, 2, 3]) {
        const game = playGame(pair, seed, aim, target)
        assert.equal(
          game.state,
          'running',
          `${pair.id} ${aim} seed ${seed}: crashed at ${game.distance}`,
        )
        assert.ok(game.distance >= target, `${pair.id} ${aim} seed ${seed}: stopped early`)
      }
    }
  }
})