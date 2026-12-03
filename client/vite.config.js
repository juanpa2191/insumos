import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Imports absolutos desde src (FRONTEND_STANDARD, regla 2): `import MainCard from 'ui-component/cards/MainCard'`.
const SRC_ROOTS = ['api', 'config', 'contexts', 'hooks', 'layout', 'routes', 'services', 'themes', 'ui-component', 'utils', 'views'];

// PWA (DEC-042, docs/specs/DESGLOSE_PWA.md): el service worker solo guarda la cáscara del build.
const pwa = VitePWA({
  registerType: 'prompt',
  injectRegister: false,
  devOptions: { enabled: false },
  includeAssets: ['favicon.png', 'images/apple-touch-icon-180x180.png'],
  manifest: {
    name: 'Insumos Médicos',
    short_name: 'Insumos',
    description: 'Compra, inventario, venta y cobro de insumos médicos',
    lang: 'es',
    display: 'standalone',
    theme_color: '#0277BD',
    background_color: '#FFFFFF',
    icons: [
      { src: 'images/pwa-64x64.png', sizes: '64x64', type: 'image/png' },
      { src: 'images/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: 'images/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
      { src: 'images/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  },
  workbox: {
    // DEC-042: solo la cáscara del build; nada de /api ni /socket.io (sin runtimeCaching).
    globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
    navigateFallback: 'index.html',
    navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//],
    cleanupOutdatedCaches: true,
    // Notificaciones push (DESGLOSE_NOTIFICACIONES_ETAPA_F): push-sw.js vive en public/ y se carga aparte, no se precachea.
    importScripts: ['push-sw.js'],
    globIgnores: ['push-sw.js']
  }
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // En desarrollo y en preview, /api va al servidor: misma origen, cookies httpOnly sin CORS.
  // /socket.io también (tiempo real), con WebSocket: la cookie del access token viaja en el handshake.
  const proxy = {
    '/api': { target: env.VITE_API_PROXY || 'http://localhost:4000', changeOrigin: false },
    '/socket.io': { target: env.VITE_API_PROXY || 'http://localhost:4000', changeOrigin: false, ws: true }
  };
  return {
    plugins: [react(), pwa],
    base: env.VITE_APP_BASE_NAME || '/',
    resolve: {
      alias: [{ find: new RegExp(`^(${SRC_ROOTS.join('|')})(/|$)`), replacement: `${path.resolve(__dirname, 'src')}/$1$2` }]
    },
    server: { port: 3000, strictPort: true, proxy },
    // Otro puerto que dev: el service worker del build no queda registrado en localhost:3000 sirviendo una versión vieja.
    preview: { port: 3001, strictPort: true, proxy },
    build: { chunkSizeWarningLimit: 1500 }
  };
});
