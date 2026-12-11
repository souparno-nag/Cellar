// Compares `cellar smells --json` output with the answer key in
// samples/lemonade.errors.md. Usage: node smoke-check.mjs <errors.md> <findings.json>
import { readFileSync } from 'node:fs';

const [, , keyPath, findingsPath] = process.argv;
if (!keyPath || !findingsPath) {
  console.error('usage: node smoke-check.mjs <errors.md> <findings.json>');
  process.exit(2);
}

const lines = readFileSync(keyPath, 'utf8').split(/\r?\n/);
const start = lines.findIndex((l) => /^#{2,4}\s+2\.1\s+Expected result/.test(l));
if (start < 0) {
  console.error('section "2.1 Expected result" not found in ' + keyPath);
  process.exit(1);
}
const expected = new Set();
const re = /^- (?:one )?`([a-z-]+)` on `([^`]+)`/;
for (let i = start + 1; i < lines.length; i++) {
  if (/^#{1,4}\s/.test(lines[i]) || /^---\s*$/.test(lines[i])) break;
  const m = re.exec(lines[i]);
  if (m) expected.add(`${m[1]} ${m[2]}`);
}

const findings = JSON.parse(readFileSync(findingsPath, 'utf8'));
const actual = new Set(findings.map((f) => `${f.smell} ${f.cell}`));

const missing = [...expected].filter((p) => !actual.has(p));
const extra = [...actual].filter((p) => !expected.has(p));
if (missing.length || extra.length || expected.size !== 6 || actual.size !== 6) {
  console.error(`answer key mismatch (expected ${expected.size}, found ${actual.size}, need 6 each)`);
  for (const p of missing) console.error('missing: ' + p);
  for (const p of extra) console.error('extra:   ' + p);
  process.exit(1);
}
console.log('answer key matches: 6 findings');
