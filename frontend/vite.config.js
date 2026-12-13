import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import fs from 'node:fs'
import path from 'node:path'

// Stamp the service worker with the built entry-bundle hash so every deploy that
// changes the app ships a byte-different sw.js. The browser then detects a new
// service worker and the app shows its "Update available" prompt (see main.jsx /
// PosLayout UpdateBanner), instead of staff running a stale cached build until
// they manually close and reopen the till. The hash only changes when the app
// bundle changes, so re-deploying identical code doesn't nag for an update.
function serviceWorkerVersion() {
  return {
    name: 'service-worker-version',
    closeBundle() {
      const dist = path.resolve(process.cwd(), 'dist')
      const swPath = path.join(dist, 'sw.js')
      if (!fs.existsSync(swPath)) return
      let buildId = Date.now().toString(36)
      try {
        const assets = fs.readdirSync(path.join(dist, 'assets'))
        const entry = assets.find((f) => /^index-.*\.js$/.test(f))
        if (entry) buildId = entry.replace(/^index-/, '').replace(/\.js$/, '')
      } catch {
        // No assets dir — fall back to the timestamp.
      }
      const src = fs.readFileSync(swPath, 'utf8').replaceAll('__BUILD_ID__', buildId)
      fs.writeFileSync(swPath, src)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorkerVersion()],
})
