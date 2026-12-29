import { defineConfig } from 'vite';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, 'client');
export default defineConfig({
  root,
  server: { fs: { allow: [path.resolve(import.meta.dirname)] } },
  build: {
    outDir: '../dist', emptyOutDir: true, assetsDir: 'build', target: 'es2022', chunkSizeWarningLimit: 1200,
    rolldownOptions: { input: { main: path.join(root, 'index.html'), admin: path.join(root, 'admin.html') } },
  },
});
