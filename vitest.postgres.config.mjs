import config from './vitest.config.mjs'

export default {
  ...config,
  test: {
    ...config.test,
    include: ['packages/persistence/test/*.pg.mjs'],
    hookTimeout: 30000,
    testTimeout: 30000,
  },
}
