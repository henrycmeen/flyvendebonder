import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { readFileSync, realpathSync } from 'node:fs'

// Only generic UI assets belong in a distributable build. Farm media stays on the host.
const sharedIcons = [
  'flyvendebonder-logo.svg', 'icon-marker-camera.svg', 'icon-marker-drone.svg',
  'farmstead-placeholder-3d.svg', 'vite.svg',
]

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  root: mode === 'reader' ? path.resolve(__dirname, 'reader') : __dirname,
  base: '/app/',
  build: {
    copyPublicDir: false,
    ...(mode === 'reader' && { outDir: path.resolve(__dirname, 'dist/reader'), emptyOutDir: true }),
  },
  plugins: [
    react(),
    {
      name: 'shared-icons',
      apply: 'build',
      buildStart() {
        const icons = mode === 'reader' ? ['flyvendebonder-logo.svg'] : sharedIcons
        for (const fileName of icons) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(path.resolve(__dirname, 'public', fileName)) })
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [__dirname, realpathSync(path.resolve(__dirname, 'node_modules'))],
    },
    proxy: {
      '/api': {
        target: process.env.FLYV_API_PROXY_TARGET || 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
}))
