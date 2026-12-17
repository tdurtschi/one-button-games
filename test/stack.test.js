import test from 'node:test'
import assert from 'node:assert/strict'

import {
  PALETTES,
  paletteFor,
  WORLD,
  BLOCK,
  SPEED,
  PERFECT,
  speedAt,
  createTower,
  press,
  step,
  score,
} from '../stack/domain.js'

const DT = 1 / 60

function top(tower) {
  return tower.floors[tower.floors.length - 1]
}

// Place the moving block at an exact offset from the block below and drop
// it. The overlap math is the heart of the game, so the tests set the
// offset directly instead of timing a press.
function dropAt(tower, offset) {
  tower.moving.x = top(tower).x + offset
  press(tower)
}

test('the game ships at least three palettes', () => {
  assert.ok(PALETTES.length >= 3, 'the toggle needs at least three palettes')
  assert.equal(new Set(PALETTES.map((palette) => palette.id)).size, PALETTES.length)
  for (const palette of PALETTES) {
    assert.ok(palette.name.length > 0, 'each palette needs a name for the toggle')
    assert.equal(palette.sky.length, 2, 'each palette needs a sky gradient')
  }
})

test('an unknown palette id falls back to the first palette', () => {
  assert.equal(paletteFor('nope'), PALETTES[0])
  assert.equal(paletteFor(PALETTES[1].id), PALETTES[1])
})

test('a new tower waits with one centered base block and score zero', () => {
  const tower = createTower(PALETTES[0].id)
  assert.equal(tower.state, 'ready')
  assert.equal(tower.floors.length, 1)
  assert.equal(top(tower).width, BLOCK.baseWidth)
  assert.equal(top(tower).x, (WORLD.width - BLOCK.baseWidth) / 2)
  assert.equal(score(tower), 0)
  const x = tower.moving.x
  step(tower, DT)
  assert.equal(tower.moving.x, x, 'nothing moves before the first press')
})

test('the first press starts the slide and the block bounces off the edges', () => {
  const tower = createTower(PALETTES[0].id)
  press(tower)
  assert.equal(tower.state, 'running')
  let minX = Infinity
  let maxX = -Infinity
  let flips = 0
  let lastDir = tower.moving.dir
  for (let i = 0; i < 60 * 20; i++) {
    step(tower, DT)
    minX = Math.min(minX, tower.moving.x)
    maxX = Math.max(maxX, tower.moving.x)
    if (tower.moving.dir !== lastDir) flips++
    lastDir = tower.moving.dir
  }
  assert.ok(minX >= 0, 'the block never leaves the left edge')
  assert.ok(maxX <= WORLD.width - tower.moving.width, 'the block never leaves the right edge')
  assert.ok(flips >= 4, 'the block keeps bouncing back and forth')
})

test('a perfectly aligned drop keeps the full width and adds a floor', () => {
  const tower = createTower(PALETTES[0].id)
  press(tower)
  dropAt(tower, 0)
  assert.equal(tower.floors.length, 2)
  assert.equal(score(tower), 1)
  assert.equal(top(tower).width, BLOCK.baseWidth)
  assert.equal(top(tower).x, (WORLD.width - BLOCK.baseWidth) / 2)
  assert.equal(tower.falling.length, 0, 'nothing is sliced off a perfect drop')
})

test('an off-center drop keeps exactly the overlap and slices the overhang', () => {
  const tower = createTower(PALETTES[0].id)
  press(tower)
  const base = top(tower)

  // Shifted right by 40: the left 40 of the base is uncovered, the right
  // 40 of the moving block hangs over and falls.
  dropAt(tower, 40)
  assert.equal(top(tower).width, BLOCK.baseWidth - 40)
  assert.equal(top(tower).x, base.x + 40)
  assert.equal(tower.falling.length, 1)
  assert.equal(tower.falling[0].width, 40)
  assert.equal(tower.falling[0].x, base.x + BLOCK.baseWidth)

  // Shifted left by 30 from the new top: the overhang falls on the left.
  const second = top(tower)
  dropAt(tower, -30)
  assert.equal(top(tower).width, BLOCK.baseWidth - 70)
  assert.equal(top(tower).x, second.x)
  assert.equal(tower.falling[1].width, 30)
  assert.equal(tower.falling[1].x, second.x - 30)
})

