// Rendering and input for Jump Run. All game rules live in domain.js.

import {
  PAIRS,
  WORLD,
  speedAt,
  jumpWindow,
  createGame,
  press,
  step,
  score,
} from './domain.js'

const WIDTH = WORLD.width
const HEIGHT = WORLD.height
// The domain's fairness tests step the world at 60 ticks a second. The loop
// holds the live game to the same beat whatever the display refresh does.
const TICK = 1 / 60
const PAIR_STORAGE_KEY = 'jump-run:pair'
const PAIR_LABELS = { dino: '🦖 Dino', penguin: '🐧 Penguin', robot: '🤖 Robot' }

const canvas = document.querySelector('#game')
const ctx = canvas.getContext('2d')
const stage = document.querySelector('#stage')
const overlay = document.querySelector('#overlay')
const scoreEl = document.querySelector('#score')
const introOverlayHTML = overlay.innerHTML

const dpr = Math.min(window.devicePixelRatio || 1, 2)
canvas.width = WIDTH * dpr
canvas.height = HEIGHT * dpr
ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

// The chosen pair is remembered between visits. An unknown stored value
// falls back to the first pair.
function storedPair() {
  try {
    return localStorage.getItem(PAIR_STORAGE_KEY)
  } catch {
    return null
  }
}

function rememberPair(id) {
  try {
    localStorage.setItem(PAIR_STORAGE_KEY, id)
  } catch {
    // Storage can be blocked; the choice still applies to this visit.
  }
}

// The pair toggle reuses the site's pill buttons. Picking a pair starts a
// fresh game with that pair's character and obstacles.
const pairButtons = new Map()
const pairToggle = document.createElement('div')
pairToggle.className = 'toggle'
pairToggle.setAttribute('role', 'group')
pairToggle.setAttribute('aria-label', 'Character and obstacles')

for (const pair of PAIRS) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'toggle-option'
  button.dataset.pair = pair.id
  button.textContent = PAIR_LABELS[pair.id] ?? pair.name
  button.addEventListener('click', () => {
    if (pair.id !== game.pair.id) switchPair(pair.id)
    // Drop focus so the next space press plays the game instead of
    // activating the button again.
    button.blur()
  })
  pairButtons.set(pair.id, button)
  pairToggle.appendChild(button)
}
scoreEl.before(pairToggle)

function markPair(id) {
  for (const [pairId, button] of pairButtons) {
    button.classList.toggle('selected', pairId === id)
    button.setAttribute('aria-pressed', String(pairId === id))
  }
}

let game = createGame(initialPairId())
markPair(game.pair.id)

let phase = 0 // seconds; drives the leg cycle
let effects = [] // dust puffs from takeoff and landing
let passedObstacles = new Set() // obstacles cleared this game, for the checks
let crashedAt = 0
let frameCarry = 0 // leftover real time, spent one tick at a time
let lastFrame = null

function initialPairId() {
  const stored = storedPair()
  return PAIRS.some((pair) => pair.id === stored) ? stored : PAIRS[0].id
}

function switchPair(id) {
  game = createGame(id)
  rememberPair(id)
  markPair(id)
  effects = []
  passedObstacles = new Set()
  showIntro()
}

function showIntro() {
  overlay.innerHTML = introOverlayHTML
  overlay.hidden = false
}

function showCrash() {
  overlay.innerHTML = `
    <h2>Crashed! 💥</h2>
    <p class="big">${score(game)} m</p>
    <p>Click or press space to play again</p>
  `
  overlay.hidden = false
}

function pressButton() {
  // Let the crash screen sit for a beat before a stray press clears it.
  if (game.state === 'over' && performance.now() - crashedAt < 600) return
  const crashed = game.state === 'over'
  press(game)
  if (crashed) passedObstacles = new Set()
  overlay.hidden = true
}

stage.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  pressButton()
})
window.addEventListener('keydown', (event) => {
  if (event.code !== 'Space' || event.repeat) return
  if (event.target instanceof Element && event.target.closest('.toggle')) return
  event.preventDefault()
  pressButton()
})

// Dust kicked up by the runner's feet.
function puff(x, y) {
  effects.push({ x, y, age: 0 })
}

