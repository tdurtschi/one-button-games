// Rendering and input for Knife Hit. All game rules live in domain.js.

import {
  THEMES,
  WORLD,
  TUNING,
  angularDistance,
  stickAngle,
  flightTime,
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
const THEME_STORAGE_KEY = 'knife-hit:theme'
const THEME_LABELS = { log: '🪵 Log', apple: '🍎 Apple', stone: '🪨 Stone' }

const canvas = document.querySelector('#game')
const ctx = canvas.getContext('2d')
const stage = document.querySelector('#stage')
const overlay = document.querySelector('#overlay')
const stageLevelEl = document.querySelector('#stage-level')
const introOverlayHTML = overlay.innerHTML

const dpr = Math.min(window.devicePixelRatio || 1, 2)
canvas.width = WIDTH * dpr
canvas.height = HEIGHT * dpr
ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

// The chosen theme is remembered between visits. An unknown stored value
// falls back to the first theme.
function storedTheme() {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY)
  } catch {
    return null
  }
}

function rememberTheme(id) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, id)
  } catch {
    // Storage can be blocked; the choice still applies to this visit.
  }
}

// The theme toggle reuses the site's pill buttons. Picking a theme starts
// a fresh game with that target.
const themeButtons = new Map()
const themeToggle = document.createElement('div')
themeToggle.className = 'toggle'
themeToggle.setAttribute('role', 'group')
themeToggle.setAttribute('aria-label', 'Target theme')

for (const theme of THEMES) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'toggle-option'
  button.dataset.theme = theme.id
  button.textContent = THEME_LABELS[theme.id] ?? theme.name
  button.addEventListener('click', () => {
    if (theme.id !== game.theme.id) switchTheme(theme.id)
    // Drop focus so the next space press plays the game instead of
    // activating the button again.
    button.blur()
  })
  themeButtons.set(theme.id, button)
  themeToggle.appendChild(button)
}
stageLevelEl.before(themeToggle)

function markTheme(id) {
  for (const [themeId, button] of themeButtons) {
    button.classList.toggle('selected', themeId === id)
    button.setAttribute('aria-pressed', String(themeId === id))
  }
}

function initialThemeId() {
  const stored = storedTheme()
  return THEMES.some((theme) => theme.id === stored) ? stored : THEMES[0].id
}

let game = createGame(initialThemeId())
markTheme(game.theme.id)

let effects = [] // sparks where a knife bites into the target
let crashedAt = 0
let frameCarry = 0 // leftover real time, spent one tick at a time
let lastFrame = null

function switchTheme(id) {
  game = createGame(id)
  rememberTheme(id)
  markTheme(id)
  effects = []
  showIntro()
}

function showIntro() {
  overlay.innerHTML = introOverlayHTML
  overlay.hidden = false
}

function showCrash() {
  overlay.innerHTML = `
    <h2>Knife hit knife! 💥</h2>
    <p class="big">${score(game)} ${score(game) === 1 ? 'stage' : 'stages'} cleared</p>
    <p>Click or press space to play again</p>
  `
  overlay.hidden = false
}