test('the tower shrinks floor by floor and the score counts floors stacked', () => {
  const tower = createTower(PALETTES[0].id)
  press(tower)
  for (let i = 1; i <= 5; i++) {
    dropAt(tower, 20)
    assert.equal(top(tower).width, BLOCK.baseWidth - 20 * i)
    assert.equal(score(tower), i)
    assert.equal(tower.moving.width, top(tower).width, 'the next block inherits the width')
  }
})

test('a near-perfect drop within the tolerance snaps and keeps the full width', () => {
  const tower = createTower(PALETTES[0].id)
  press(tower)
  const base = top(tower)
  dropAt(tower, PERFECT)
  assert.equal(top(tower).width, BLOCK.baseWidth, 'the tolerance edge still counts as perfect')
  assert.equal(top(tower).x, base.x, 'a perfect drop snaps back onto the block below')
  assert.equal(tower.falling.length, 0)

  dropAt(tower, PERFECT + 1)
  assert.equal(top(tower).width, BLOCK.baseWidth - PERFECT - 1, 'just outside the tolerance slices')
  assert.equal(tower.falling.length, 1)
})

test('a drop that misses the tower entirely ends the game', () => {
  const tower = createTower(PALETTES[0].id)
  press(tower)
  dropAt(tower, 10)
  const floors = tower.floors.length
  const width = top(tower).width

  // Exactly one width away: the edges touch but nothing overlaps.
  dropAt(tower, width)
  assert.equal(tower.state, 'over')
  assert.equal(tower.floors.length, floors, 'a miss adds no floor')
  assert.equal(score(tower), 1)
  assert.equal(tower.falling.at(-1).width, width, 'the whole missed block falls away')

  const before = score(tower)
  step(tower, DT)
  assert.equal(score(tower), before, 'an ended tower does not keep playing')
})

test('one press after a miss restarts a fresh running tower with the same palette', () => {
  const tower = createTower(PALETTES[1].id)
  press(tower)
  dropAt(tower, 10)
  dropAt(tower, top(tower).width)
  assert.equal(tower.state, 'over')
  press(tower)
  assert.equal(tower.state, 'running')
  assert.equal(tower.palette, PALETTES[1])
  assert.equal(score(tower), 0)
  assert.equal(top(tower).width, BLOCK.baseWidth)
})

test('the slide speed rises very gradually per floor and stops at a cap', () => {
  assert.equal(speedAt(0), SPEED.start)
  assert.equal(speedAt(10), SPEED.start + 10 * SPEED.rampPerFloor)
  assert.ok(SPEED.rampPerFloor * 10 < SPEED.start * 0.2, 'ten floors barely change the speed')
  const pastCap = (SPEED.max - SPEED.start) / SPEED.rampPerFloor + 100
  assert.equal(speedAt(pastCap), SPEED.max)
  for (let n = 0; n < pastCap; n++) {
    assert.ok(speedAt(n + 1) >= speedAt(n), 'the speed never drops')
  }
})

test('sliced pieces fall under gravity and leave the world', () => {
  const tower = createTower(PALETTES[0].id)
  press(tower)
  dropAt(tower, 40)
  const piece = tower.falling[0]
  const y0 = piece.y
  step(tower, DT)
  assert.ok(piece.y < y0, 'the slice falls')
  assert.ok(piece.vy < 0, 'gravity pulls it down')
  for (let i = 0; i < 60 * 5; i++) step(tower, DT)
  assert.equal(tower.falling.length, 0, 'fallen pieces are cleaned up')
})

// Play a whole game with a bot that drops at a fixed offset from the block
// below, stepping the slide between drops like a real player would.
function playGame(offset, floors) {
  const tower = createTower(PALETTES[0].id)
  press(tower)
  for (let i = 0; i < floors && tower.state === 'running'; i++) {
    for (let t = 0; t < 30; t++) step(tower, DT)
    dropAt(tower, offset)
  }
  return tower
}

test('a perfect bot stacks a tall tower without losing width', () => {
  const tower = playGame(0, 40)
  assert.equal(tower.state, 'running')
  assert.equal(score(tower), 40)
  assert.equal(top(tower).width, BLOCK.baseWidth)
})

test('a sloppy bot narrows the tower until a drop misses entirely', () => {
  const tower = playGame(30, 100)
  assert.equal(tower.state, 'over')
  assert.ok(score(tower) >= 5, 'the tower narrows over several floors before the miss')
  assert.ok(score(tower) < 100)
  assert.equal(top(tower).width, BLOCK.baseWidth - 30 * score(tower))
})