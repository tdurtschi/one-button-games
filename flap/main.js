// Rendering and input for Flap. All game rules live in domain.js.

import { PAIRS, WORLD, speedAt, createGame, press, step, score } from './domain.js'

const WIDTH = WORLD.width
const HEIGHT = WORLD.height
// The domain's fairness tests step the world at 60 ticks a second. The loop
// holds the live game to the same beat whatever the display refresh does.
const TICK = 1 / 60
const PAIR_STORAGE_KEY = 'flap:pair'
const PAIR_LABELS = { bird: '🐤 Bird', plane: '✈️ Plane', bee: '🐝 Bee' }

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

let phase = 0 // seconds; drives the wing cycle
let effects = [] // air puffs from each flap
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
  showIntro()
}

function showIntro() {
  overlay.innerHTML = introOverlayHTML
  overlay.hidden = false
}

function showCrash() {
  overlay.innerHTML = `
    <h2>Crashed! 💥</h2>
    <p class="big">${score(game)} ${score(game) === 1 ? 'point' : 'points'}</p>
    <p>Click or press space to play again</p>
  `
  overlay.hidden = false
}

function pressButton() {
  // Let the crash screen sit for a beat before a stray press clears it.
  if (game.state === 'over' && performance.now() - crashedAt < 600) return
  const wasRunning = game.state === 'running'
  press(game)
  if (wasRunning || game.state === 'running') puff()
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

// A little air kicked down by each flap.
function puff() {
  effects.push({ x: WORLD.flyerX + game.pair.flyer.width / 2, y: game.flyer.y + 12, age: 0 })
}

function frame(now) {
  const dt = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.25)
  lastFrame = now
  frameCarry += dt

  const wasRunning = game.state === 'running'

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
  }

  for (const effect of effects) effect.age += dt
  effects = effects.filter((effect) => effect.age < 0.35)

  draw(now / 1000)
  scoreEl.textContent = `${score(game)} point${score(game) === 1 ? '' : 's'}`
  requestAnimationFrame(frame)
}

// A small handle for the end-to-end checks: they drive this page with real
// key presses and read the live game to decide when to press.
window.flap = {
  game: () => game,
  speed: () => (game.state === 'running' ? speedAt(game.distance) : 0),
  world: WORLD,
  // The next gate the flyer has not cleared, with its gap line, so checks
  // can time a real press.
  nextGap: () => {
    if (game.state !== 'running') return null
    const obstacle = game.obstacles.find((o) => o.x + o.width > WORLD.flyerX)
    if (!obstacle) return null
    return { gapY: obstacle.gapY, gapHeight: obstacle.gapHeight, x: obstacle.x }
  },
}

// One drawing routine per pair. Each draws its character at the flyer's
// spot and the gates as they scroll past.
const PAIR_ART = {
  bird: { drawFlyer: drawBird, drawObstacle: drawPipes },
  plane: { drawFlyer: drawPlane, drawObstacle: drawStormClouds },
  bee: { drawFlyer: drawBee, drawObstacle: drawFlowers },
}

function draw(time) {
  // Sky
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT)
  sky.addColorStop(0, '#aee3f7')
  sky.addColorStop(1, '#e9f8ff')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  drawSun(700, 46)
  drawCloud(180 - (game.distance * 0.15) % (WIDTH + 200), 60, 1)
  drawCloud(560 - (game.distance * 0.1) % (WIDTH + 200), 110, 0.8)
  drawCloud(340 + Math.sin(time * 0.2) * 12, 36, 0.6)

  const art = PAIR_ART[game.pair.id] ?? PAIR_ART.bird
  for (const obstacle of game.obstacles) art.drawObstacle(obstacle)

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
    ctx.roundRect(x + 12, groundY + 14, 14, 4, 2)
    ctx.roundRect(x + 46, groundY + 26, 10, 4, 2)
    ctx.fill()
  }

  art.drawFlyer(WORLD.flyerX, game.flyer.y, game.pair.flyer, phase, game.flyer.vy, time)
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
    [-6, 0],
    [5, 2],
    [0, 5],
  ]) {
    ctx.beginPath()
    ctx.arc(effect.x + dx * (1 + t), effect.y + dy + t * 10, 5 * (1 - t * 0.4), 0, Math.PI * 2)
    ctx.fill()
  }
}

// The flyer tilts with its speed: nose up while rising, nose down in a fall.
function tiltFor(vy) {
  return Math.max(-0.35, Math.min(0.55, vy / 900))
}

