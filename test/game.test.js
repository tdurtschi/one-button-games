import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createTrack,
  createGame,
  placeBalloons,
  BALLOON_RADIUS,
} from '../balloon-pop/game.js'

const RECT = { x: 100, y: 50, width: 400, height: 300, radius: 40 }

function seededRandom(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function closeTo(actual, expected, tolerance = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`,
  )
}

test('track length is the perimeter of the rounded rectangle', () => {
  const track = createTrack(RECT)
  const straights = 2 * (RECT.width - 2 * RECT.radius) + 2 * (RECT.height - 2 * RECT.radius)
  const corners = 2 * Math.PI * RECT.radius
  closeTo(track.length, straights + corners)
})

test('track starts on the top edge, heading right', () => {
  const track = createTrack(RECT)
  const start = track.pointAt(0)
  closeTo(start.x, RECT.x + RECT.radius)
  closeTo(start.y, RECT.y)
  closeTo(start.angle, 0)
})

test('track follows the top edge then rounds the top-right corner', () => {
  const track = createTrack(RECT)
  const topStraight = RECT.width - 2 * RECT.radius

  const cornerStart = track.pointAt(topStraight)
  closeTo(cornerStart.x, RECT.x + RECT.width - RECT.radius)
  closeTo(cornerStart.y, RECT.y)

  // Halfway through the quarter-circle arc: 45 degrees around its center.
  const midArc = track.pointAt(topStraight + (RECT.radius * Math.PI) / 4)
  const cx = RECT.x + RECT.width - RECT.radius
  const cy = RECT.y + RECT.radius
  closeTo(midArc.x, cx + RECT.radius * Math.SQRT1_2)
  closeTo(midArc.y, cy - RECT.radius * Math.SQRT1_2)
  closeTo(midArc.angle, Math.PI / 4)
})

test('track heads down along the right edge', () => {
  const track = createTrack(RECT)
  const d = RECT.width - 2 * RECT.radius + (RECT.radius * Math.PI) / 2 + 10
  const p = track.pointAt(d)
  closeTo(p.x, RECT.x + RECT.width)
  closeTo(p.y, RECT.y + RECT.radius + 10)
  closeTo(p.angle, Math.PI / 2)
})

test('track distance wraps around the full loop', () => {
  const track = createTrack(RECT)
  const start = track.pointAt(0)
  const wrapped = track.pointAt(track.length + 25)
  const direct = track.pointAt(25)
  closeTo(wrapped.x, direct.x)
  closeTo(wrapped.y, direct.y)
  closeTo(track.pointAt(track.length).x, start.x)
  closeTo(track.pointAt(track.length).y, start.y)
})

test('vehicle moves at a constant rate along the track, even through corners', () => {
  const track = createTrack(RECT)
  const balloons = [{ x: -1000, y: -1000, popped: false }]
  const game = createGame({ track, balloons, speed: 120, popRadius: 70 })
  const topStraight = RECT.width - 2 * RECT.radius

  game.advance(topStraight / 120)
  closeTo(game.vehicle.x, RECT.x + RECT.width - RECT.radius)
  closeTo(game.vehicle.y, RECT.y)

  // Same time step again: same distance travelled, now around the corner.
  game.advance(topStraight / 120)
  const expected = track.pointAt(2 * topStraight)
  closeTo(game.vehicle.x, expected.x)
  closeTo(game.vehicle.y, expected.y)
  closeTo(game.elapsed, (2 * topStraight) / 120)
})

test('press pops every balloon within the pop radius and leaves the rest', () => {
  const track = createTrack(RECT)
  const start = track.pointAt(0)
  const near = { x: start.x + 30, y: start.y + 30, popped: false } // distance ~42
  const edge = { x: start.x + 70, y: start.y, popped: false } // exactly at radius
  const far = { x: start.x + 71, y: start.y, popped: false } // just outside
  const game = createGame({ track, balloons: [near, edge, far], speed: 120, popRadius: 70 })

  const popped = game.press()
  assert.deepEqual(popped, [near, edge])
  assert.equal(near.popped, true)
  assert.equal(edge.popped, true)
  assert.equal(far.popped, false)
})

test('press with nothing in range pops nothing', () => {
  const track = createTrack(RECT)
  const start = track.pointAt(0)
  const balloon = { x: start.x, y: start.y + 200, popped: false }
  const game = createGame({ track, balloons: [balloon], speed: 120, popRadius: 70 })

  assert.deepEqual(game.press(), [])
  assert.equal(balloon.popped, false)
  assert.equal(game.over, false)
})

test('press does not pop an already popped balloon again', () => {
  const track = createTrack(RECT)
  const start = track.pointAt(0)
  const balloon = { x: start.x, y: start.y, popped: true }
  const game = createGame({ track, balloons: [balloon], speed: 120, popRadius: 70 })

  assert.deepEqual(game.press(), [])
})

test('game is over once every balloon is popped, and then freezes', () => {
  const track = createTrack(RECT)
  const start = track.pointAt(0)
  const balloons = [
    { x: start.x, y: start.y + 10, popped: false },
    { x: start.x + 20, y: start.y, popped: false },
  ]
  const game = createGame({ track, balloons, speed: 120, popRadius: 70 })
  assert.equal(game.over, false)

  game.press()
  assert.equal(game.over, true)

  const frozen = { ...game.vehicle }
  const elapsed = game.elapsed
  game.advance(1)
  closeTo(game.vehicle.x, frozen.x)
  closeTo(game.vehicle.y, frozen.y)
  closeTo(game.elapsed, elapsed)
  assert.deepEqual(game.press(), [])
})

test('placed balloons are all reachable from the track and do not overlap', () => {
  const track = createTrack(RECT)
  const popRadius = 70
  const balloons = placeBalloons(track, {
    count: 12,
    popRadius,
    random: seededRandom(42),
  })
  assert.equal(balloons.length, 12)

  const samples = []
  for (let d = 0; d < track.length; d += 2) samples.push(track.pointAt(d))

  for (const balloon of balloons) {
    assert.equal(balloon.popped, false)
    const nearest = Math.min(...samples.map((p) => distance(p, balloon)))
    assert.ok(
      nearest <= popRadius,
      `balloon at (${balloon.x}, ${balloon.y}) is ${nearest} from the track, out of reach`,
    )
  }

  for (let i = 0; i < balloons.length; i++) {
    for (let j = i + 1; j < balloons.length; j++) {
      assert.ok(
        distance(balloons[i], balloons[j]) >= 2 * BALLOON_RADIUS,
        `balloons ${i} and ${j} overlap`,
      )
    }
  }
})
