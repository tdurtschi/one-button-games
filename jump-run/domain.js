// Jump Run domain logic. No rendering or input here.
//
// The runner holds a fixed spot near the left edge while the world scrolls
// past. One press starts a waiting game, jumps a live one, and restarts a
// crashed one. Speed rises with the distance game, so obstacles arrive
// faster the longer the game survives.
//
// Fairness rule: every obstacle must stay jumpable at every speed. A jump
// lasts `airTime()`, and the runner's feet must be above the obstacle for
// the whole time the two boxes overlap. So the spawner keeps at least
// `GAP.fairness` jump arcs of space between obstacles, measured at the
// speed the next obstacle will arrive with. That leaves room to land after
// the latest possible jump and rise clear of the next one. The tests play
// whole games with bots that jump at both edges of the safe window to prove
// the rule holds end to end.

// Character and obstacle pairs for the toggle, easiest shapes first.
export const PAIRS = [
  {
    id: 'dino',
    name: 'Dino',
    runner: { width: 34, height: 38 },
    obstacles: [
      { width: 14, height: 26 }, // small cactus
      { width: 16, height: 34 }, // tall cactus
      { width: 38, height: 26 }, // cactus cluster
    ],
  },
  {
    id: 'penguin',
    name: 'Penguin',
    runner: { width: 32, height: 40 },
    obstacles: [
      { width: 14, height: 30 }, // ice spike
      { width: 12, height: 38 }, // tall ice spike
    ],
  },
  {
    id: 'robot',
    name: 'Robot',
    runner: { width: 32, height: 36 },
    obstacles: [
      { width: 26, height: 24 }, // small crate
      { width: 30, height: 28 }, // big crate
    ],
  },
]

// An unknown pair id falls back to the first pair.
export function pairFor(id) {
  return PAIRS.find((pair) => pair.id === id) ?? PAIRS[0]
}

// The world is one screen wide. The runner keeps its spot; obstacles enter
// past the right edge and scroll left.
export const WORLD = {
  width: 800,
  height: 260,
  groundY: 210,
  runnerX: 70,
  spawnX: 840,
}

// A jump is one ballistic arc: up at jumpVelocity, down under gravity.
export const PHYSICS = { gravity: 1000, jumpVelocity: 330 }

// Speed grows with the distance game, very gradually, and stops at a cap.
export const SPEED = { start: 260, rampPerUnit: 0.008, max: 680 }

// Space between obstacles, edge to edge. `fairness` jump arcs at the
// arrival speed always exceed the worst case (one full arc to land plus
// the rise time of the next obstacle), with room to spare for players who
// cut it fine. `min` keeps early obstacles from clumping at slow speeds.
const GAP = { fairness: 1.6, min: 180 }

export function airTime() {
  return (2 * PHYSICS.jumpVelocity) / PHYSICS.gravity
}

// When a jump from the ground reaches, and later drops back past, a height.
export function jumpTimes(height) {
  const v = PHYSICS.jumpVelocity
  const g = PHYSICS.gravity
  const root = Math.sqrt(Math.max(0, v * v - 2 * g * height))
  return { rise: (v - root) / g, fall: (v + root) / g }
}

// The distances ahead of the runner at which a press clears an obstacle:
// anywhere from `earliest` (just before it is too late) to `latest` (just
// before the runner would come down onto it).
export function jumpWindow(speed, obstacle, runnerWidth) {
  const times = jumpTimes(obstacle.height)
  return {
    earliest: speed * times.rise,
    latest: speed * times.fall - obstacle.width - runnerWidth,
  }
}

export function speedAt(distance) {
  return Math.min(SPEED.max, SPEED.start + SPEED.rampPerUnit * distance)
}

// The speed an obstacle will carry when its leading edge reaches the
// runner, a little above the speed it spawns with.
function arrivalSpeed(game, spawnDistance) {
  const travel = WORLD.spawnX - (WORLD.runnerX + game.pair.runner.width)
  return speedAt(spawnDistance + travel)
}

// Where the spawner places the next obstacle: far enough after this one
// that a player who jumps at the last safe moment still lands in time to
// clear the next. The arrival speed depends on the answer, so the same
// equation is walked a few times; it converges at once because the ramp is
// tiny. A little random extra space breaks up the rhythm without ever
// making the gap tighter.
function scheduleNextSpawn(game, spawnDistance, obstacle) {
  let next = spawnDistance + obstacle.width + GAP.min
  for (let attempt = 0; attempt < 3; attempt++) {
    const arcs = GAP.fairness * (1 + game.random() * 0.5)
    const gap = Math.max(GAP.min, Math.ceil(arcs * arrivalSpeed(game, next) * airTime()))
    next = spawnDistance + obstacle.width + gap
  }
  return next
}

export function createGame(pairId, { random = Math.random } = {}) {
  return {
    pair: pairFor(pairId),
    state: 'ready', // ready | running | over
    distance: 0,
    obstacles: [],
    runner: { height: 0, vy: 0, airborne: false },
    nextSpawnDistance: 0,
    random,
  }
}

// The distance score, shown in metres.
export function score(game) {
  return Math.floor(game.distance / 10)
}

// The one button. It starts a waiting game, jumps a running one, and
// restarts a crashed one. A press mid-air does nothing.
export function press(game) {
  if (game.state === 'ready') {
    game.state = 'running'
    return
  }
  if (game.state === 'over') {
    const { pair, random } = game
    Object.assign(game, createGame(pair.id, { random }), { state: 'running' })
    return
  }
  if (!game.runner.airborne) {
    game.runner.airborne = true
    game.runner.vy = PHYSICS.jumpVelocity
  }
}

// Advance the world by dt seconds. A game only moves while it is live.
export function step(game, dt) {
  if (game.state !== 'running') return

  const speed = speedAt(game.distance)
  game.distance += speed * dt

  // Runner arc: up, then down, landing flat on the ground.
  if (game.runner.airborne) {
    game.runner.vy -= PHYSICS.gravity * dt
    game.runner.height += game.runner.vy * dt
    if (game.runner.height <= 0) {
      game.runner.height = 0
      game.runner.vy = 0
      game.runner.airborne = false
    }
  }

  // The world scrolls. Obstacles travel together and keep their spacing.
  for (const obstacle of game.obstacles) obstacle.x -= speed * dt
  game.obstacles = game.obstacles.filter((obstacle) => obstacle.x + obstacle.width > -60)

  // Spawn every obstacle the game has scheduled, then schedule the next.
  while (game.distance >= game.nextSpawnDistance) {
    const shapes = game.pair.obstacles
    const shape = shapes[Math.floor(game.random() * shapes.length)]
    const overshoot = game.distance - game.nextSpawnDistance
    const obstacle = { x: WORLD.spawnX - overshoot, width: shape.width, height: shape.height }
    game.obstacles.push(obstacle)
    game.nextSpawnDistance = scheduleNextSpawn(game, game.nextSpawnDistance, obstacle)
  }

  // A crash is any overlap with the runner's box while its feet sit below
  // the obstacle top.
  const front = WORLD.runnerX + game.pair.runner.width
  for (const obstacle of game.obstacles) {
    if (
      obstacle.x < front &&
      obstacle.x + obstacle.width > WORLD.runnerX &&
      game.runner.height < obstacle.height
    ) {
      game.state = 'over'
      return
    }
  }
}
