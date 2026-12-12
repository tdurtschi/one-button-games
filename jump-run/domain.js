// Jump Run domain logic. No rendering or input here.
//
// The runner holds a fixed spot near the left edge while the world scrolls
// past. One press starts a waiting run, jumps a live one, and restarts a
// crashed one. Speed rises with the distance run, so obstacles arrive
// faster the longer the run survives.
//
// Fairness rule: every obstacle must stay jumpable at every speed. A jump
// lasts `airTime()`, and the runner's feet must be above the obstacle for
// the whole time the two boxes overlap. So the spawner keeps at least
// `GAP.fairness` jump arcs of space between obstacles, measured at the
// speed the next obstacle will arrive with. That leaves room to land after
// the latest possible jump and rise clear of the next one. The tests play
// whole runs with bots that jump at both edges of the safe window to prove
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

// Speed grows with the distance run, very gradually, and stops at a cap.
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
function arrivalSpeed(run, spawnDistance) {
  const travel = WORLD.spawnX - (WORLD.runnerX + run.pair.runner.width)
  return speedAt(spawnDistance + travel)
}

// Where the spawner places the next obstacle: far enough after this one
// that a player who jumps at the last safe moment still lands in time to
// clear the next. The arrival speed depends on the answer, so the same
// equation is walked a few times; it converges at once because the ramp is
// tiny. A little random extra space breaks up the rhythm without ever
// making the gap tighter.
function scheduleNextSpawn(run, spawnDistance, obstacle) {
  let next = spawnDistance + obstacle.width + GAP.min
  for (let attempt = 0; attempt < 3; attempt++) {
    const arcs = GAP.fairness * (1 + run.random() * 0.5)
    const gap = Math.max(GAP.min, Math.ceil(arcs * arrivalSpeed(run, next) * airTime()))
    next = spawnDistance + obstacle.width + gap
  }
  return next
}

export function createRun(pairId, { random = Math.random } = {}) {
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
export function score(run) {
  return Math.floor(run.distance / 10)
}

// The one button. It starts a waiting run, jumps a running one, and
// restarts a crashed one. A press mid-air does nothing.
export function press(run) {
  if (run.state === 'ready') {
    run.state = 'running'
    return
  }
  if (run.state === 'over') {
    const { pair, random } = run
    Object.assign(run, createRun(pair.id, { random }), { state: 'running' })
    return
  }
  if (!run.runner.airborne) {
    run.runner.airborne = true
    run.runner.vy = PHYSICS.jumpVelocity
  }
}

// Advance the world by dt seconds. A run only moves while it is live.
export function step(run, dt) {
  if (run.state !== 'running') return

  const speed = speedAt(run.distance)
  run.distance += speed * dt

  // Runner arc: up, then down, landing flat on the ground.
  if (run.runner.airborne) {
    run.runner.vy -= PHYSICS.gravity * dt
    run.runner.height += run.runner.vy * dt
    if (run.runner.height <= 0) {
      run.runner.height = 0
      run.runner.vy = 0
      run.runner.airborne = false
    }
  }

  // The world scrolls. Obstacles travel together and keep their spacing.
  for (const obstacle of run.obstacles) obstacle.x -= speed * dt
  run.obstacles = run.obstacles.filter((obstacle) => obstacle.x + obstacle.width > -60)

  // Spawn every obstacle the run has scheduled, then schedule the next.
  while (run.distance >= run.nextSpawnDistance) {
    const shapes = run.pair.obstacles
    const shape = shapes[Math.floor(run.random() * shapes.length)]
    const overshoot = run.distance - run.nextSpawnDistance
    const obstacle = { x: WORLD.spawnX - overshoot, width: shape.width, height: shape.height }
    run.obstacles.push(obstacle)
    run.nextSpawnDistance = scheduleNextSpawn(run, run.nextSpawnDistance, obstacle)
  }

  // A crash is any overlap with the runner's box while its feet sit below
  // the obstacle top.
  const front = WORLD.runnerX + run.pair.runner.width
  for (const obstacle of run.obstacles) {
    if (
      obstacle.x < front &&
      obstacle.x + obstacle.width > WORLD.runnerX &&
      run.runner.height < obstacle.height
    ) {
      run.state = 'over'
      return
    }
  }
}