function pressButton() {
  // Let the crash screen sit for a beat before a stray press clears it.
  if (game.state === 'over' && performance.now() - crashedAt < 600) return
  press(game)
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

// Sparks where a knife bites the rim.
function spark(angle) {
  const rad = ((angle + game.rotation) * Math.PI) / 180
  const x = WORLD.targetX + Math.cos(rad) * WORLD.targetRadius
  const y = WORLD.targetY + Math.sin(rad) * WORLD.targetRadius
  for (let i = 0; i < 6; i++) {
    const dir = rad + (Math.random() - 0.5) * 1.6
    effects.push({ x, y, vx: Math.cos(dir) * 90, vy: Math.sin(dir) * 90, age: 0 })
  }
}

function frame(now) {
  const dt = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.25)
  lastFrame = now
  frameCarry += dt

  const wasRunning = game.state === 'running'
  const stuckBefore = game.stuck.length
  const clearedBefore = game.cleared

  // Fixed ticks: the world always advances in 1/60s steps. A stalled tab
  // drops its backlog instead of teleporting the world forward.
  let ticks = 0
  while (frameCarry >= TICK && ticks < 20) {
    step(game, TICK)
    frameCarry -= TICK
    ticks++
  }
  if (ticks === 20) frameCarry = 0

  if (wasRunning && game.state === 'over') {
    crashedAt = now
    showCrash()
  } else if (game.stuck.length > stuckBefore) {
    spark(game.stuck[game.stuck.length - 1].angle)
  } else if (game.cleared > clearedBefore) {
    // A stage clear swaps in fresh pre-stuck knives; mark the new target.
    for (const knife of game.stuck) spark(knife.angle)
  }

  for (const effect of effects) effect.age += dt
  effects = effects.filter((effect) => effect.age < 0.3)

  draw()
  stageLevelEl.textContent = `Stage ${game.stage}`
  requestAnimationFrame(frame)
}

// A small handle for the end-to-end checks: they drive this page with real
// key presses and read the live game to decide when to press.
window.knifehit = {
  game: () => game,
  world: WORLD,
  flightTime: flightTime(),
  // Where the next knife would stick if thrown right now.
  predictedImpact: () => stickAngle(game.rotation + game.speed * game.direction * flightTime()),
  // The middle of the widest empty arc between stuck knives.
  widestGapAngle: () => {
    const angles = game.stuck.map((knife) => knife.angle).sort((a, b) => a - b)
    if (angles.length === 0) return 0
    let best = { start: angles[angles.length - 1] - 360, width: 0 }
    for (let i = 0; i < angles.length; i++) {
      const end = i + 1 < angles.length ? angles[i + 1] : angles[0] + 360
      if (end - angles[i] > best.width) best = { start: angles[i], width: end - angles[i] }
    }
    return best.start + best.width / 2
  },
  distance: angularDistance,
}

function draw() {
  // Warm backdrop in the site's palette.
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT)
  sky.addColorStop(0, '#fff3e0')
  sky.addColorStop(1, '#ffdfb8')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  // A soft shadow under the floating target.
  ctx.fillStyle = 'rgba(43, 43, 51, 0.08)'
  ctx.beginPath()
  ctx.ellipse(WORLD.targetX, WORLD.targetY + WORLD.targetRadius + 46, 96, 14, 0, 0, Math.PI * 2)
  ctx.fill()

  drawTarget()

  for (const knife of game.stuck) drawStuckKnife(knife.angle + game.rotation)

  if (game.flight) {
    ctx.save()
    ctx.translate(WORLD.targetX, game.flight.y)
    drawKnife()
    ctx.restore()
  } else if (game.state !== 'over' && game.knivesLeft > 0) {
    ctx.save()
    ctx.translate(WORLD.targetX, WORLD.knifeY)
    drawKnife()
    ctx.restore()
  }

  // The knives still in hand, queued at the bottom left.
  for (let i = 0; i < game.knivesLeft; i++) {
    ctx.save()
    ctx.translate(26 + i * 17, 598)
    ctx.scale(0.36, 0.36)
    drawKnife()
    ctx.restore()
  }

  for (const effect of effects) drawSpark(effect)
}

// One knife, tip at the origin, handle reaching down (+y). Stuck knives
// rotate this shape so the handle points away from the target's centre.
function drawKnife() {
  ctx.fillStyle = '#d9dee7'
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(4.5, 12)
  ctx.lineTo(4.5, 30)
  ctx.lineTo(-4.5, 30)
  ctx.lineTo(-4.5, 12)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = '#9aa2b1'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(0, 4)
  ctx.lineTo(0, 28)
  ctx.stroke()

  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.roundRect(-7, 30, 14, 5, 2)
  ctx.fill()
  ctx.fillStyle = '#5a4130'
  ctx.beginPath()
  ctx.roundRect(-4, 35, 8, 31, 3)
  ctx.fill()
  ctx.fillStyle = '#2b2b33'
  ctx.fillRect(-4, 42, 8, 3)
  ctx.fillRect(-4, 54, 8, 3)
}

