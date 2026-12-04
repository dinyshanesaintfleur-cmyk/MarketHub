import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiProxyTarget = process.env.MARKETHUB_API_PROXY_TARGET || 'http://127.0.0.1:4174';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 4175,
    proxy: {
      '/api': apiProxyTarget,
      '/uploads': apiProxyTarget,
    },
  },
});
