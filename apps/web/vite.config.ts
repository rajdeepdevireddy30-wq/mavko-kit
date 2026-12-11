import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the dashboard (:5173) forwards API calls to the API. Change with KIT_API_URL.
const api = process.env.KIT_API_URL ?? 'http://127.0.0.1:4000';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': api, '/webhooks': api, '/healthz': api } },
});
