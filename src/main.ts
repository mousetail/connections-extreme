import './style.css'
import { loadCategories } from './data/load.ts'
import { validateCategories } from './data/validate.ts'
import { createGame } from './game/createGame.ts'
import { INITIAL_ZOOM } from './game/constants.ts'
import { tryMerge } from './game/merge.ts'
import { getProgress } from './game/progress.ts'
import { checkWin } from './game/win.ts'
import { PointerController } from './input/pointer.ts'
import { PhysicsWorld } from './physics/world.ts'
import { Camera } from './render/camera.ts'
import { Renderer } from './render/renderer.ts'
import { createHud } from './ui/hud.ts'

const app = document.querySelector<HTMLDivElement>('#app')
if (app === null) {
  throw new Error('Missing #app root element.')
}

const categories = loadCategories()
const validation = validateCategories(categories)

if (!validation.ok) {
  const error = document.createElement('pre')
  error.className = 'fatal'
  error.textContent = validation.issues
    .map((issue) => `[${issue.code}] ${issue.message}`)
    .join('\n')
  app.replaceChildren(error)
  throw new Error('Invalid category configuration.')
}

const state = createGame({ categories: categories.categories })
const world = new PhysicsWorld(state)
const camera = new Camera(world.bounds)

app.replaceChildren()

const canvas = document.createElement('canvas')
canvas.className = 'game-canvas'
app.append(canvas)

const renderer = new Renderer(canvas, state, camera, world)
const hud = createHud({
  onCenter: () => camera.fitToBubbles(state.bubbles, 80),
})
app.append(hud.element)

const input = new PointerController(canvas, camera, world, {
  onMergeAttempt(draggedId, targetId) {
    const result = tryMerge(state, draggedId, targetId)

    if (result.kind === 'merged') {
      world.onMerge(result.bubble.id)
      checkWin(state)
    } else if (result.kind === 'rejected') {
      world.onReject(draggedId, targetId)
    } else {
      world.resolve()
    }
  },
  onBubbleDoubleClick(bubbleId) {
    // M4 will open the label/color dialog here.
    console.debug('Double-clicked bubble', bubbleId)
  },
})

if (import.meta.env.DEV) {
  Object.assign(window, {
    game20x20: { state, world, camera, renderer, input },
  })

  if (new URLSearchParams(window.location.search).has('tune')) {
    void import('./ui/tuning.ts').then(({ createTuningPanel }) => {
      app.append(createTuningPanel(world.config, () => world.resolve()))
    })
  }
}

let hasFitted = false

function fitOnce(): void {
  if (
    !hasFitted &&
    camera.viewportWidth > 1 &&
    camera.viewportHeight > 1
  ) {
    camera.fitToBubbles(state.bubbles, 80, INITIAL_ZOOM)
    hasFitted = true
  }
}

function resize(): void {
  renderer.resize()
  fitOnce()
}

renderer.resize()

if (typeof ResizeObserver !== 'undefined') {
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
} else {
  window.addEventListener('resize', resize)
}

requestAnimationFrame(resize)

let lastTime = performance.now()
let accumulator = 0

function frame(now: number): void {
  const elapsed = Math.min((now - lastTime) / 1000, 0.1)
  lastTime = now
  accumulator += elapsed

  let steps = 0
  while (
    accumulator >= world.config.timestep &&
    steps < world.config.maxSubsteps
  ) {
    world.step(world.config.timestep)
    accumulator -= world.config.timestep
    steps += 1
  }

  if (steps === world.config.maxSubsteps) {
    // Drop the backlog rather than spiralling if the tab was throttled.
    accumulator = 0
  }

  renderer.render(now, input.getRenderState())
  hud.update(getProgress(state))
  requestAnimationFrame(frame)
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    lastTime = performance.now()
    accumulator = 0
  }
})

requestAnimationFrame(frame)
