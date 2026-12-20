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
   * Full solver passes per solve. Each pass rebuilds the neighbour graph from
   * the previous result, so a bubble pushed into a new neighbourhood is
   * resolved instead of being left overlapping. This matters most after a
   * rejected merge, when the dragged bubble starts deep inside another one.
   */
  solverPasses: number

  /**
   * Ideal surface gap between Voronoi neighbours, as a multiple of the default
   * radius. The desired band is 2–3 radii, so the default sits in the middle.
   */
  targetGapFactor: number

  /** Exponential easing speed used to move bubbles to their solved targets. */
  animationSpeed: number
  /** Distance below which a bubble snaps to its target. */
  animationSnapDistance: number

  /**
   * How close the dragged bubble's centre must be to another bubble's centre
   * before a drop merges, as a fraction of the target's radius. `0.5` means the
   * centre must land inside the inner half of the target, so brushing past the
   * edge of a bubble never merges by accident.
   */
  mergeCenterFactor: number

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
  solverPasses: 3,

  targetGapFactor: 2.5,

  animationSpeed: 9,
  animationSnapDistance: 0.5,

  mergeCenterFactor: 0.5,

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
