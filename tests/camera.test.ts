import { describe, expect, it } from 'vitest'
import { MAX_ZOOM } from '../src/game/constants.ts'
import type { Bubble } from '../src/game/types.ts'
import { Camera } from '../src/render/camera.ts'

const bounds = { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 }

function makeCamera(width = 800, height = 600): Camera {
  const camera = new Camera(bounds)
  camera.setViewport(width, height)
  return camera
}

function makeBubble(x: number, y: number, radius = 20): Bubble {
  return {
    id: `bubble-${x}-${y}`,
    categoryId: 'category',
    wordIds: ['word'],
    position: { x, y },
    radius,
    label: null,
    hue: null,
    hueManual: false,
    revealed: false,
  }
}

describe('Camera', () => {
  it('round-trips world and screen coordinates', () => {
    const camera = makeCamera()
    camera.x = 100
    camera.y = -50
    camera.zoom = 2

    const world = { x: 130, y: -20 }
    const screen = camera.worldToScreen(world)
    const back = camera.screenToWorld(screen)

    expect(back.x).toBeCloseTo(world.x)
    expect(back.y).toBeCloseTo(world.y)
  })

  it('keeps the world point under the cursor fixed while zooming', () => {
    const camera = makeCamera()
    camera.x = 10
    camera.y = 20
    camera.zoom = 1

    const cursor = { x: 200, y: 150 }
    const before = camera.screenToWorld(cursor)

    camera.zoomAt(cursor.x, cursor.y, 2)

    const after = camera.screenToWorld(cursor)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
    expect(camera.zoom).toBeCloseTo(2)
  })

  it('pans and zooms so the pinch anchor stays under the fingers', () => {
    const camera = makeCamera(800, 600)
    camera.x = 0
    camera.y = 0
    camera.zoom = 1

    const anchor = { x: 100, y: 50 }
    const screenPoint = { x: 300, y: 200 }

    camera.pinchTo(anchor, screenPoint, 2)

    expect(camera.zoom).toBeCloseTo(2)
    const back = camera.worldToScreen(anchor)
    expect(back.x).toBeCloseTo(screenPoint.x)
    expect(back.y).toBeCloseTo(screenPoint.y)
  })

  it('clamps pinch zoom to the allowed range', () => {
    const camera = makeCamera(800, 600)

    camera.pinchTo({ x: 0, y: 0 }, { x: 400, y: 300 }, 100)

    expect(camera.zoom).toBeCloseTo(MAX_ZOOM)
  })

  it('fits and centres the view on all bubbles', () => {
    const camera = makeCamera(800, 600)

    camera.fitToBubbles([makeBubble(-100, -50), makeBubble(100, 50)], 0)

    expect(camera.x).toBeCloseTo(0)
    expect(camera.y).toBeCloseTo(0)
    // Bounds are 240 x 140, so width is the limiting dimension.
    expect(camera.zoom).toBeCloseTo(800 / 240)
  })

  it('pans opposite to the pointer delta', () => {
    const camera = makeCamera()
    camera.x = 0
    camera.y = 0
    camera.zoom = 2

    camera.panByScreenDelta(100, 50)

    expect(camera.x).toBeCloseTo(-50)
    expect(camera.y).toBeCloseTo(-25)
  })

  it('clamps the camera to the world bounds', () => {
    const camera = makeCamera(800, 600)
    camera.zoom = 1
    camera.x = 5000
    camera.y = -5000

    camera.panByScreenDelta(0, 0)

    expect(camera.x).toBeCloseTo(600)
    expect(camera.y).toBeCloseTo(-700)
  })

  it('eases toward a focus point and snaps when close', () => {
    const camera = makeCamera(800, 600)
    camera.zoom = 1
    camera.x = 0
    camera.y = 0

    camera.focusOn({ x: 100, y: 50 })
    camera.update(0.1)

    expect(camera.x).toBeGreaterThan(0)
    expect(camera.x).toBeLessThan(100)

    for (let step = 0; step < 100; step += 1) camera.update(0.1)

    expect(camera.x).toBeCloseTo(100)
    expect(camera.y).toBeCloseTo(50)
  })

  it('cancels a focus animation when the user pans', () => {
    const camera = makeCamera(800, 600)
    camera.zoom = 1
    camera.x = 0
    camera.y = 0

    camera.focusOn({ x: 100, y: 0 })
    camera.panByScreenDelta(10, 0)
    const afterPan = camera.x

    camera.update(0.1)

    expect(camera.x).toBeCloseTo(afterPan)
  })

  it('recentres without changing the zoom', () => {
    const camera = makeCamera(800, 600)
    camera.zoom = 2
    camera.x = 500
    camera.y = -500

    camera.focusOnCenter()
    for (let step = 0; step < 100; step += 1) camera.update(0.1)

    expect(camera.x).toBeCloseTo(0)
    expect(camera.y).toBeCloseTo(0)
    expect(camera.zoom).toBeCloseTo(2)
  })

  it('focuses a point at a given zoom', () => {
    const camera = makeCamera(800, 600)
    camera.zoom = 1
    camera.x = 0
    camera.y = 0

    camera.focusOnWithZoom({ x: 100, y: 50 }, 2)
    for (let step = 0; step < 100; step += 1) camera.update(0.1)

    expect(camera.x).toBeCloseTo(100)
    expect(camera.y).toBeCloseTo(50)
    expect(camera.zoom).toBeCloseTo(2)
  })

  it('can focus outside the world bounds when asked', () => {
    const camera = makeCamera(800, 600)
    camera.zoom = 1
    camera.x = 0
    camera.y = 0

    camera.focusOnWithZoom({ x: 5000, y: 5000 }, 1, false)
    for (let step = 0; step < 100; step += 1) camera.update(0.1)

    expect(camera.x).toBeCloseTo(5000)
    expect(camera.y).toBeCloseTo(5000)
  })
})
