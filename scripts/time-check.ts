// Timing_Check (Req 13.9, 14.4, 15.4). Generates a workbook of about 10,000 cells, then times the
// built CLI (`dist/cli/index.js`) for import, trace and impact, and prints pass or fail.
// Run: npm run build && node --experimental-strip-types --no-warnings scripts/time-check.ts
// Output goes to the OS temp directory; nothing is committed.
import * as XLSX from 'xlsx';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const N = 2500; // rows per column; 4 columns of N cells ~ 10,000 cells
const RUNS = 5;
const dir = join(tmpdir(), 'cellar-time-check');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const xlsx = join(dir, 'timing.xlsx');
const store = join(dir, 'timing.rl');

// Data!A, Data!B: inputs. Calc!A: running total chain (A_n = A_{n-1} + Data!A_n).
// Calc!B: A_n * Data!B_n (cross-sheet). Summary: range reads over whole columns of Calc.
const wb = XLSX.utils.book_new();
const data: XLSX.WorkSheet = {};
const calc: XLSX.WorkSheet = {};
const summary: XLSX.WorkSheet = {};
let run = 0;
let total = 0;
for (let i = 1; i <= N; i++) {
  const a = (i % 97) + 1;
  const b = (i % 13) + 2;
  data[`A${i}`] = { t: 'n', v: a };
  data[`B${i}`] = { t: 'n', v: b };
  run += a;
  calc[`A${i}`] = { t: 'n', v: run, f: i === 1 ? 'Data!A1' : `A${i - 1}+Data!A${i}` };
  calc[`B${i}`] = { t: 'n', v: run * b, f: `A${i}*Data!B${i}` };
  total += run * b;
}
summary['A1'] = { t: 'n', v: total, f: `SUM(Calc!B1:B${N})` };
summary['A2'] = { t: 'n', v: total + run, f: `Calc!A${N}+A1` };
data['!ref'] = `A1:B${N}`;
calc['!ref'] = `A1:B${N}`;
summary['!ref'] = 'A1:A2';
XLSX.utils.book_append_sheet(wb, data, 'Data');
XLSX.utils.book_append_sheet(wb, calc, 'Calc');
XLSX.utils.book_append_sheet(wb, summary, 'Summary');
writeFileSync(xlsx, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
console.log(`Generated ${xlsx} (${4 * N + 2} cells, chain length ${N})`);

function timeCli(args: string[]): number {
  const t0 = process.hrtime.bigint();
  const r = spawnSync('node', ['dist/cli/index.js', ...args], { encoding: 'utf8' });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  if (r.status !== 0) {
    throw new Error(`cellar ${args.join(' ')} failed (exit ${r.status}): ${r.stderr || r.stdout}`);
  }
  return ms;
}

function median(xs: number[]): number {
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

const cases: { name: string; limitMs: number; args: string[]; prep?: () => void }[] = [
  { name: 'import', limitMs: 2000, args: ['import', xlsx, '-o', store] },
  { name: `trace Summary!A2 (deep, ${N}-step chain)`, limitMs: 1000, args: ['trace', store, 'Summary!A2'] },
  { name: `trace Calc!A${N}`, limitMs: 1000, args: ['trace', store, `Calc!A${N}`] },
  { name: 'impact Data!A1 (start of chain)', limitMs: 1000, args: ['impact', store, 'Data!A1'] },
];

let allPass = true;
for (const c of cases) {
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) times.push(timeCli(c.args));
  const med = median(times);
  const pass = med < c.limitMs;
  allPass &&= pass;
  console.log(
    `${pass ? 'PASS' : 'FAIL'} ${c.name}: median ${med.toFixed(0)} ms (limit ${c.limitMs} ms; runs ${times.map((t) => t.toFixed(0)).join(', ')})`,
  );
}
console.log(allPass ? 'ANY SHORTEST: all within limits' : 'ANY SHORTEST: limit exceeded, breadth-first fallback (12.5) needed');
process.exit(allPass ? 0 : 1);