function drawStuckKnife(worldAngle) {
  const rad = (worldAngle * Math.PI) / 180
  ctx.save()
  ctx.translate(WORLD.targetX, WORLD.targetY)
  ctx.rotate(rad)
  ctx.translate(WORLD.targetRadius - 26, 0)
  ctx.rotate(-Math.PI / 2)
  drawKnife()
  ctx.restore()
}

function drawSpark(effect) {
  const t = effect.age / 0.3
  ctx.fillStyle = `rgba(255, 176, 32, ${0.9 * (1 - t)})`
  ctx.beginPath()
  ctx.arc(effect.x + effect.vx * effect.age, effect.y + effect.vy * effect.age, 3 * (1 - t * 0.5), 0, Math.PI * 2)
  ctx.fill()
}

// The target, drawn in its own rotating frame so the spin is visible.
function drawTarget() {
  ctx.save()
  ctx.translate(WORLD.targetX, WORLD.targetY)
  ctx.rotate((game.rotation * Math.PI) / 180)
  const art = THEME_ART[game.theme.id] ?? THEME_ART.log
  art()
  ctx.strokeStyle = '#2b2b33'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(0, 0, WORLD.targetRadius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

const THEME_ART = { log: drawLog, apple: drawApple, stone: drawStone }

function drawLog() {
  const r = WORLD.targetRadius
  ctx.fillStyle = '#b07a45'
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()

  // Bark ring, growth rings, a knot, and a crack: the spin shows on these.
  ctx.strokeStyle = '#7c5228'
  ctx.lineWidth = 9
  ctx.beginPath()
  ctx.arc(0, 0, r - 5, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(124, 82, 40, 0.55)'
  ctx.lineWidth = 3
  for (const ring of [62, 42, 22]) {
    ctx.beginPath()
    ctx.arc(0, 0, ring, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.fillStyle = '#7c5228'
  ctx.beginPath()
  ctx.ellipse(34, -22, 8, 5, 0.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#7c5228'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(-10, 8)
  ctx.lineTo(-32, 26)
  ctx.lineTo(-52, 30)
  ctx.stroke()
}

function drawApple() {
  const r = WORLD.targetRadius
  ctx.fillStyle = '#e8483f'
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'
  ctx.beginPath()
  ctx.ellipse(-32, -36, 22, 13, -0.7, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(43, 43, 51, 0.12)'
  ctx.beginPath()
  ctx.ellipse(26, 40, 30, 16, 0.5, 0, Math.PI * 2)
  ctx.fill()

  // Stem and leaf ride the spin so the rotation reads clearly.
  ctx.fillStyle = '#6b4a2f'
  ctx.beginPath()
  ctx.roundRect(-3, -r - 16, 6, 24, 3)
  ctx.fill()
  ctx.fillStyle = '#3ec97e'
  ctx.save()
  ctx.translate(16, -r - 6)
  ctx.rotate(0.5)
  ctx.beginPath()
  ctx.ellipse(0, 0, 15, 7, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawStone() {
  const r = WORLD.targetRadius
  ctx.fillStyle = '#a3a3ab'
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(43, 43, 51, 0.14)'
  for (const [x, y, s] of [
    [-38, -20, 7],
    [22, -44, 5],
    [44, 18, 8],
    [-16, 44, 6],
    [-52, 26, 4],
    [8, 6, 5],
  ]) {
    ctx.beginPath()
    ctx.arc(x, y, s, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.strokeStyle = '#6f6f78'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(-6, -70)
  ctx.lineTo(6, -40)
  ctx.lineTo(-4, -14)
  ctx.moveTo(30, 30)
  ctx.lineTo(52, 48)
  ctx.stroke()
  ctx.fillStyle = '#7fae6a'
  ctx.beginPath()
  ctx.ellipse(-30, 52, 20, 9, 0.6, 0, Math.PI * 2)
  ctx.fill()
}

requestAnimationFrame(frame)