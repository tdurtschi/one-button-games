// Flap domain logic. No rendering or input here.
//
// The flyer holds a fixed spot near the left edge while gates scroll
// past. A gate is two obstacles with a gap between them. One press starts
// a waiting game, flaps a live one, and
// restarts a crashed one. Each press kicks the flyer upward; gravity pulls
// it back down. Speed rises with the distance flown, very gradually.
//
// Fairness rule: every gap must stay flyable at every speed. A flap rises
// `flapApex()` pixels, so each gap is tall enough for a full flap arc plus
// the flyer's body and a tick of falling grace. Consecutive gap centres
// shift by at most `SPAWN.maxShift`, and the spawner keeps enough space
// between gates to climb that shift at a player's flap pace and settle
// onto the new line, measured at the speed the next gate arrives with.
// The tests play whole games with bots that aim at the centre and both
// edges of every gap to prove the rule holds end to end.

// Character and obstacle pairs for the toggle.
export const PAIRS = [
  {
    id: 'bird',
    name: 'Bird',
    flyer: { width: 34, height: 26 },
    gapHeight: 190,
    obstacleWidths: [64, 78], // pipes
  },
  {
    id: 'plane',
    name: 'Plane',
    flyer: { width: 40, height: 24 },
    gapHeight: 200,
    obstacleWidths: [70, 90], // storm clouds
  },
  {
    id: 'bee',
    name: 'Bee',
    flyer: { width: 30, height: 26 },
    gapHeight: 185,
    obstacleWidths: [56, 70], // flower stalks
  },
]

// An unknown pair id falls back to the first pair.
export function pairFor(id) {
  return PAIRS.find((pair) => pair.id === id) ?? PAIRS[0]
}

// The world is one screen tall. The flyer keeps its spot; gates enter past
// the right edge and scroll left. The ceiling is y = 0, the ground below.
export const WORLD = {
  width: 800,
  height: 480,
  groundY: 440,
  flyerX: 150,
  spawnX: 840,
}

// A flap kicks the flyer up at flapVelocity; gravity pulls it back down.
export const PHYSICS = { gravity: 1400, flapVelocity: 420 }

// Speed grows with the distance flown, very gradually, and stops at a cap.
export const SPEED = { start: 190, rampPerUnit: 0.005, max: 400 }

// `maxShift` caps how far consecutive gap centres move apart. `climbRate`
// is a conservative player's climb speed in pixels per second. `fairness`
// counts flap cycles of settling time after that climb, and `min` keeps
// early gates from clumping at slow speeds.
export const SPAWN = { maxShift: 130, climbRate: 250, fairness: 1.8, min: 280 }

// How high one flap rises, and how long a full up-and-down flap takes.
export function flapApex() {
  return PHYSICS.flapVelocity ** 2 / (2 * PHYSICS.gravity)
}

export function flapCycle() {
  return (2 * PHYSICS.flapVelocity) / PHYSICS.gravity
}

export function speedAt(distance) {
  return Math.min(SPEED.max, SPEED.start + SPEED.rampPerUnit * distance)
}

// Where gap centres may sit: a flap's arc above the highest line must
// clear the ceiling, and a tick of falling below the lowest must clear
// the ground.
export function gapRange(pair) {
  const half = pair.gapHeight / 2
  return { min: half + 24, max: WORLD.groundY - half - 24 }
}

export function createGame(pairId, { random = Math.random } = {}) {
  return {
    pair: pairFor(pairId),
    state: 'ready', // ready | running | over
    distance: 0,
    cleared: 0,
    obstacles: [],
    flyer: { y: WORLD.groundY / 2, vy: 0 },
    nextSpawnDistance: 0,
    lastGapY: null,
    random,
  }
}

// Each fully cleared gate scores one point.
export function score(game) {
  return game.cleared
}

// The one button. It starts a waiting game with a flap, flaps a running
// one, and restarts a crashed one.
export function press(game) {
  if (game.state === 'ready') {
    game.state = 'running'
    game.flyer.vy = -PHYSICS.flapVelocity
    return
  }
  if (game.state === 'over') {
    const { pair, random } = game
    Object.assign(game, createGame(pair.id, { random }), { state: 'running' })
    game.flyer.vy = -PHYSICS.flapVelocity
    return
  }
  game.flyer.vy = -PHYSICS.flapVelocity
}

