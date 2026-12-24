import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// npm run dev: страница на :5174, запросы к API уходят на сервер, запущенный рядом.
export default defineConfig({
  plugins: [react()],
  server: { port: 5174, strictPort: true, proxy: { '/api': process.env.API_URL || 'http://localhost:3000' } },
});
