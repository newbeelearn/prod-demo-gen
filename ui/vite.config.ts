import { defineConfig } from 'vite';

// pdg ui serves dist/. For live reloading while working on the interface:
// start "node bin/pdg.js ui" in the repository, then "npm run dev" here and open http://localhost:5173/.
export default defineConfig({
  base: '/',
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4321',
        changeOrigin: true,
        // pdg ui refuses other origins; the dev server is our own page, so drop its Origin header
        configure: (proxy) => proxy.on('proxyReq', (req) => req.removeHeader('origin')),
      },
    },
  },
});
