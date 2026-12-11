// Copies the Relate WASM engine files into web/public/relate/ so Vite serves them as static assets.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules', '@relate', 'relate-wasm');
const to = join(root, 'web', 'public', 'relate');

rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const name of ['relate.js', 'relate_bg.wasm', 'trap.js']) {
  cpSync(join(from, name), join(to, name));
}
cpSync(join(from, 'snippets'), join(to, 'snippets'), { recursive: true });
console.log(`copied engine to ${to}`);
