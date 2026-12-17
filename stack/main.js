// Rendering and input for Stack. All game rules live in domain.js.

import {
  PALETTES,
  WORLD,
  BLOCK,
  PERFECT,
  createTower,
  press,
  step,
  score,
} from './domain.js'

const WIDTH = WORLD.width
const HEIGHT = WORLD.height
// The domain's tests step the world at 60 ticks a second. The loop holds
// the live game to the same beat whatever the display refresh does.
const TICK = 1 / 60
const PALETTE_STORAGE_KEY = 'stack:palette'
const PALETTE_LABELS = { day: '☀️ Day', sunset: '🌇 Sunset', night: '🌙 Night' }
const GROUND_Y = HEIGHT - 60 // screen y of the ground line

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

// The chosen palette is remembered between visits. An unknown stored
// value falls back to the first palette.
function storedPalette() {
  try {
    return localStorage.getItem(PALETTE_STORAGE_KEY)
  } catch {
    return null
  }
}

function rememberPalette(id) {
  try {
    localStorage.setItem(PALETTE_STORAGE_KEY, id)
  } catch {
    // Storage can be blocked; the choice still applies to this visit.
  }
}

// The palette toggle reuses the site's pill buttons. Picking a palette
// starts a fresh tower in those colors.
const paletteButtons = new Map()
const paletteToggle = document.createElement('div')
paletteToggle.className = 'toggle'
paletteToggle.setAttribute('role', 'group')
paletteToggle.setAttribute('aria-label', 'Palette')

for (const palette of PALETTES) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'toggle-option'
  button.dataset.palette = palette.id
  button.textContent = PALETTE_LABELS[palette.id] ?? palette.name
  button.addEventListener('click', () => {
    if (palette.id !== tower.palette.id) switchPalette(palette.id)
    // Drop focus so the next space press plays the game instead of
    // activating the button again.
    button.blur()
  })
  paletteButtons.set(palette.id, button)
  paletteToggle.appendChild(button)
}
scoreEl.before(paletteToggle)

function markPalette(id) {
  for (const [paletteId, button] of paletteButtons) {
    button.classList.toggle('selected', paletteId === id)
    button.setAttribute('aria-pressed', String(paletteId === id))
  }
}

function initialPaletteId() {
  const stored = storedPalette()
  return PALETTES.some((palette) => palette.id === stored) ? stored : PALETTES[0].id
}

let tower = createTower(initialPaletteId())
markPalette(tower.palette.id)

let cameraY = 0 // how far the view has risen with the tower
let flashes = [] // perfect-drop rings, by floor level
let toppledAt = 0
let frameCarry = 0 // leftover real time, spent one tick at a time
let lastFrame = null

function switchPalette(id) {
  tower = createTower(id)
  rememberPalette(id)
  markPalette(id)
  cameraY = 0
  flashes = []
  showIntro()
}

function showIntro() {
  overlay.innerHTML = introOverlayHTML
  overlay.hidden = false
}

function showToppled() {
  overlay.innerHTML = `
    <h2>Toppled! 🧱</h2>
    <p class="big">${score(tower)} floors</p>
    <p>Click or press space to play again</p>
  `
  overlay.hidden = false
}

function pressButton() {
  // Let the topple screen sit for a beat before a stray press clears it.
  if (tower.state === 'over' && performance.now() - toppledAt < 600) return
  const floorsBefore = tower.floors.length
  const widthBefore = tower.floors.at(-1).width
  press(tower)
  if (tower.state === 'over') {
    // A miss ends the game right on the press, so show the topple here.
    toppledAt = performance.now()
    showToppled()
    return
  }
  if (tower.floors.length > floorsBefore && tower.floors.at(-1).width === widthBefore) {
    flashes.push({ level: tower.floors.length - 1, age: 0 })
  }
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

function frame(now) {
  const dt = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.25)
  lastFrame = now
  frameCarry += dt

  // Fixed ticks: the world always advances in 1/60s steps. A stalled tab
  // drops its backlog instead of teleporting the world forward.
  let ticks = 0
  while (frameCarry >= TICK && ticks < 20) {
    step(tower, TICK)
    frameCarry -= TICK
    ticks++
  }
  if (ticks === 20) frameCarry = 0

  // The camera rises to keep the sliding block in the upper half of the
  // screen, easing toward its target so each floor reads as a small lift.
  const target = Math.max(0, (tower.floors.length + 1) * BLOCK.height - HEIGHT * 0.62 + 60)
  cameraY += (target - cameraY) * Math.min(1, dt * 6)

  for (const flash of flashes) flash.age += dt
  flashes = flashes.filter((flash) => flash.age < 0.45)

  draw()
  const floors = score(tower)
  scoreEl.textContent = `${floors} floor${floors === 1 ? '' : 's'}`
  requestAnimationFrame(frame)
}

// A small handle for the end-to-end checks: they drive this page with real
// key presses and read the live tower to decide when to press.
window.stack = {
  run: () => tower,
  world: WORLD,
  perfect: PERFECT,
  score: () => score(tower),
  // The sliding block and its offset from the block below, so checks can
  // time a real press.
  block: () => {
    if (!tower.moving) return null
    const top = tower.floors.at(-1)
    return {
      x: tower.moving.x,
      width: tower.moving.width,
      dir: tower.moving.dir,
      topX: top.x,
      topWidth: top.width,
      offset: tower.moving.x - top.x,
    }
  },
}

function blockColor(level) {
  const palette = tower.palette
  const hue = (palette.hue + level * 8) % 360
  return `hsl(${hue}, ${palette.sat}%, ${palette.light}%)`
}

function screenY(worldY) {
  return GROUND_Y + cameraY - worldY
}

function drawBlock(x, worldBottom, width, level) {
  const y = screenY(worldBottom + BLOCK.height)
  if (y > HEIGHT || y + BLOCK.height < 0) return
  ctx.fillStyle = blockColor(level)
  ctx.beginPath()
  ctx.roundRect(x, y, width, BLOCK.height, 3)
  ctx.fill()
  // A darker foot gives each floor a lip, so the stack reads as layers.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)'
  ctx.fillRect(x + 2, y + BLOCK.height - 5, width - 4, 3)
}

function draw() {
  const palette = tower.palette
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT)
  sky.addColorStop(0, palette.sky[0])
  sky.addColorStop(1, palette.sky[1])
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  // Ground, until the camera rises past it.
  const groundTop = GROUND_Y + cameraY
  if (groundTop < HEIGHT) {
    ctx.fillStyle = palette.ground
    ctx.fillRect(0, groundTop, WIDTH, HEIGHT - groundTop)
  }

  for (let i = 0; i < tower.floors.length; i++) {
    const floor = tower.floors[i]
    drawBlock(floor.x, i * BLOCK.height, floor.width, i)
  }

  if (tower.moving) {
    const level = tower.floors.length
    drawBlock(tower.moving.x, level * BLOCK.height, tower.moving.width, level)
  }

  for (const piece of tower.falling) {
    drawBlock(piece.x, piece.y, piece.width, tower.floors.length - 1)
  }

  // A perfect drop rings the floor it saved.
  for (const flash of flashes) {
    const t = flash.age / 0.45
    const floor = tower.floors[flash.level]
    if (!floor) continue
    const y = screenY((flash.level + 1) * BLOCK.height)
    const grow = 4 + t * 10
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * (1 - t)})`
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(floor.x - grow, y - grow, floor.width + grow * 2, BLOCK.height + grow * 2, 6)
    ctx.stroke()
  }
}

requestAnimationFrame(frame)