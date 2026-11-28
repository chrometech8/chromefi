import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Checked for every mode, development included, so a missing .env.<mode> fails the
  // same way everywhere instead of shipping a bundle that calls `undefined/health/`.
  const env = loadEnv(mode, process.cwd(), '')
  if (!env.VITE_API_BASE_URL) {
    throw new Error(
      `VITE_API_BASE_URL is not set for mode "${mode}". Create frontend/.env.${mode} from .env.example.`,
    )
  }

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: Number(env.PORT) || undefined,
      // Polling, not inotify: in the Docker Compose dev setup, this server runs inside a
      // Linux container against a Windows bind mount (`./frontend:/app` in docker-compose.yml),
      // and native fs-change notifications from the Windows host don't propagate into the
      // container. Without this, Vite's dev server (and HMR) never notices edits made from
      // the host side -- confirmed live: it kept serving an old transform of Brand.tsx long
      // after the file on disk had changed. Same fix the OpenWrt frontend already needed for
      // its own WSL/DrvFs equivalent of this.
      watch: { usePolling: true },
    },
    resolve: {
      alias: [
        { find: /^@ds$/, replacement: fileURLToPath(new URL('./src/design-system/index.ts', import.meta.url)) },
      ],
    },
  }
})