function frame(now) {
  const dt = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.25)
  lastFrame = now
  frameCarry += dt

  const wasRunning = game.state === 'running'
  const wasAirborne = game.runner.airborne

  // Fixed ticks: the world always advances in 1/60s steps. A stalled tab
  // drops its backlog instead of teleporting the world forward.
  let ticks = 0
  while (frameCarry >= TICK && ticks < 20) {
    step(game, TICK)
    if (game.state === 'running') phase += TICK
    frameCarry -= TICK
    ticks++
  }
  if (ticks === 20) frameCarry = 0

  if (wasRunning && game.state === 'over') {
    crashedAt = now
    showCrash()
    puff(WORLD.runnerX + game.pair.runner.width / 2, WORLD.groundY - game.runner.height)
    puff(WORLD.runnerX + game.pair.runner.width, WORLD.groundY)
  } else if (wasRunning) {
    if (!wasAirborne && game.runner.airborne) {
      puff(WORLD.runnerX + 6, WORLD.groundY)
    }
    if (wasAirborne && !game.runner.airborne) {
      puff(WORLD.runnerX + 8, WORLD.groundY)
    }
  }

  for (const effect of effects) effect.age += dt
  effects = effects.filter((effect) => effect.age < 0.35)

  draw(now / 1000)
  scoreEl.textContent = `${score(game)} m`
  requestAnimationFrame(frame)
}

// A small handle for the end-to-end checks: they drive this page with real
// key presses and read the live game to decide when to press.

// Obstacles the current game has fully cleared, counted as they pass so the
// total survives the world's cleanup of old obstacles.
function countPassed() {
  for (const obstacle of game.obstacles) {
    if (obstacle.x + obstacle.width < WORLD.runnerX) passedObstacles.add(obstacle)
  }
  return passedObstacles.size
}

window.jumprun = {
  game: () => game,
  speed: () => (game.state === 'running' ? speedAt(game.distance) : 0),
  world: WORLD,
  // The next obstacle with its safe jump window, in distances ahead of the
  // runner's front edge, so checks can time a real press.
  nextJump: () => {
    if (game.state !== 'running') return null
    const obstacle = game.obstacles.find((o) => o.x + o.width > WORLD.runnerX)
    if (!obstacle) return null
    const speed = speedAt(game.distance)
    const window = jumpWindow(speed, obstacle, game.pair.runner.width)
    return {
      airborne: game.runner.airborne,
      distance: obstacle.x - (WORLD.runnerX + game.pair.runner.width),
      earliest: window.earliest,
      latest: window.latest,
    }
  },
  passed: countPassed,
}

// One drawing routine per pair. Each draws its character at the runner's
// spot and its obstacles as they scroll past.
const PAIR_ART = {
  dino: { drawRunner: drawDino, drawObstacle: drawCactus },
  penguin: { drawRunner: drawPenguin, drawObstacle: drawIceSpike },
  robot: { drawRunner: drawRobot, drawObstacle: drawCrate },
}

function draw(time) {
  // Sky
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT)
  sky.addColorStop(0, '#aee3f7')
  sky.addColorStop(1, '#e9f8ff')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  drawSun(700, 46)
  drawCloud(180 + Math.sin(time * 0.3) * 10, 50, 1)
  drawCloud(520 + Math.sin(time * 0.2 + 2) * 12, 40, 0.8)

  // Ground: a firm line with pebbles that scroll at the world's speed.
  const groundY = WORLD.groundY
  ctx.fillStyle = '#efe0c0'
  ctx.fillRect(0, groundY, WIDTH, HEIGHT - groundY)
  ctx.strokeStyle = '#2b2b33'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(0, groundY + 1.5)
  ctx.lineTo(WIDTH, groundY + 1.5)
  ctx.stroke()
  ctx.fillStyle = '#cbb27f'
  for (let x = -(game.distance % 90); x < WIDTH; x += 90) {
    ctx.beginPath()
    ctx.roundRect(x + 12, groundY + 16, 14, 4, 2)
    ctx.roundRect(x + 46, groundY + 30, 10, 4, 2)
    ctx.fill()
  }

  const art = PAIR_ART[game.pair.id] ?? PAIR_ART.dino
  const feetY = groundY - game.runner.height
  for (const obstacle of game.obstacles) {
    art.drawObstacle(obstacle.x, obstacle.width, obstacle.height)
  }
  art.drawRunner(WORLD.runnerX, feetY, game.pair.runner, phase, game.runner.airborne, time)

  for (const effect of effects) drawPuff(effect)
}

