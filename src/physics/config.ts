/**
 * Physics tuning.
 *
 * The board is solved with position-based constraint relaxation over the
 * Voronoi-neighbour graph (the Delaunay triangulation). Every Voronoi edge is
 * treated as a spring whose rest length is `r_i + r_j + targetGap`, so the
 * packing tends toward a uniform lattice and gaps inside the structure get
 * filled.
 *
 * Distances are world units and times are seconds. Spacing is expressed as a
 * surface gap (edge-to-edge distance) measured in multiples of the default
 * bubble radius. The gap does not grow when a bubble merges, so the board keeps
 * a consistent density.
 */
export interface PhysicsConfig {
  /** Fixed animation timestep. */
  timestep: number
  /** Maximum catch-up steps per rendered frame. */
  maxSubsteps: number

  /** Relaxation iterations per solve. More iterations propagate changes further. */
  solverIterations: number
  /**
   * Fraction of each constraint violation corrected per iteration, in `(0, 1]`.
   * Lower values converge more gently; higher values converge faster but can
   * overshoot when many constraints interact.
   */
  solverRelaxation: number

  /**
   * Ideal surface gap between Voronoi neighbours, as a multiple of the default
   * radius. The desired band is 2–3 radii, so the default sits in the middle.
   */
  targetGapFactor: number

  /** Exponential easing speed used to move bubbles to their solved targets. */
  animationSpeed: number
  /** Distance below which a bubble snaps to its target. */
  animationSnapDistance: number

  /** Extra reach beyond touching that still counts as an overlap. */
  overlapTolerance: number

  /** Duration of the rejection vibration, in seconds. */
  rejectVibrationDuration: number
  /** Duration of the successful-merge pulse, in seconds. */
  mergePulseDuration: number

  /** Extra room around the initial board before the hard world walls. */
  worldPadding: number
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  timestep: 1 / 60,
  maxSubsteps: 5,

  solverIterations: 20,
  solverRelaxation: 0.6,

  targetGapFactor: 2.5,

  animationSpeed: 9,
  animationSnapDistance: 0.5,

  overlapTolerance: 0,

  rejectVibrationDuration: 0.4,
  mergePulseDuration: 0.3,

  worldPadding: 600,
}

/** Merge a partial override into the defaults. */
export function createPhysicsConfig(
  overrides: Partial<PhysicsConfig> = {},
): PhysicsConfig {
  return { ...DEFAULT_PHYSICS_CONFIG, ...overrides }
}
