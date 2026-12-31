import './style.css'
import { createAnalytics } from './analytics/analytics.ts'
import { loadCategories } from './data/load.ts'
import { validateCategories } from './data/validate.ts'
import { recordCategoryCompletions } from './game/completion.ts'
import { createGame } from './game/createGame.ts'
import { INITIAL_ZOOM, MAX_ZOOM, MIN_ZOOM } from './game/constants.ts'
import { shuffleBubbles } from './game/layout.ts'
import { tryMerge } from './game/merge.ts'
import {
  clearSave,
  createSaveTracker,
  loadGame,
  SAVE_INTERVAL_MS,
} from './game/persistence.ts'
import { getProgress, completedCategoryIds } from './game/progress.ts'
import type { Bubble } from './game/types.ts'
import { checkWin } from './game/win.ts'
import { PointerController } from './input/pointer.ts'
import { PhysicsWorld } from './physics/world.ts'
import { Camera } from './render/camera.ts'
import { Renderer, type DialogRect } from './render/renderer.ts'
import { createBubbleDialog } from './ui/bubbleDialog.ts'
import { createConfirmDialog } from './ui/confirmDialog.ts'
import { formatErrorDetail, showFatalError } from './ui/fatalError.ts'
import { createHud } from './ui/hud.ts'
import { createSearch, type Search } from './ui/search.ts'
import { createWinScreen, type WinScreen } from './ui/winScreen.ts'
import { createWordDialog } from './ui/wordDialog.ts'
import { startUpdateChecker } from './update/updateCheck.ts'

const app = document.querySelector<HTMLDivElement>('#app')
if (app === null) {
  throw new Error('Missing #app root element.')
}

const loadConfig = () => {
  try {
    return loadCategories()
  } catch (error) {
    showFatalError(app, {
      title: 'Could not load the categories',
      message:
        'The category file could not be read. This usually means there is a syntax error in src/data/categories.yaml.',
      detail: formatErrorDetail(error),
    })
    return null
  }
}

