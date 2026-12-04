import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Set HTTPS=1 to serve the dev client over https (needed for camera/mic
// when you open the app from another device on your network).
const useHttps = process.env.HTTPS === '1';
const API = `http://localhost:${process.env.PORT || 3001}`;

export default defineConfig({
  plugins: [react(), ...(useHttps ? [basicSsl()] : [])],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/socket.io': { target: API, ws: true, changeOrigin: true },
      '/api': { target: API, changeOrigin: true },
    },
  },
});
