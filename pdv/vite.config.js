import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/pdv/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      workbox: {
        // inclui logo (svg) e ícones para funcionar offline
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        navigateFallback: '/pdv/index.html',
        navigateFallbackDenylist: [/^\/api\//],
      },
      manifest: {
        name: 'Dubon — PDV',
        short_name: 'Dubon PDV',
        start_url: '/pdv/',
        scope: '/pdv/',
        display: 'standalone',
        theme_color: '#047BC4',
        background_color: '#047BC4',
        icons: [
          { src: '/pdv/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pdv/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
})
