import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Strict Content-Security-Policy for the built portal. Not applied in `vite dev`, which needs inline scripts.
const API = process.env.VITE_API_URL ?? 'http://localhost:5000'
const csp = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' data: blob:",
  `connect-src 'self' ${API} https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com`,
  'frame-src https://*.firebaseapp.com https://challenges.cloudflare.com',
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ')

export default defineConfig({
  plugins: [
    react(),
    { name: 'csp', apply: 'build', transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' }] },
  ],
  server: { port: 5174, strictPort: true },
})
