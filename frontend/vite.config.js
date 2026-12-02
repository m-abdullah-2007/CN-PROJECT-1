import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The proxy lets relative /api URLs and the WebSocket work during local development.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', ws: true },
    },
  },
});
