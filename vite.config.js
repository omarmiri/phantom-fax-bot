import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    basicSsl(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      workbox: { globPatterns: ['**/*.{js,css,html,webp,png,svg}'] },
      manifest: {
        name: 'Phantom Fax', short_name: 'PhantomFax', description: 'Fax over sound. No network.',
        start_url: './', scope: './', display: 'standalone',
        theme_color: '#0d0f0c', background_color: '#0d0f0c',
        icons: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
      },
    }),
  ],
});
