import {
  DEFAULT_PHYSICS_CONFIG,
  type PhysicsConfig,
} from '../physics/config.ts'

/** The numeric `PhysicsConfig` fields the panel exposes. */
type TunableKey =
  | 'solverIterations'
  | 'solverRelaxation'
  | 'solverPasses'
  | 'targetGapFactor'
  | 'animationSpeed'
  | 'animationSnapDistance'
  | 'mergeCenterFactor'
  | 'rejectVibrationDuration'
  | 'mergePulseDuration'

interface SliderSpec {
  key: TunableKey
  label: string
  min: number
  max: number
  step: number
}

const SLIDERS: SliderSpec[] = [
  {
    key: 'solverIterations',
    label: 'Solver iterations',
    min: 1,
    max: 16,
    step: 1,
  },
  {
    key: 'solverRelaxation',
    label: 'Relaxation',
    min: 0.1,
    max: 1,
    step: 0.05,
  },
  {
    key: 'solverPasses',
    label: 'Solver passes',
    min: 1,
    max: 6,
    step: 1,
  },
  {
    key: 'targetGapFactor',
    label: 'Target gap (× radius)',
    min: 0,
    max: 8,
    step: 0.1,
  },
  {
    key: 'animationSpeed',
    label: 'Animation speed',
    min: 1,
    max: 40,
    step: 1,
  },
  {
    key: 'animationSnapDistance',
    label: 'Snap distance',
    min: 0,
    max: 5,
    step: 0.1,
  },
  {
    key: 'mergeCenterFactor',
    label: 'Merge zone (× radius)',
    min: 0.1,
    max: 1,
    step: 0.05,
  },
  {
    key: 'rejectVibrationDuration',
    label: 'Reject vibration (s)',
    min: 0,
    max: 2,
    step: 0.05,
  },
  {
    key: 'mergePulseDuration',
    label: 'Merge pulse (s)',
    min: 0,
    max: 2,
    step: 0.05,
  },
]

/**
 * Development-only slider panel for live physics tuning.
 *
 * Open the app with `?tune` to show it. Values write straight into the shared
 * `PhysicsConfig`, and `onChange` re-solves the board so changes are felt
 * immediately.
 */
export function createTuningPanel(
  config: PhysicsConfig,
  onChange: () => void,
): HTMLElement {
  const panel = document.createElement('div')
  panel.className = 'tuning'

  const title = document.createElement('div')
  title.className = 'tuning-title'
  title.textContent = 'Physics tuning'
  panel.append(title)

  const rows: {
    spec: SliderSpec
    input: HTMLInputElement
    output: HTMLOutputElement
  }[] = []

  for (const spec of SLIDERS) {
    const row = document.createElement('label')
    row.className = 'tuning-row'

    const name = document.createElement('span')
    name.textContent = spec.label

    const input = document.createElement('input')
    input.type = 'range'
    input.min = String(spec.min)
    input.max = String(spec.max)
    input.step = String(spec.step)
    input.value = String(config[spec.key])

    const output = document.createElement('output')
    output.textContent = formatValue(config[spec.key])

    input.addEventListener('input', () => {
      const value = Number(input.value)
      config[spec.key] = value
      output.textContent = formatValue(value)
      onChange()
    })

    row.append(name, output, input)
    panel.append(row)
    rows.push({ spec, input, output })
  }

  const reset = document.createElement('button')
  reset.type = 'button'
  reset.className = 'tuning-reset'
  reset.textContent = 'Reset'
  reset.addEventListener('click', () => {
    Object.assign(config, DEFAULT_PHYSICS_CONFIG)

    for (const { spec, input, output } of rows) {
      input.value = String(config[spec.key])
      output.textContent = formatValue(config[spec.key])
    }

    onChange()
  })
  panel.append(reset)

  return panel
}

function formatValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}