const bootstrap = (): void => {
  const categories = loadConfig()
  if (categories === null) return

  const validation = validateCategories(categories)

  if (!validation.ok) {
    showFatalError(app, {
      title: 'The category configuration is invalid',
      message:
        'The game needs at least 20 enabled categories, each with 20 unique items.',
      detail: validation.issues
        .map((issue) => `[${issue.code}] ${issue.message}`)
        .join('\n'),
    })
    return
  }

  const saved = loadGame(validation.categories)
  const state = saved ?? createGame({ categories: validation.categories })

  // A fresh board starts a new set of per-game analytics counters.
  const analytics = createAnalytics({
    state,
    reset: saved === null,
  })
  const world = new PhysicsWorld(state)
  const camera = new Camera(world.bounds)
  const saves = createSaveTracker()

  // Persist the board so a reload restores the same layout. This also upgrades
  // an older save to the current format after a migration.
  saves.save(state, { force: true })

  app.replaceChildren()

  const canvas = document.createElement('canvas')
  canvas.className = 'game-canvas'
  app.append(canvas)

  const renderer = new Renderer(canvas, state, camera, world)

  const requestNewGame = (): void => {
    const dialog = createConfirmDialog({
      title: 'New game',
      message: 'Are you sure? All your progress will be erased.',
      confirmLabel: 'New game',
      onConfirm: () => {
        clearSave()
        window.location.reload()
      },
    })

    app.append(dialog.element)
    dialog.focus()
  }

  let winScreen: WinScreen | null = null
  const showWinScreen = (): void => {
    if (winScreen === null) {
      winScreen = createWinScreen({
        state,
        stats: analytics.stats(),
        onNewGame: requestNewGame,
      })
      app.append(winScreen.element)
    } else {
      winScreen.show()
    }

    winScreen.focus()
    hud.setResultsAvailable(true)
  }

  let search: Search | null = null
  let activeDialog: { bubble: Bubble; box: HTMLElement } | null = null

  /**
   * Pan and zoom so `bubble` sits in the canvas half of the dialog, and return
   * the screen rectangle the renderer should paint for that half.
   */
  const focusDialog = (bubble: Bubble, box: HTMLElement): DialogRect => {
    const rect = box.getBoundingClientRect()
    const padding = 16
    const targetRadius = Math.max(1, (rect.height - padding * 2) / 2)
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, targetRadius / bubble.radius),
    )
    const screenRadius = bubble.radius * zoom
    const width = screenRadius * 2 + padding * 2
    const left = rect.left - width
    const right = rect.left
    const top = rect.top
    const bottom = rect.bottom
    const screenX = left + padding + screenRadius
    const screenY = (top + bottom) / 2

    const cameraX =
      bubble.position.x - (screenX - camera.viewportWidth / 2) / zoom
    const cameraY =
      bubble.position.y - (screenY - camera.viewportHeight / 2) / zoom

    camera.focusOnWithZoom({ x: cameraX, y: cameraY }, zoom, false)

    return { left, top, right, bottom }
  }

  const openWordDialog = (bubble: Bubble): void => {
    const wordId = bubble.wordIds[0]
    if (wordId === undefined) return
    const word = state.words.get(wordId)
    if (word === undefined) return

    const previousCamera = { x: camera.x, y: camera.y, zoom: camera.zoom }

    const dialog = createWordDialog({
      word: word.text,
      onDuckDuckGo: () => analytics.recordDuckDuckGoLookup(),
      onWikipedia: () => analytics.recordWikipediaLookup(),
      onClose() {
        activeDialog = null
        input.setEditingId(null)
        input.setDialogRect(null)
        camera.focusOnWithZoom(previousCamera, previousCamera.zoom)
      },
    })

    input.setEditingId(bubble.id)
    app.append(dialog.element)
    dialog.focus()
    activeDialog = { bubble, box: dialog.box }
    input.setDialogRect(focusDialog(bubble, dialog.box))
  }

  const openBubbleDialog = (bubbleId: string): void => {
    const bubble = state.bubbles.find((candidate) => candidate.id === bubbleId)
    if (bubble === undefined) return

    // Single words cannot be named or coloured; offer external lookups instead.
    if (bubble.wordIds.length < 2) {
      openWordDialog(bubble)
      return
    }

    const previousCamera = { x: camera.x, y: camera.y, zoom: camera.zoom }
    const originalLabel = bubble.label

    const dialog = createBubbleDialog({
      bubble,
      onChange(result) {
        const previousLabel = bubble.label
        bubble.label = result.label
        bubble.hue = result.hue
        bubble.hueManual = result.hueManual
        if (result.reveal) bubble.revealed = true
        if (result.label !== previousLabel) {
          analytics.recordCategoryName(bubble.categoryId)
        }
        saves.markDirty()
        saves.save(state)
        search?.refresh()
      },
      onColorChange() {
        analytics.recordColorChange()
      },
      onClose() {
        // Count a naming session only when it left a name that differs from the
        // one the dialog opened with, so opening and closing is not a "name".
        if (bubble.label !== null && bubble.label !== originalLabel) {
          analytics.recordCustomCategoryName()
        }
        activeDialog = null
        input.setEditingId(null)
        input.setDialogRect(null)
        camera.focusOnWithZoom(previousCamera, previousCamera.zoom)
      },
    })

    input.setEditingId(bubble.id)
    app.append(dialog.element)
    dialog.focus()
    activeDialog = { bubble, box: dialog.box }
    input.setDialogRect(focusDialog(bubble, dialog.box))
  }

  const input = new PointerController(canvas, camera, world, {
    onMergeAttempt(draggedId, targetId) {
      // Capture the pre-merge sizes so analytics can decide whether to ping.
      const dragged = state.bubbles.find((bubble) => bubble.id === draggedId)
      const target = state.bubbles.find((bubble) => bubble.id === targetId)
      const draggedWords = dragged?.wordIds.length ?? 1
      const targetWords = target?.wordIds.length ?? 1

      const result = tryMerge(state, draggedId, targetId)

      if (result.kind === 'merged') {
        saves.markDirty()
        // Record the completion before pinging analytics so this ping carries
        // the new timeline entry.
        const completed = recordCategoryCompletions(state)
        analytics.recordMerge(draggedWords, targetWords, completed.length > 0)
        world.onMerge(result.bubble.id)
        if (checkWin(state)) showWinScreen()
      } else if (result.kind === 'rejected') {
        saves.markDirty()
        analytics.recordDragWithoutMerge()
        analytics.recordMistake(draggedId, targetId)
        world.onReject(draggedId, targetId)
      } else {
        world.resolve()
      }

      search?.refresh()
      saves.save(state)
    },
    onDragWithoutMerge() {
      analytics.recordDragWithoutMerge()
    },
    onBubbleDoubleClick(bubbleId) {
      openBubbleDialog(bubbleId)
    },
  })

  const hud = createHud({
    onCenter: () => {
      camera.focusOnCenter()
      analytics.recordCenterUse()
    },
    onShuffle: () => {
      // Completed categories are pushed to the outer rim so they frame the
      // board rather than crowding the middle.
      const completed = completedCategoryIds(state)
      shuffleBubbles(state.bubbles, Math.random, (bubble) =>
        completed.has(bubble.categoryId),
      )
      world.resolve()
      search?.refresh()
      // Shuffling only moves bubbles; the new positions are persisted with the
      // next merge rather than on their own.
      saves.save(state)
      analytics.recordShuffleUse()
    },
    onNewGame: requestNewGame,
    onShowResults: () => showWinScreen(),
  })

  search = createSearch({
    state,
    camera,
    pointer: input,
    onSearch: (query) => analytics.recordSearch(query),
    onPartialSearch: () => analytics.recordPartialSearch(),
  })
  hud.menu.append(search.element)
  hud.element.append(search.overlay)
  app.append(hud.element)

  // A restored save may already be complete (or won): show the results once.
  if (getProgress(state).complete) {
    if (checkWin(state)) {
      saves.markDirty()
      saves.save(state)
    }
    showWinScreen()
  }

  // A newer build may be deployed while this tab stays open. Poll the deployed
  // commit and offer a reload once it no longer matches this build.
  startUpdateChecker({
    onOutdated: () => {
      const dialog = createConfirmDialog({
        title: 'Update available',
        message:
          'A newer version of the game is available. Reload the page to update.',
        confirmLabel: 'Reload',
        cancelLabel: 'Later',
        onConfirm: () => window.location.reload(),
      })

      app.append(dialog.element)
      dialog.focus()
    },
  })

  if (import.meta.env.DEV) {
    /**
     * Complete every category so the victory screen appears during testing.
     *
     * Merges the bubbles in each category using the normal merge rules, then
     * resolves physics, refreshes the search index, and saves the board. Returns
     * `true` when this call triggered the win transition.
     */
    const win = (): boolean => {
      let changed = false

      for (const category of state.enabledCategories) {
        const bubbles = state.bubbles.filter(
          (bubble) => bubble.categoryId === category.id,
        )
        const [target, ...rest] = bubbles
        if (target === undefined) continue

        for (const other of rest) {
          if (tryMerge(state, target.id, other.id).kind === 'merged') {
            changed = true
          }
        }
        recordCategoryCompletions(state)
      }

      const won = checkWin(state)

      if (changed) {
        world.resolve()
        search?.refresh()
      }

      saves.save(state, { force: true })
      if (getProgress(state).complete) showWinScreen()
      return won
    }

    Object.assign(window, {
      game20x20: {
        state,
        world,
        camera,
        renderer,
        input,
        search,
        analytics,
        save: () => saves.save(state, { force: true }),
        win,
      },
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

    if (activeDialog !== null) {
      input.setDialogRect(focusDialog(activeDialog.bubble, activeDialog.box))
    }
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

    camera.update(elapsed)
    input.update(elapsed)
    renderer.render(now, input.getRenderState())
    search?.update()
    hud.update(getProgress(state))
    requestAnimationFrame(frame)
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      saves.save(state)
    } else {
      lastTime = performance.now()
      accumulator = 0
    }
  })

  // `pagehide` is the reliable unload hook on mobile and in the back/forward cache.
  window.addEventListener('pagehide', () => saves.save(state))

  // Retry an unsaved change if the immediate write failed. Merges normally save
  // straight away, so this is a safety net rather than the primary trigger.
  window.setInterval(() => saves.save(state), SAVE_INTERVAL_MS)

  requestAnimationFrame(frame)
}

bootstrap()
