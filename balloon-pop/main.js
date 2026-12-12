// Rendering and input for Balloon Pop. All game rules live in game.js.

import {
  createTrack,
  createGame,
  placeBalloons,
  BALLOON_RADIUS,
  DIFFICULTIES,
  tuningFor,
} from './game.js'

const WIDTH = 900
const HEIGHT = 600
const TRACK_RECT = { x: 110, y: 100, width: 680, height: 400, radius: 90 }
const BALLOON_COLORS = ['#ff5d5d', '#ffb020', '#3ec97e', '#4aa8ff', '#b06ef0', '#ff7ab8']
const DIFFICULTY_LABELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' }
const DIFFICULTY_STORAGE_KEY = 'balloon-pop:difficulty'

const canvas = document.querySelector('#game')
const ctx = canvas.getContext('2d')
const stage = document.querySelector('#stage')
const overlay = document.querySelector('#overlay')
const remainingEl = document.querySelector('#remaining')
const timerEl = document.querySelector('#timer')
const introOverlayHTML = overlay.innerHTML

const dpr = Math.min(window.devicePixelRatio || 1, 2)
canvas.width = WIDTH * dpr
canvas.height = HEIGHT * dpr
ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

const track = createTrack(TRACK_RECT)

// The chosen difficulty names the tuning for the round, and the page remembers
// the choice between visits. An unknown stored value falls back to medium.
function storedDifficulty() {
  try {
    return localStorage.getItem(DIFFICULTY_STORAGE_KEY)
  } catch {
    return null
  }
}

function rememberDifficulty(name) {
  try {
    localStorage.setItem(DIFFICULTY_STORAGE_KEY, name)
  } catch {
    // Storage can be blocked; the choice still applies to this visit.
  }
}

const stored = storedDifficulty()
let difficulty = DIFFICULTIES.includes(stored) ? stored : 'medium'
let tuning = tuningFor(difficulty)

const difficultyButtons = new Map()
const difficultyToggle = document.createElement('div')
difficultyToggle.className = 'difficulty'
difficultyToggle.setAttribute('role', 'group')
difficultyToggle.setAttribute('aria-label', 'Difficulty')

for (const name of DIFFICULTIES) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'difficulty-option'
  button.dataset.difficulty = name
  button.textContent = DIFFICULTY_LABELS[name]
  button.addEventListener('click', () => {
    if (name !== difficulty) setDifficulty(name)
    // Drop focus so the next space press plays the round instead of
    // activating the button again.
    button.blur()
  })
  difficultyButtons.set(name, button)
  difficultyToggle.appendChild(button)
}
timerEl.before(difficultyToggle)

function markDifficulty(name) {
  for (const [buttonName, button] of difficultyButtons) {
    button.classList.toggle('selected', buttonName === name)
    button.setAttribute('aria-pressed', String(buttonName === name))
  }
}
markDifficulty(difficulty)

let state = 'ready' // ready | playing | won
let game = newGame()
let effects = []
let wonAt = 0
let lastFrame = null

function newGame() {
  return createGame({
    track,
    balloons: placeBalloons(track, { count: tuning.balloonCount, popRadius: tuning.popRadius }),
    speed: tuning.speed,
    popRadius: tuning.popRadius,
  })
}

function setDifficulty(name) {
  difficulty = name
  tuning = tuningFor(name)
  rememberDifficulty(name)
  markDifficulty(name)
  startRound()
}

function startRound() {
  game = newGame()
  effects = []
  state = 'ready'
  overlay.innerHTML = introOverlayHTML
  overlay.hidden = false
}

function press() {
  if (state === 'ready') {
    state = 'playing'
    overlay.hidden = true
    return
  }
  if (state === 'won') {
    if (performance.now() - wonAt < 600) return
    game = newGame()
    effects = []
    state = 'playing'
    overlay.hidden = true
    return
  }
  const popped = game.press()
  if (popped.length === 0) {
    const { x, y } = game.vehicle
    effects.push({ kind: 'miss', x, y, age: 0 })
  }
  for (const balloon of popped) {
    effects.push({
      kind: 'pop',
      x: balloon.x,
      y: balloon.y,
      color: balloonColor(game.balloons.indexOf(balloon)),
      age: 0,
      shards: Array.from({ length: 10 }, (_, i) => ({
        angle: (i / 10) * Math.PI * 2 + Math.random() * 0.5,
        speed: 90 + Math.random() * 80,
        size: 3 + Math.random() * 3,
      })),
    })
  }
}

stage.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  press()
})
window.addEventListener('keydown', (event) => {
  if (event.code !== 'Space' || event.repeat) return
  if (event.target instanceof Element && event.target.closest('.difficulty')) return
  event.preventDefault()
  press()
})

function balloonColor(index) {
  return BALLOON_COLORS[index % BALLOON_COLORS.length]
}

function showWin() {
  state = 'won'
  wonAt = performance.now()
  overlay.innerHTML = `
    <h2>All popped! 🎉</h2>
    <p class="big">${game.elapsed.toFixed(1)}s</p>
    <p>Click or press space to play again</p>
  `
  overlay.hidden = false
}

