// Stack domain logic. No rendering or input here.
//
// A block slides back and forth above the tower. One press starts a
// waiting tower, drops the sliding block, and restarts a toppled one.
// Only the part that overlaps the block below stays; the overhang is
// sliced off and falls away, so the tower narrows as you play. A drop
// with no overlap at all ends the game.
//
// A drop within PERFECT pixels of the block below snaps back into line
// and keeps the full width. That rewards a steady hand without changing
// the core rule: what overlaps stays, what hangs off falls.
//
// World coordinates measure y upward from the ground, in pixels. Floor i
// sits at y = i * BLOCK.height. The renderer flips y for the canvas.

// Palettes for the toggle. Each carries a sky gradient and the hue the
// block colors cycle from.
export const PALETTES = [
  { id: 'day', name: 'Day', sky: ['#aee3f7', '#e9f8ff'], ground: '#efe0c0', hue: 160, sat: 62, light: 52 },
  { id: 'sunset', name: 'Sunset', sky: ['#ff9d5c', '#ffd9a0'], ground: '#e0a878', hue: 12, sat: 74, light: 56 },
  { id: 'night', name: 'Night', sky: ['#141b33', '#3a2f63'], ground: '#232a4d', hue: 210, sat: 58, light: 58 },
]

// An unknown palette id falls back to the first palette.
export function paletteFor(id) {
  return PALETTES.find((palette) => palette.id === id) ?? PALETTES[0]
}

// The world is one narrow screen. The tower grows up the middle while
// the camera rises to keep the sliding block in view.
export const WORLD = { width: 420, height: 640 }

export const BLOCK = { height: 30, baseWidth: 240 }

// The slide speeds up very gradually per floor stacked, and stops at a
// cap so a tall tower stays playable.
export const SPEED = { start: 200, rampPerFloor: 3, max: 520 }

// A drop this close to the block below counts as perfect.
export const PERFECT = 5

// Sliced pieces fall like the runner jumps: one gravity, no drag.
const GRAVITY = 1400

export function speedAt(floors) {
  return Math.min(SPEED.max, SPEED.start + SPEED.rampPerFloor * floors)
}

export function score(tower) {
  return tower.floors.length - 1
}

function top(tower) {
  return tower.floors[tower.floors.length - 1]
}

// The next sliding block inherits the tower's width and enters from
// alternating sides, so the player reads a fresh rhythm each floor.
function spawnMoving(tower) {
  const width = top(tower).width
  const fromLeft = tower.floors.length % 2 === 1
  tower.moving = {
    x: fromLeft ? 0 : WORLD.width - width,
    width,
    dir: fromLeft ? 1 : -1,
  }
}

export function createTower(paletteId) {
  const tower = {
    palette: paletteFor(paletteId),
    state: 'ready', // ready | running | over
    floors: [{ x: (WORLD.width - BLOCK.baseWidth) / 2, width: BLOCK.baseWidth }],
    moving: null,
    falling: [],
  }
  spawnMoving(tower)
  return tower
}

// A sliced-off piece, at the height of the floor it was cut from, drifting
// away from the tower as it falls.
function slice(tower, x, width, drift) {
  tower.falling.push({
    x,
    y: tower.floors.length * BLOCK.height,
    width,
    vx: drift,
    vy: 0,
  })
}

// The one button. It starts a waiting tower, drops the sliding block, and
// restarts a toppled one.
export function press(tower) {
  if (tower.state === 'ready') {
    tower.state = 'running'
    return
  }
  if (tower.state === 'over') {
    Object.assign(tower, createTower(tower.palette.id), { state: 'running' })
    return
  }

  const below = top(tower)
  const moving = tower.moving
  const offset = moving.x - below.x
  const overlap = below.width - Math.abs(offset)

  if (overlap <= 0) {
    // A complete miss: the whole block falls and the game ends.
    slice(tower, moving.x, moving.width, Math.sign(offset) * 60)
    tower.moving = null
    tower.state = 'over'
    return
  }

  if (Math.abs(offset) <= PERFECT) {
    tower.floors.push({ x: below.x, width: below.width })
  } else {
    const overhangX = offset > 0 ? below.x + below.width : moving.x
    slice(tower, overhangX, Math.abs(offset), Math.sign(offset) * 60)
    tower.floors.push({ x: Math.max(moving.x, below.x), width: overlap })
  }
  spawnMoving(tower)
}

// Advance the world by dt seconds. The slide only moves while the game is
// live; sliced pieces keep falling even after a miss.
export function step(tower, dt) {
  if (tower.state === 'running') {
    const moving = tower.moving
    moving.x += moving.dir * speedAt(score(tower)) * dt
    const maxX = WORLD.width - moving.width
    if (moving.x < 0) {
      moving.x = -moving.x
      moving.dir = 1
    } else if (moving.x > maxX) {
      moving.x = 2 * maxX - moving.x
      moving.dir = -1
    }
  }

  for (const piece of tower.falling) {
    piece.vy -= GRAVITY * dt
    piece.y += piece.vy * dt
    piece.x += piece.vx * dt
  }
  tower.falling = tower.falling.filter((piece) => piece.y > -2 * BLOCK.height)
}