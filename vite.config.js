import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: { port: 5173, open: false },
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        selammenged: resolve(__dirname, 'selammenged.html'),
      },
    },
  },
});