// The speed a gate will carry when its leading edge reaches the flyer,
// a little above the speed it spawns with.
function arrivalSpeed(game, spawnDistance) {
  const travel = WORLD.spawnX - (WORLD.flyerX + game.pair.flyer.width)
  return speedAt(spawnDistance + travel)
}

// Where the spawner places the next gate: far enough after this one that
// a player can climb the full gap shift at a steady flap pace and still
// settle onto the new line before it arrives. The arrival speed depends
// on the answer, so the same equation is walked a few times; it converges
// at once because the ramp is tiny. A little random extra space breaks up
// the rhythm without ever making the gap tighter.
function scheduleNextSpawn(game, spawnDistance, obstacle) {
  let next = spawnDistance + obstacle.width + SPAWN.min
  for (let attempt = 0; attempt < 3; attempt++) {
    const cycles = SPAWN.fairness * (1 + game.random() * 0.5)
    const seconds = SPAWN.maxShift / SPAWN.climbRate + cycles * flapCycle()
    const gap = Math.max(SPAWN.min, Math.ceil(seconds * arrivalSpeed(game, next)))
    next = spawnDistance + obstacle.width + gap
  }
  return next
}

// Advance the world by dt seconds. A game only moves while it is live.
export function step(game, dt) {
  if (game.state !== 'running') return

  const speed = speedAt(game.distance)
  game.distance += speed * dt

  // The flyer: a flap kicks it up, gravity pulls it back down.
  game.flyer.vy += PHYSICS.gravity * dt
  game.flyer.y += game.flyer.vy * dt

  // The world scrolls. Gates travel together and keep their spacing.
  for (const obstacle of game.obstacles) obstacle.x -= speed * dt
  game.obstacles = game.obstacles.filter((obstacle) => obstacle.x + obstacle.width > -60)

  // Spawn every gate the game has scheduled, then schedule the next. Each
  // gap centre stays within SPAWN.maxShift of the one before it.
  while (game.distance >= game.nextSpawnDistance) {
    const widths = game.pair.obstacleWidths
    const width = widths[Math.floor(game.random() * widths.length)]
    const { min, max } = gapRange(game.pair)
    const gapY =
      game.lastGapY === null
        ? min + game.random() * (max - min)
        : Math.min(max, Math.max(min, game.lastGapY + (game.random() * 2 - 1) * SPAWN.maxShift))
    const overshoot = game.distance - game.nextSpawnDistance
    const obstacle = {
      x: WORLD.spawnX - overshoot,
      width,
      gapY,
      gapHeight: game.pair.gapHeight,
      passed: false,
    }
    game.obstacles.push(obstacle)
    game.lastGapY = gapY
    game.nextSpawnDistance = scheduleNextSpawn(game, game.nextSpawnDistance, obstacle)
  }

  // Each gate the flyer has fully cleared scores once.
  for (const obstacle of game.obstacles) {
    if (!obstacle.passed && obstacle.x + obstacle.width < WORLD.flyerX) {
      obstacle.passed = true
      game.cleared++
    }
  }

  // A crash is touching the ceiling, the ground, or either obstacle of a
  // gate while overlapping it.
  const half = game.pair.flyer.height / 2
  const top = game.flyer.y - half
  const bottom = game.flyer.y + half
  if (top <= 0 || bottom >= WORLD.groundY) {
    game.flyer.y = Math.min(WORLD.groundY - half, Math.max(half, game.flyer.y))
    game.state = 'over'
    return
  }
  const front = WORLD.flyerX + game.pair.flyer.width
  for (const obstacle of game.obstacles) {
    if (obstacle.x < front && obstacle.x + obstacle.width > WORLD.flyerX) {
      const gapTop = obstacle.gapY - obstacle.gapHeight / 2
      const gapBottom = obstacle.gapY + obstacle.gapHeight / 2
      if (top < gapTop || bottom > gapBottom) {
        game.state = 'over'
        return
      }
    }
  }
}