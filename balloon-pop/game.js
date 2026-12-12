// Balloon Pop domain logic. No rendering or input here.
//
// The track is a rounded rectangle travelled clockwise from the top edge.
// The vehicle moves along it at a constant speed. A press pops every balloon
// whose center is within popRadius of the vehicle. The game is over when
// every balloon is popped.

// Difficulties, easiest first. Each names a tuning for a round: how fast the
// car drives, how far a press reaches, and how many balloons must be popped.
// Medium is the tuning the game originally shipped with.
export const DIFFICULTIES = ['easy', 'medium', 'hard']

const DIFFICULTY_TUNINGS = {
  easy: { speed: 120, popRadius: 110, balloonCount: 8 },
  medium: { speed: 170, popRadius: 80, balloonCount: 12 },
  hard: { speed: 230, popRadius: 60, balloonCount: 18 },
}

export function tuningFor(difficulty) {
  return Object.hasOwn(DIFFICULTY_TUNINGS, difficulty)
    ? DIFFICULTY_TUNINGS[difficulty]
    : DIFFICULTY_TUNINGS.medium
}

export const BALLOON_RADIUS = 14

export function createTrack({ x, y, width, height, radius }) {
  const r = radius
  const arcLength = (Math.PI / 2) * r

  // Each segment maps a distance along itself to a point and heading angle.
  const arc = (cx, cy, startAngle) => (d) => {
    const angle = startAngle + d / r
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
      angle: angle + Math.PI / 2,
    }
  }
  const segments = [
    { length: width - 2 * r, at: (d) => ({ x: x + r + d, y, angle: 0 }) },
    { length: arcLength, at: arc(x + width - r, y + r, -Math.PI / 2) },
    { length: height - 2 * r, at: (d) => ({ x: x + width, y: y + r + d, angle: Math.PI / 2 }) },
    { length: arcLength, at: arc(x + width - r, y + height - r, 0) },
    { length: width - 2 * r, at: (d) => ({ x: x + width - r - d, y: y + height, angle: Math.PI }) },
    { length: arcLength, at: arc(x + r, y + height - r, Math.PI / 2) },
    { length: height - 2 * r, at: (d) => ({ x, y: y + height - r - d, angle: -Math.PI / 2 }) },
    { length: arcLength, at: arc(x + r, y + r, Math.PI) },
  ].filter((segment) => segment.length > 0)

  const length = segments.reduce((total, segment) => total + segment.length, 0)

  return {
    length,
    pointAt(distance) {
      let d = ((distance % length) + length) % length
      for (const segment of segments) {
        if (d <= segment.length) return segment.at(d)
        d -= segment.length
      }
      return segments[segments.length - 1].at(segments[segments.length - 1].length)
    },
  }
}

export function placeBalloons(track, { count, popRadius, random = Math.random }) {
  const balloons = []
  const minGap = 2 * BALLOON_RADIUS + 4
  const minOffset = BALLOON_RADIUS + 6
  const maxOffset = popRadius * 0.85

  for (let attempt = 0; balloons.length < count && attempt < count * 200; attempt++) {
    const point = track.pointAt(random() * track.length)
    const offset = minOffset + random() * (maxOffset - minOffset)
    const side = random() < 0.5 ? -1 : 1
    const normal = point.angle + Math.PI / 2
    const balloon = {
      x: point.x + side * offset * Math.cos(normal),
      y: point.y + side * offset * Math.sin(normal),
      popped: false,
    }
    const clear = balloons.every(
      (other) => Math.hypot(other.x - balloon.x, other.y - balloon.y) >= minGap,
    )
    if (clear) balloons.push(balloon)
  }
  return balloons
}

export function createGame({ track, balloons, speed, popRadius }) {
  let distance = 0
  let elapsed = 0

  const game = {
    balloons,
    get elapsed() {
      return elapsed
    },
    get vehicle() {
      return track.pointAt(distance)
    },
    get over() {
      return balloons.every((balloon) => balloon.popped)
    },
    advance(dt) {
      if (game.over) return
      distance += speed * dt
      elapsed += dt
    },
    press() {
      if (game.over) return []
      const { x, y } = track.pointAt(distance)
      const popped = balloons.filter(
        (balloon) => !balloon.popped && Math.hypot(balloon.x - x, balloon.y - y) <= popRadius,
      )
      for (const balloon of popped) balloon.popped = true
      return popped
    },
  }
  return game
}
