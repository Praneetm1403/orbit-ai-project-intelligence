import { defineConfig } from 'tsup';

// Bundles the API (and the @orbit/shared and @orbit/risk-engine source it imports) into dist/server.js.
// Node packages stay external and are loaded from node_modules at runtime.
export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  sourcemap: true,
  clean: true,
  noExternal: ['@orbit/shared', '@orbit/risk-engine'],
});