function frame(now) {
  const dt = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.05)
  lastFrame = now

  if (state === 'playing') {
    game.advance(dt)
    if (game.over) showWin()
  }
  for (const effect of effects) effect.age += dt
  effects = effects.filter((effect) => effect.age < (effect.kind === 'pop' ? 0.45 : 0.3))

  draw(now / 1000)
  remainingEl.textContent = `🎈 ${game.balloons.filter((b) => !b.popped).length} left`
  timerEl.textContent = `${game.elapsed.toFixed(1)}s`
  requestAnimationFrame(frame)
}

function draw(time) {
  // Sky
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT)
  sky.addColorStop(0, '#aee3f7')
  sky.addColorStop(1, '#e9f8ff')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  drawCloud(150, 55, 1)
  drawCloud(700, 45, 0.8)
  drawCloud(460, 555, 0.9)

  // Track: road with a dashed center line
  ctx.beginPath()
  ctx.roundRect(TRACK_RECT.x, TRACK_RECT.y, TRACK_RECT.width, TRACK_RECT.height, TRACK_RECT.radius)
  ctx.lineWidth = 36
  ctx.strokeStyle = '#5b5b66'
  ctx.stroke()
  ctx.lineWidth = 3
  ctx.strokeStyle = '#fff8ef'
  ctx.setLineDash([14, 18])
  ctx.stroke()
  ctx.setLineDash([])

  for (let i = 0; i < game.balloons.length; i++) {
    const balloon = game.balloons[i]
    if (!balloon.popped) drawBalloon(balloon, balloonColor(i), time + i * 1.7)
  }

  const vehicle = game.vehicle
  // Pop reach
  ctx.beginPath()
  ctx.arc(vehicle.x, vehicle.y, tuning.popRadius, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = 'rgba(43, 43, 51, 0.25)'
  ctx.stroke()

  drawVehicle(vehicle)
  for (const effect of effects) drawEffect(effect)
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

function drawBalloon(balloon, color, phase) {
  const bob = Math.sin(phase * 1.5) * 2
  const x = balloon.x
  const y = balloon.y + bob

  ctx.strokeStyle = 'rgba(43, 43, 51, 0.35)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(x, y + BALLOON_RADIUS)
  ctx.quadraticCurveTo(x - bob * 2, y + BALLOON_RADIUS + 12, x + bob, y + BALLOON_RADIUS + 24)
  ctx.stroke()

  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(x, y, BALLOON_RADIUS - 2, BALLOON_RADIUS, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(x - 4, y + BALLOON_RADIUS + 3)
  ctx.lineTo(x + 4, y + BALLOON_RADIUS + 3)
  ctx.lineTo(x, y + BALLOON_RADIUS - 2)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.beginPath()
  ctx.ellipse(x - 4, y - 5, 3, 5, -0.4, 0, Math.PI * 2)
  ctx.fill()
}

function drawVehicle(vehicle) {
  ctx.save()
  ctx.translate(vehicle.x, vehicle.y)
  ctx.rotate(vehicle.angle)

  ctx.fillStyle = '#2b2b33'
  for (const [wx, wy] of [[-14, -14], [6, -14], [-14, 9], [6, 9]]) {
    ctx.beginPath()
    ctx.roundRect(wx, wy, 10, 5, 2)
    ctx.fill()
  }
  ctx.fillStyle = '#ff5d5d'
  ctx.beginPath()
  ctx.roundRect(-20, -11, 40, 22, 7)
  ctx.fill()
  ctx.fillStyle = '#cdeffd'
  ctx.beginPath()
  ctx.roundRect(-6, -7, 14, 14, 4)
  ctx.fill()
  ctx.fillStyle = '#ffe08a'
  ctx.beginPath()
  ctx.arc(17, -6, 2.5, 0, Math.PI * 2)
  ctx.arc(17, 6, 2.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawEffect(effect) {
  if (effect.kind === 'miss') {
    const t = effect.age / 0.3
    ctx.beginPath()
    ctx.arc(effect.x, effect.y, 12 + t * 40, 0, Math.PI * 2)
    ctx.lineWidth = 3
    ctx.strokeStyle = `rgba(122, 122, 133, ${0.6 * (1 - t)})`
    ctx.stroke()
    return
  }
  const t = effect.age / 0.45
  ctx.beginPath()
  ctx.arc(effect.x, effect.y, 12 + t * 70, 0, Math.PI * 2)
  ctx.lineWidth = 4 * (1 - t)
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * (1 - t)})`
  ctx.stroke()
  ctx.fillStyle = effect.color
  ctx.globalAlpha = 1 - t
  for (const shard of effect.shards) {
    const d = shard.speed * effect.age
    ctx.beginPath()
    ctx.arc(
      effect.x + Math.cos(shard.angle) * d,
      effect.y + Math.sin(shard.angle) * d,
      shard.size * (1 - t * 0.5),
      0,
      Math.PI * 2,
    )
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

requestAnimationFrame(frame)
