import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'esnext',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  optimizeDeps: {
    exclude: ['three/webgpu', 'three/tsl'],
  },
});
