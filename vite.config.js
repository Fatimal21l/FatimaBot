import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // أي طلب يبدأ بـ /api يروح للسيرفر حقنا
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
})
