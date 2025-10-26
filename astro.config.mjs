import { defineConfig } from 'astro/config'

export default defineConfig({
  server: { host: true },
  vite: {
    server: {
      // helpful if you test via Cloudflare tunnel / phone
      allowedHosts: [
        'localhost',
        '127.0.0.1',
        '.ngrok-free.app',
      ],
    },
  },
})
