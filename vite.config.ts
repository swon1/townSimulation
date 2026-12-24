import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 리치타운(Rich Town) Vite 빌드 및 개발 서버 설정
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
  },
});
