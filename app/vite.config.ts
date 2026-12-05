import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tauri 개발 서버: 1420 고정
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'safari15', outDir: 'dist' },
});
