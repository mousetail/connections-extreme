import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Tests import `describe`/`expect`/`it` from `vitest` explicitly.
    globals: false,
    environment: 'node',
  },
})
