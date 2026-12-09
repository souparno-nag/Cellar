// Formula sample for manual checking (Req 21). Prints a seeded random sample of formula cells with
// their direct precedents (one hop over READS) and untraceable reasons. Read-only; never writes.
// Run: npm run build && node --experimental-strip-types --no-warnings scripts/sample-formulas.ts <store> [-n 10] [--seed N]
import { existsSync } from 'node:fs';
import { NodeRunner } from '../dist/cli/node-runner.js';

function usage(msg: string): never {
  console.error(`${msg}\nUsage: sample-formulas.ts <store> [-n <size>] [--seed <int>]`);
  process.exit(2);
}

const args = process.argv.slice(2);
let store: string | undefined;
let n = 10;
let seed = 1;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-n' || a === '--seed') {
    const v = Number(args[++i]);
    if (!Number.isInteger(v) || (a === '-n' && v < 1)) usage(`invalid value for ${a}`);
    if (a === '-n') n = v;
    else seed = v;
  } else if (a.startsWith('-')) {
    usage(`unknown option: ${a}`);
  } else if (store === undefined) {
    store = a;
  } else {
    usage(`unexpected argument: ${a}`);
  }
}
if (store === undefined) usage('missing <store>');
if (!existsSync(store)) {
  console.error(`store not found: ${store}`);
  process.exit(1);
}

/** mulberry32: small seeded PRNG returning floats in [0, 1). */
function mulberry32(s: number): () => number {
  let a = s >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

try {
  const runner = new NodeRunner(store, { readOnly: true });
  const rows = await runner.run(
    "MATCH (c:Cell {kind: 'formula'}) RETURN c.id AS id, c.formula AS formula, c.reasons AS reasons",
  );
  rows.sort((x, y) => (String(x.id) < String(y.id) ? -1 : String(x.id) > String(y.id) ? 1 : 0));

  // Partial Fisher-Yates over the id-sorted candidates.
  const rand = mulberry32(seed);
  const k = Math.min(n, rows.length);
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(rand() * (rows.length - i));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }

  console.log(`# ${store}: ${rows.length} formula cells, sample ${k}, seed ${seed}`);
  for (const r of rows.slice(0, k)) {
    const prec = await runner.run('MATCH (c:Cell {id: $id})-[:READS]->(t) RETURN t.id AS id', { id: r.id });
    const ids = prec.map((p) => String(p.id)).sort();
    const reasons = Array.isArray(r.reasons) ? (r.reasons as unknown[]).map(String) : [];
    console.log(`\n${r.id}`);
    console.log(`  formula:    =${r.formula}`);
    console.log(`  precedents: ${ids.length ? ids.join(', ') : '(none)'}`);
    if (reasons.length) console.log(`  untraceable: ${reasons.join(', ')}`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
