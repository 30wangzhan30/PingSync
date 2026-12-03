import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  root: path.resolve(__dirname, 'web'),
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      '@src': path.resolve(__dirname, 'src'),
      '@pingsync/shared': path.resolve(__dirname, '../shared/src/index.ts'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, '../dist-web'),
    emptyOutDir: true,
  },
});
