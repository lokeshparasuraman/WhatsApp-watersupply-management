import { createLogger, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const logger = createLogger();
const originalError = logger.error.bind(logger);
logger.error = (msg, options) => {
  if (
    typeof msg === 'string' &&
    (msg.includes('ws proxy error') || msg.includes('ws proxy socket error') || msg.includes('http proxy error')) &&
    (msg.includes('ECONNRESET') ||
      msg.includes('EPIPE') ||
      msg.includes('ECONNABORTED') ||
      msg.includes('ECANCELED') ||
      msg.includes('ECONNREFUSED'))
  ) {
    return;
  }
  originalError(msg, options);
};

export default defineConfig({
  customLogger: logger,
  plugins: [react()],
  build: {
    target: 'es2020',
    sourcemap: false,
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'signalr-vendor': ['@microsoft/signalr'],
          'icons-vendor': ['lucide-react'],
          'leaflet-vendor': ['leaflet'],
        },
      },
    },
  },
  server: {
    host: true,
    port: 5000,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4050',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && 'writeHead' in res && !res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Backend is starting up, please retry.' }));
            }
          });
        },
      },
      '/hubs': {
        target: 'http://127.0.0.1:4050',
        changeOrigin: true,
        ws: true,
        configure: (proxy) => {
          proxy.on('proxyReqWs', (_proxyReq, _req, socket) => {
            socket.on('error', () => {});
          });
          (proxy as unknown as { on: (event: string, cb: (socket: { on: (e: string, fn: () => void) => void }) => void) => void }).on('open', (proxySocket) => {
            proxySocket.on('error', () => {});
          });
          proxy.on('error', (_err, _req, res) => {
            if (res && 'writeHead' in res && !res.headersSent) {
              res.writeHead(503);
              res.end();
            } else if (res && 'destroy' in res) {
              res.destroy();
            }
          });
        },
      },
    },
  },
});
