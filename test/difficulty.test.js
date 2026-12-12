import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DIFFICULTIES,
  tuningFor,
  createTrack,
  createGame,
  placeBalloons,
} from '../balloon-pop/game.js'

const RECT = { x: 100, y: 50, width: 400, height: 300, radius: 40 }

function seededRandom(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

test('difficulties run from easy to hard', () => {
  assert.deepEqual(DIFFICULTIES, ['easy', 'medium', 'hard'])
})

test('medium keeps the tuning the game already ships with', () => {
  assert.deepEqual(tuningFor('medium'), { speed: 170, popRadius: 80, balloonCount: 12 })
})

test('easy gives a slower car, a longer reach, and fewer balloons', () => {
  const easy = tuningFor('easy')
  const medium = tuningFor('medium')
  assert.ok(easy.speed < medium.speed)
  assert.ok(easy.popRadius > medium.popRadius)
  assert.ok(easy.balloonCount < medium.balloonCount)
})

test('hard gives a faster car, a shorter reach, and more balloons', () => {
  const hard = tuningFor('hard')
  const medium = tuningFor('medium')
  assert.ok(hard.speed > medium.speed)
  assert.ok(hard.popRadius < medium.popRadius)
  assert.ok(hard.balloonCount > medium.balloonCount)
})

test('every difficulty has a complete, playable tuning', () => {
  for (const name of DIFFICULTIES) {
    const tuning = tuningFor(name)
    assert.ok(tuning.speed > 0, `${name} needs a positive speed`)
    assert.ok(tuning.popRadius > 0, `${name} needs a positive popRadius`)
    assert.ok(
      Number.isInteger(tuning.balloonCount) && tuning.balloonCount > 0,
      `${name} needs a positive whole balloon count`,
    )
  }
})

test('an unknown difficulty falls back to the medium tuning', () => {
  assert.deepEqual(tuningFor('expert'), tuningFor('medium'))
  assert.deepEqual(tuningFor(null), tuningFor('medium'))
  assert.deepEqual(tuningFor('toString'), tuningFor('medium'))
})

test('a player who presses whenever a balloon is in reach finishes every difficulty', () => {
  for (const name of DIFFICULTIES) {
    const tuning = tuningFor(name)
    const track = createTrack(RECT)
    const balloons = placeBalloons(track, {
      count: tuning.balloonCount,
      popRadius: tuning.popRadius,
      random: seededRandom(9),
    })
    assert.equal(balloons.length, tuning.balloonCount)

    const game = createGame({
      track,
      balloons,
      speed: tuning.speed,
      popRadius: tuning.popRadius,
    })

    const dt = 1 / 120
    while (!game.over && game.elapsed < 30) {
      game.advance(dt)
      const { x, y } = game.vehicle
      const inReach = balloons.some(
        (balloon) =>
          !balloon.popped && Math.hypot(balloon.x - x, balloon.y - y) <= tuning.popRadius,
      )
      if (inReach) game.press()
    }

    assert.ok(game.over, `the ${name} round could not be finished`)
  }
})
