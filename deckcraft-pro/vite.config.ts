import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// TriCity Club embed: the Host PIN gate checks /api/login, which sets the host cookie.
// Hold the DeckCraft module until the gate unlocks so its startup fetch of
// /api/host/dj-config (credentials: same-origin) carries that cookie.
function deferAppUntilHostUnlock() {
  return {
    name: 'tricity-defer-app-until-host-unlock',
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string) {
        let found = false
        let out = html.replace(/<script type="module"([^>]*?)\ssrc="([^"]+)"([^>]*)><\/script>/g, (_m, a, src, b) => {
          found = true
          return `<script type="application/x-tricity-dj-app" id="dj-app-src" data-src="${src}"${a}${b}></script>`
        })
        if (!found) throw new Error('DeckCraft module script tag not found in index.html')
        const unlock = 'gate.classList.add(\'hidden\');'
        if (!out.includes(unlock)) throw new Error('Host PIN gate unlock() not found in index.html')
        out = out.replace(unlock, unlock + '\n          startDjApp();')
        const boot = `        function startDjApp() {
          if (window.__djAppStarted) return;
          window.__djAppStarted = true;
          var holder = document.getElementById('dj-app-src');
          if (!holder) return;
          var s = document.createElement('script');
          s.type = 'module';
          s.crossOrigin = 'anonymous';
          s.src = holder.getAttribute('data-src');
          document.head.appendChild(s);
        }
        var pinEl`
        if (!out.includes('        var pinEl')) throw new Error('Host PIN gate script start not found')
        out = out.replace('        var pinEl', boot)
        return out
      },
    },
  }
}

export default defineConfig({
  base: '/host/dj/',
  plugins: [react(), tailwindcss(), deferAppUntilHostUnlock()],
  build: {
    outDir: '../public/host-dj',
    emptyOutDir: true,
  },
  server: { host: '0.0.0.0', port: 5173, strictPort: true },
  preview: { host: '0.0.0.0', port: 4173, strictPort: true },
})
