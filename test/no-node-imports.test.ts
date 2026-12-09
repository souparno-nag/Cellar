import { readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const CORE_DIR = resolve(__dirname, '..', 'src', 'core');
const BUILTINS = new Set(builtinModules.map((m) => m.replace(/^node:/, '')));

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) out.push(p);
  }
  return out;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

const PATTERNS: RegExp[] = [
  /\bimport\s+(?:[\w*${}\s,]+?\s+from\s+)?['"]([^'"]+)['"]/g,
  /\bexport\s+(?:[\w*${}\s,]+?\s+)from\s+['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

function specifiers(src: string): string[] {
  const clean = stripComments(src);
  const found: string[] = [];
  for (const re of PATTERNS) {
    for (const m of clean.matchAll(re)) found.push(m[1]);
  }
  return found;
}

function isForbidden(spec: string): boolean {
  if (spec.startsWith('node:')) return true;
  if (spec.startsWith('@relate/')) return true;
  return BUILTINS.has(spec) || BUILTINS.has(spec.split('/')[0]);
}

describe('core purity', () => {
  it('src/core imports no Node built-ins and no @relate/* packages', () => {
    const offenders: string[] = [];
    for (const file of walk(CORE_DIR)) {
      for (const spec of specifiers(readFileSync(file, 'utf8'))) {
        if (isForbidden(spec)) offenders.push(`${file}: ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
