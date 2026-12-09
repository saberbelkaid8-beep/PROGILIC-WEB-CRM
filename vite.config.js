import { defineConfig } from 'vite';

function silenceViteHmrPlugin() {
  return {
    name: 'silence-vite-hmr-client',
    transform(code, id) {
      if (id.includes('client.mjs')) {
        return code
          .replace('console.debug("[vite] connecting...");', '// silenced connecting')
          .replace(/console\.error\(`\[vite\] failed to connect to websocket[^`]*`\);/g, '// silenced')
          .replace(
            'const createWebSocketModuleRunnerTransport = (options) => {',
            'const createWebSocketModuleRunnerTransport = () => ({ async connect() {}, disconnect() {}, send() {} }); const _origTransport = (options) => {'
          );
      }
    }
  };
}

export default defineConfig({
  plugins: [silenceViteHmrPlugin()],
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/firebase/auth')) {
            return 'firebase-auth';
          }
          if (id.includes('node_modules/firebase/firestore')) {
            return 'firebase-firestore';
          }
          if (id.includes('node_modules/firebase')) {
            return 'firebase-core';
          }
          if (id.includes('node_modules/minisearch')) {
            return 'search-engine';
          }
        }
      }
    }
  },
  base: './',
  server: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
    hmr: false,
    ws: false,
    watch: null,
  },
  preview: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
