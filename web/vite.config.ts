import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export default defineConfig({
  build: { outDir: 'dist', emptyOutDir: true },
  worker: { format: 'es' },
  define: { __CELLAR_VERSION__: JSON.stringify(pkg.version) },
});