function drawBird(x, y, size, phase, vy, time) {
  const cx = x + size.width / 2
  const flap = game.state === 'running' ? Math.sin(phase * 22) : Math.sin(time * 5)
  ctx.save()
  ctx.translate(cx, y)
  ctx.rotate(tiltFor(vy))

  // Wing, behind the body.
  ctx.fillStyle = '#ffb020'
  ctx.save()
  ctx.rotate(flap * 0.55)
  ctx.beginPath()
  ctx.ellipse(-4, 2, 11, 6, 0.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Body and belly.
  ctx.fillStyle = '#ffd23e'
  ctx.beginPath()
  ctx.ellipse(0, 0, 16, 12, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffe9a3'
  ctx.beginPath()
  ctx.ellipse(2, 4, 10, 6, 0, 0, Math.PI * 2)
  ctx.fill()

  // Tail, beak, eye.
  ctx.fillStyle = '#ffb020'
  ctx.beginPath()
  ctx.moveTo(-14, -2)
  ctx.lineTo(-22, -7)
  ctx.lineTo(-21, 3)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#ff8c42'
  ctx.beginPath()
  ctx.moveTo(14, -1)
  ctx.lineTo(23, 2)
  ctx.lineTo(14, 5)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(8, -4, 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.arc(9.5, -4, 1.8, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// Pipes: a green column above and below the gap, each with a wider lip at
// the gap edge.
function drawPipes(obstacle) {
  const { x, width: w, gapY, gapHeight } = obstacle
  const gapTop = gapY - gapHeight / 2
  const gapBottom = gapY + gapHeight / 2
  const green = '#3ec97e'
  const dark = '#2ea865'

  for (const [top, bottom, lipY] of [
    [0, gapTop, gapTop - 20],
    [gapBottom, WORLD.groundY, gapBottom],
  ]) {
    ctx.fillStyle = green
    ctx.fillRect(x + 4, top, w - 8, bottom - top)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
    ctx.fillRect(x + 9, top, 7, bottom - top)
    ctx.fillStyle = dark
    ctx.fillRect(x + w - 14, top, 6, bottom - top)
    ctx.fillStyle = green
    ctx.beginPath()
    ctx.roundRect(x, lipY, w, 20, 4)
    ctx.fill()
    ctx.strokeStyle = '#2b2b33'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(x + 1, lipY + 1, w - 2, 18, 4)
    ctx.stroke()
  }
}

function drawPlane(x, y, size, phase, vy, time) {
  const cx = x + size.width / 2
  ctx.save()
  ctx.translate(cx, y)
  ctx.rotate(tiltFor(vy))

  // Tail and rear wing.
  ctx.fillStyle = '#ff5d5d'
  ctx.beginPath()
  ctx.moveTo(-16, -2)
  ctx.lineTo(-22, -12)
  ctx.lineTo(-13, -10)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#e04848'
  ctx.beginPath()
  ctx.roundRect(-18, -2, 12, 5, 2)
  ctx.fill()

  // Fuselage.
  ctx.fillStyle = '#ff5d5d'
  ctx.beginPath()
  ctx.ellipse(0, 0, 19, 8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.ellipse(2, 2, 13, 4, 0, 0, Math.PI * 2)
  ctx.fill()

  // Main wing and cockpit.
  ctx.fillStyle = '#e04848'
  ctx.beginPath()
  ctx.roundRect(-6, -3, 14, 7, 3)
  ctx.fill()
  ctx.fillStyle = '#cdeffd'
  ctx.beginPath()
  ctx.arc(9, -4, 4.5, Math.PI, 0)
  ctx.fill()

  // Propeller: a blur that spins while the game is live.
  const spin = game.state === 'running' ? Math.sin(time * 60) : 0.6
  ctx.strokeStyle = '#2b2b33'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(20, -8 * spin)
  ctx.lineTo(20, 8 * spin)
  ctx.stroke()
  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.arc(19, 0, 2.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// Storm clouds: grey banks above and below the gap, billowed at the gap
// edge, with a lightning flash in the lower bank.
function drawStormClouds(obstacle) {
  const { x, width: w, gapY, gapHeight } = obstacle
  const gapTop = gapY - gapHeight / 2
  const gapBottom = gapY + gapHeight / 2
  const grey = '#9aa6bd'
  const dark = '#7c88a1'
  const light = '#b9c3d6'

  for (const [top, bottom, edge, dir] of [
    [0, gapTop, gapTop, -1],
    [gapBottom, WORLD.groundY, gapBottom, 1],
  ]) {
    ctx.fillStyle = grey
    ctx.fillRect(x + 8, top, w - 16, bottom - top)
    // Round billows down both sides and across the gap edge.
    ctx.beginPath()
    for (let yy = edge + dir * 30; yy > top - 8 && yy < bottom + 8; yy += dir * 32) {
      ctx.ellipse(x + 12, yy, w * 0.24, 18, 0, 0, Math.PI * 2)
      ctx.ellipse(x + w - 12, yy + dir * 16, w * 0.24, 18, 0, 0, Math.PI * 2)
    }
    ctx.ellipse(x + w * 0.25, edge + dir * 16, w * 0.26, 16, 0, 0, Math.PI * 2)
    ctx.ellipse(x + w * 0.75, edge + dir * 16, w * 0.26, 16, 0, 0, Math.PI * 2)
    ctx.ellipse(x + w * 0.5, edge + dir * 24, w * 0.3, 22, 0, 0, Math.PI * 2)
    ctx.fill()
    // A lit crown and a dark base give the bank some depth.
    ctx.fillStyle = light
    ctx.beginPath()
    ctx.ellipse(x + w * 0.32, edge + dir * 34, w * 0.2, 12, 0, 0, Math.PI * 2)
    ctx.ellipse(x + w * 0.68, edge + dir * 40, w * 0.18, 11, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = dark
    ctx.beginPath()
    ctx.ellipse(x + w * 0.5, edge + dir * 10, w * 0.3, 10, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // A small bolt under the lower bank's edge.
  ctx.fillStyle = '#ffd23e'
  ctx.beginPath()
  ctx.moveTo(x + w / 2 + 4, gapBottom + 18)
  ctx.lineTo(x + w / 2 - 6, gapBottom + 36)
  ctx.lineTo(x + w / 2, gapBottom + 36)
  ctx.lineTo(x + w / 2 - 8, gapBottom + 52)
  ctx.lineTo(x + w / 2 + 8, gapBottom + 32)
  ctx.lineTo(x + w / 2 + 2, gapBottom + 32)
  ctx.closePath()
  ctx.fill()
}

function drawBee(x, y, size, phase, vy, time) {
  const cx = x + size.width / 2
  const flap = game.state === 'running' ? Math.sin(phase * 30) : Math.sin(time * 8)
  ctx.save()
  ctx.translate(cx, y)
  ctx.rotate(tiltFor(vy))

  // Wings, buzzing above the body.
  ctx.fillStyle = 'rgba(205, 239, 253, 0.9)'
  ctx.save()
  ctx.rotate(-0.3 + flap * 0.5)
  ctx.beginPath()
  ctx.ellipse(-2, -10, 6, 10, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.save()
  ctx.rotate(0.2 - flap * 0.5)
  ctx.beginPath()
  ctx.ellipse(4, -10, 5, 9, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Body with stripes, clipped to the oval.
  ctx.fillStyle = '#ffd23e'
  ctx.beginPath()
  ctx.ellipse(0, 0, 13, 10, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.fillStyle = '#2b2b33'
  ctx.fillRect(-6, -11, 5, 22)
  ctx.fillRect(3, -11, 5, 22)
  ctx.restore()

  // Stinger and eye.
  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.moveTo(-12, 0)
  ctx.lineTo(-19, 3)
  ctx.lineTo(-12, 5)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(9, -3, 3.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#2b2b33'
  ctx.beginPath()
  ctx.arc(10, -3, 1.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// Flowers: leafy stalks above and below the gap, each ending in a petal
// head at the gap edge. The leaves fill the stalk's box as it scrolls.
function drawFlowers(obstacle) {
  const { x, width: w, gapY, gapHeight } = obstacle
  const gapTop = gapY - gapHeight / 2
  const gapBottom = gapY + gapHeight / 2
  const stem = '#2ea865'
  const cx = x + w / 2

  for (const [top, bottom, edge, dir] of [
    [0, gapTop, gapTop, -1],
    [gapBottom, WORLD.groundY, gapBottom, 1],
  ]) {
    ctx.fillStyle = stem
    ctx.fillRect(cx - 6, top, 12, bottom - top)
    // Leaf pairs down the stalk.
    for (let yy = edge + dir * 34; yy > top + 6 && yy < bottom - 6; yy += dir * 40) {
      ctx.beginPath()
      ctx.ellipse(cx - w * 0.26, yy, w * 0.26, 8, -0.35 * dir, 0, Math.PI * 2)
      ctx.ellipse(cx + w * 0.26, yy + dir * 16, w * 0.26, 8, 0.35 * dir, 0, Math.PI * 2)
      ctx.fill()
    }
    // Petal head at the gap edge.
    ctx.fillStyle = '#ff8fb1'
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      ctx.ellipse(cx + Math.cos(a) * 12, edge + dir * 12 + Math.sin(a) * 12, 8, 8, 0, 0, Math.PI * 2)
    }
    ctx.fill()
    ctx.fillStyle = '#ffd23e'
    ctx.beginPath()
    ctx.arc(cx, edge + dir * 12, 8, 0, Math.PI * 2)
    ctx.fill()
  }
}

requestAnimationFrame(frame)