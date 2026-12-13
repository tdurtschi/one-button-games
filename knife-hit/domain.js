// Knife Hit domain logic. No rendering or input here.
//
// A round target spins at the top of the scene. One press throws a knife
// from the bottom; it flies straight up and sticks into the rim at whatever
// angle the target has turned to when it lands. Stuck knives ride the
// target. Land on a stuck knife (within TUNING.tolerance degrees) and the
// run ends; throw every knife of a stage to clear it. Score = stages
// cleared. Later stages spin faster, may reverse, and add pre-stuck knives.
//
// Fairness rule: every stage must be clearable. The plan divides the circle
// into one equal sector per knife (pre-stuck plus the player's). Pre-stuck
// knives sit near the centre of their own sectors, so every empty sector
// stays wider than two collision tolerances and holds a player knife with
// room to spare. The tests check the spacing by construction and play whole
// runs with a bot that aims at the widest empty arc.

// Target themes for the toggle. Art lives in main.js; the domain only
// needs the identity.
export const THEMES = [
  { id: 'log', name: 'Log' },
  { id: 'apple', name: 'Apple' },
  { id: 'stone', name: 'Stone' },
]

// An unknown theme id falls back to the first theme.
export function themeFor(id) {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0]
}

// The scene is portrait: target at the top, knife waiting at the bottom.
export const WORLD = {
  width: 420,
  height: 640,
  targetX: 210,
  targetY: 190,
  targetRadius: 90,
  knifeY: 560,
  knifeLength: 70,
}

// Angles are degrees. `tolerance` is how close two stuck knives may sit
// before they count as a hit; it covers the blade width at the rim with a
// little grace. The flight is fast so the throw feels instant, but the
// target still turns a few degrees while the knife is in the air.
export const TUNING = {
  tolerance: 10,
  flightSpeed: 1680,
  speedStart: 100,
  speedRamp: 14,
  speedMax: 280,
}

export function normalizeAngle(degrees) {
  return ((degrees % 360) + 360) % 360
}

// The short way around the circle: 359° and 1° are 2° apart.
export function angularDistance(a, b) {
  const d = Math.abs(normalizeAngle(a) - normalizeAngle(b))
  return Math.min(d, 360 - d)
}

// A knife from below meets the rim at its bottom point, 90° in canvas
// angles. In the target's own frame that point sits at 90° minus the spin.
export function stickAngle(rotation) {
  return normalizeAngle(90 - rotation)
}

export function flightTime() {
  return (WORLD.knifeY - (WORLD.targetY + WORLD.targetRadius)) / TUNING.flightSpeed
}

export function speedFor(stage) {
  return Math.min(TUNING.speedMax, TUNING.speedStart + TUNING.speedRamp * (stage - 1))
}

export function knivesFor(stage) {
  return 5 + Math.min(3, Math.floor((stage - 1) / 3))
}

export function preCountFor(stage) {
  return Math.min(4, Math.max(0, Math.floor((stage - 1) / 2)))
}

// The plan for one stage. One sector per knife keeps the circle fair: each
// pre-stuck knife stays within `jitter` of its sector centre, so an empty
// sector never shrinks below two tolerances plus grace. At the knife cap
// (8 + 4) the sector is 30° wide and the jitter 3°.
export function stagePlan(stage, { random = Math.random } = {}) {
  const knives = knivesFor(stage)
  const pre = preCountFor(stage)
  const sector = 360 / (knives + pre)
  const jitter = sector / 2 - TUNING.tolerance - 2

  const sectors = Array.from({ length: knives + pre }, (_, i) => i)
  for (let i = sectors.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[sectors[i], sectors[j]] = [sectors[j], sectors[i]]
  }
  const preStuck = sectors
    .slice(0, pre)
    .map((i) => normalizeAngle(i * sector + sector / 2 + (random() * 2 - 1) * jitter))

  const direction = stage >= 4 && random() < 0.4 ? -1 : 1
  return { speed: speedFor(stage), direction, knives, preStuck }
}

function loadStage(run, stage) {
  const plan = stagePlan(stage, { random: run.random })
  run.stage = stage
  run.rotation = 0
  run.speed = plan.speed
  run.direction = plan.direction
  run.knivesLeft = plan.knives
  run.stuck = plan.preStuck.map((angle) => ({ angle, pre: true }))
  run.flight = null
}

export function createRun(themeId, { random = Math.random } = {}) {
  const run = {
    theme: themeFor(themeId),
    state: 'ready', // ready | running | over
    cleared: 0,
    random,
  }
  loadStage(run, 1)
  return run
}

// The one button. It starts a waiting run, throws a knife in a live one,
// and restarts a crashed one. A press while a knife is in the air does
// nothing: one knife at a time.
export function press(run) {
  if (run.state === 'ready') {
    run.state = 'running'
    return
  }
  if (run.state === 'over') {
    const { theme, random } = run
    Object.assign(run, createRun(theme.id, { random }), { state: 'running' })
    return
  }
  if (!run.flight && run.knivesLeft > 0) {
    run.flight = { y: WORLD.knifeY }
    run.knivesLeft--
  }
}

// The knife lands: stick it, or end the run on top of an earlier knife.
function impact(run, rotationAtImpact) {
  const angle = stickAngle(rotationAtImpact)
  run.flight = null
  if (run.stuck.some((knife) => angularDistance(knife.angle, angle) <= TUNING.tolerance)) {
    run.state = 'over'
    return
  }
  run.stuck.push({ angle })
  if (run.knivesLeft === 0) {
    run.cleared++
    loadStage(run, run.stage + 1)
  }
}

// Advance the world by dt seconds. A run only moves while it is live.
export function step(run, dt) {
  if (run.state !== 'running') return

  const omega = run.speed * run.direction
  const rimY = WORLD.targetY + WORLD.targetRadius

  if (run.flight) {
    const travel = TUNING.flightSpeed * dt
    const distance = run.flight.y - rimY
    if (travel >= distance) {
      // The knife lands partway through this tick; the target only turns
      // for that fraction before the stick angle is read.
      const fraction = distance / travel
      const rotationAtImpact = run.rotation + omega * dt * fraction
      run.rotation = normalizeAngle(run.rotation + omega * dt)
      impact(run, rotationAtImpact)
      return
    }
    run.flight.y -= travel
  }

  run.rotation = normalizeAngle(run.rotation + omega * dt)
}

// The score: stages cleared.
export function score(run) {
  return run.cleared
}