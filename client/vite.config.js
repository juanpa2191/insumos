import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Imports absolutos desde src (FRONTEND_STANDARD, regla 2): `import MainCard from 'ui-component/cards/MainCard'`.
const SRC_ROOTS = ['api', 'config', 'contexts', 'hooks', 'layout', 'routes', 'services', 'themes', 'ui-component', 'utils', 'views'];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    base: env.VITE_APP_BASE_NAME || '/',
    resolve: {
      alias: [{ find: new RegExp(`^(${SRC_ROOTS.join('|')})(/|$)`), replacement: `${path.resolve(__dirname, 'src')}/$1$2` }]
    },
    server: {
      port: 3000,
      strictPort: true,
      // En desarrollo, /api va al servidor: misma origen, cookies httpOnly sin CORS.
      // /socket.io también (tiempo real), con WebSocket: la cookie del access token viaja en el handshake.
      proxy: {
        '/api': { target: env.VITE_API_PROXY || 'http://localhost:4000', changeOrigin: false },
        '/socket.io': { target: env.VITE_API_PROXY || 'http://localhost:4000', changeOrigin: false, ws: true }
      }
    },
    preview: { port: 3000 },
    build: { chunkSizeWarningLimit: 1500 }
  };
});