function drawSun(x, y) {
  ctx.fillStyle = '#ffe08a'
  ctx.beginPath()
  ctx.arc(x, y, 22, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 224, 138, 0.6)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(x, y, 30, 0, Math.PI * 2)
  ctx.stroke()
}

function drawCloud(x, y, scale) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.beginPath()
  ctx.ellipse(0, 0, 34, 16, 0, 0, Math.PI * 2)
  ctx.ellipse(-24, 6, 22, 12, 0, 0, Math.PI * 2)
  ctx.ellipse(24, 6, 22, 12, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawPuff(effect) {
  const t = effect.age / 0.35
  ctx.fillStyle = `rgba(255, 255, 255, ${0.75 * (1 - t)})`
  for (const [dx, dy] of [
    [-5, 0],
    [4, -3],
    [0, 2],
  ]) {
    ctx.beginPath()
    ctx.arc(effect.x + dx * (1 + t), effect.y + dy - t * 8, 5 * (1 - t * 0.4), 0, Math.PI * 2)
    ctx.fill()
  }
}

// Characters. Each takes the runner's front corner (x, feetY) and draws
// itself above it: a body, a face, and legs that cycle while the game is
// live and tuck while airborne.

function drawDino(x, feetY, _size, phase, airborne, _time) {
  const green = '#3ec97e'
  const dark = '#2ea865'
  const swing = airborne ? 2 : Math.sin(phase * 13) * 3

  ctx.fillStyle = green
  ctx.beginPath()
  ctx.moveTo(x + 4, feetY - 24)
  ctx.lineTo(x - 8, feetY - 32)
  ctx.lineTo(x + 5, feetY - 15)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = dark
  ctx.beginPath()
  ctx.roundRect(x + 6, feetY - 9 + swing * 0.5, 7, 9 - swing * 0.5, 3)
  ctx.roundRect(x + 17, feetY - 9 - swing * 0.5, 7, 9 + swing * 0.5, 3)
  ctx.fill()

  ctx.fillStyle = green
  ctx.beginPath()
  ctx.roundRect(x + 3, feetY - 27, 23, 17, 7)
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(x + 13, feetY - 38, 19, 15, 5)
  ctx.fill()

  ctx.fillStyle = dark
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.moveTo(x + 8 + i * 6, feetY - 27)
    ctx.lineTo(x + 11 + i * 6, feetY - 31)
    ctx.lineTo(x + 14 + i * 6, feetY - 27)
    ctx.closePath()
    ctx.fill()
  }

  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(x + 27, feetY - 33, 3.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.arc(x + 28, feetY - 33, 1.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#2b2b33'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(x + 24, feetY - 26.5)
  ctx.lineTo(x + 29, feetY - 26.5)
  ctx.stroke()
}

function drawPenguin(x, feetY, _size, phase, airborne, time) {
  const bob = airborne ? -2 : Math.sin(time * 6) * 1.2
  const swing = airborne ? 2 : Math.sin(phase * 13) * 2.5

  ctx.fillStyle = '#ffb020'
  ctx.beginPath()
  ctx.roundRect(x + 8, feetY - 4 + swing * 0.4, 8, 4, 2)
  ctx.roundRect(x + 18, feetY - 4 - swing * 0.4, 8, 4, 2)
  ctx.fill()

  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.ellipse(x + 16, feetY - 22 + bob, 14, 19, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.ellipse(x + 18, feetY - 19 + bob, 9, 13, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#2b2b33'
  ctx.save()
  ctx.translate(x + 6, feetY - 26 + bob)
  ctx.rotate(airborne ? -0.8 : Math.sin(phase * 13) * 0.25)
  ctx.beginPath()
  ctx.ellipse(0, 5, 4, 9, 0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = '#ffb020'
  ctx.beginPath()
  ctx.moveTo(x + 26, feetY - 30 + bob)
  ctx.lineTo(x + 33, feetY - 27 + bob)
  ctx.lineTo(x + 26, feetY - 24 + bob)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(x + 24, feetY - 33 + bob, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.arc(x + 25, feetY - 33 + bob, 1.4, 0, Math.PI * 2)
  ctx.fill()
}

function drawRobot(x, feetY, _size, phase, airborne, time) {
  const metal = '#4aa8ff'
  const dark = '#2b2b33'
  const swing = airborne ? 0 : Math.sin(phase * 13) * 2.5

  ctx.fillStyle = dark
  ctx.beginPath()
  ctx.roundRect(x + 7, feetY - 8 + swing * 0.5, 8, 8, 2)
  ctx.roundRect(x + 18, feetY - 8 - swing * 0.5, 8, 8, 2)
  ctx.fill()

  ctx.fillStyle = metal
  ctx.beginPath()
  ctx.roundRect(x + 4, feetY - 28, 24, 20, 5)
  ctx.fill()
  ctx.fillStyle = '#ff5d5d'
  ctx.beginPath()
  ctx.arc(x + 16, feetY - 22, 3 + Math.sin(time * 8) * 0.8, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = metal
  ctx.beginPath()
  ctx.roundRect(x + 8, feetY - 38, 18, 12, 4)
  ctx.fill()
  ctx.strokeStyle = dark
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(x + 17, feetY - 38)
  ctx.lineTo(x + 17, feetY - 44)
  ctx.stroke()
  ctx.fillStyle = '#ff5d5d'
  ctx.beginPath()
  ctx.arc(x + 17, feetY - 45, 2.5, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#cdeffd'
  ctx.beginPath()
  ctx.roundRect(x + 12, feetY - 35, 12, 6, 3)
  ctx.fill()
  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.arc(x + (airborne ? 20 : 17), feetY - 32, 1.8, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = dark
  ctx.save()
  ctx.translate(x + 28, feetY - 26)
  ctx.rotate(airborne ? -0.7 : Math.sin(phase * 13) * 0.3)
  ctx.beginPath()
  ctx.roundRect(0, 0, 5, 10, 2)
  ctx.fill()
  ctx.restore()
}

// Obstacles. Each takes its leading edge (ox), its shape (w, h), and draws
// itself sitting on the ground line.

function drawCactus(ox, w, h) {
  if (w > 30) {
    // A cluster: three small cacti side by side.
    drawCactus(ox, 10, h * 0.75)
    drawCactus(ox + w / 2 - 5, 10, h)
    drawCactus(ox + w - 10, 10, h * 0.85)
    return
  }
  const groundY = WORLD.groundY
  ctx.fillStyle = '#2ea865'
  ctx.beginPath()
  ctx.roundRect(ox + w / 2 - 5, groundY - h, 10, h, 5)
  ctx.fill()
  if (h > 28) {
    ctx.beginPath()
    ctx.roundRect(ox - 4, groundY - h * 0.66, 9, h * 0.34, 4)
    ctx.roundRect(ox + w - 5, groundY - h * 0.55, 9, h * 0.3, 4)
    ctx.fill()
  }
}

function drawIceSpike(ox, w, h) {
  const groundY = WORLD.groundY
  const peak = ox + w / 2
  ctx.fillStyle = '#4aa8ff'
  ctx.beginPath()
  ctx.moveTo(ox, groundY)
  ctx.lineTo(peak, groundY - h)
  ctx.lineTo(ox + w, groundY)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.beginPath()
  ctx.moveTo(ox, groundY)
  ctx.lineTo(peak, groundY - h)
  ctx.lineTo(peak, groundY)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.ellipse(peak, groundY, w * 0.75, 5, 0, 0, Math.PI * 2)
  ctx.fill()
}

function drawCrate(ox, w, h) {
  const groundY = WORLD.groundY
  ctx.fillStyle = '#ffb020'
  ctx.beginPath()
  ctx.roundRect(ox, groundY - h, w, h, 3)
  ctx.fill()
  ctx.strokeStyle = '#c7851f'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(ox + 2, groundY - h + 2)
  ctx.lineTo(ox + w - 2, groundY - 2)
  ctx.moveTo(ox + w - 2, groundY - h + 2)
  ctx.lineTo(ox + 2, groundY - 2)
  ctx.stroke()
  ctx.strokeStyle = '#2b2b33'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(ox + 1, groundY - h + 1, w - 2, h - 2, 3)
  ctx.stroke()
}

requestAnimationFrame(frame)


