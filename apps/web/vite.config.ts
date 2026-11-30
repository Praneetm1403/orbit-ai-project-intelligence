import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        // Third-party libraries go in their own file. They change rarely, so browsers keep
        // them cached across our releases and returning visitors only re-download our code.
        // Only the core libraries every page uses are listed, so the graph view's libraries
        // (React Flow and d3) stay in its lazy-loaded file.
        manualChunks(id) {
          const core = [
            'react',
            'react-dom',
            'scheduler',
            'react-router',
            '@tanstack',
            'zod',
            'react-hook-form',
            '@hookform',
          ];
          return core.some((name) => id.includes(`/node_modules/${name}/`)) ? 'vendor' : undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    // In development the browser talks to Vite; /api calls are forwarded to the API server.
    // In production both are served from one origin, so the app always calls relative /api URLs.
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
