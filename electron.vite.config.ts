import { join } from 'node:path'
import { defineConfig } from 'electron-vite'

const at = (path: string) => join(import.meta.dirname, 'src/app', path)
export default defineConfig({
  main: { build: { outDir: 'dist/main', lib: { entry: at('main/index.ts'), formats: ['es'] } } },
  // A sandboxed window only accepts the older module format for its preload script.
  preload: { build: { outDir: 'dist/preload', lib: { entry: at('preload/index.ts'), formats: ['cjs'] } } },
  renderer: { root: at('ui'), base: './', worker: { format: 'es' }, build: { outDir: join(import.meta.dirname, 'dist/renderer'), target: 'esnext', assetsInlineLimit: 0, rollupOptions: { input: at('ui/index.html') } } },
})
