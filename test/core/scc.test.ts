import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { deriveGraphProps } from '../../src/core/derive';

function run(n: number, edges: [number, number][]) {
  const ids = Array.from({ length: n }, (_, i) => `n${i}`);
  const prec = new Map<string, string[]>();
  for (const [a, b] of edges) {
    const l = prec.get(ids[a]!) ?? [];
    l.push(ids[b]!);
    prec.set(ids[a]!, l);
  }
  return { ids, out: deriveGraphProps(ids, prec) };
}

describe('deriveGraphProps SCC', () => {
  it('flags a self-read as a cycle', () => {
    const { out } = run(1, [[0, 0]]);
    expect(out.get('n0')!.scc).not.toBeNull();
  });

  it('gives a two-cell cycle one shared scc and level', () => {
    const { out } = run(2, [[0, 1], [1, 0]]);
    const a = out.get('n0')!;
    const b = out.get('n1')!;
    expect(a.scc).not.toBeNull();
    expect(a.scc).toBe(b.scc);
    expect(a.level).toBe(b.level);
  });

  it('gives an acyclic chain no scc and increasing levels', () => {
    const { out } = run(4, [[1, 0], [2, 1], [3, 2]]);
    for (let i = 0; i < 4; i++) {
      expect(out.get(`n${i}`)!.scc).toBeNull();
      expect(out.get(`n${i}`)!.level).toBe(i);
    }
  });

  it('handles a 100,000-cell chain without overflow', () => {
    const n = 100_000;
    const edges: [number, number][] = [];
    for (let i = 1; i < n; i++) edges.push([i, i - 1]);
    const { out } = run(n, edges);
    expect(out.get(`n${n - 1}`)!.level).toBe(n - 1);
    expect(out.get(`n${n - 1}`)!.scc).toBeNull();
  });

  // Feature: cellar-core, Property 15: Iterative SCC matches a reference SCC algorithm and never overflows
  // **Validates: Requirements 8.4, 8.5, 8.6**
  it('matches a mutual-reachability reference SCC', () => {
    const arb = fc.integer({ min: 1, max: 12 }).chain((n) =>
      fc.tuple(
        fc.constant(n),
        fc.array(fc.tuple(fc.integer({ min: 0, max: n - 1 }), fc.integer({ min: 0, max: n - 1 })), { maxLength: 30 }),
      ),
    );
    fc.assert(
      fc.property(arb, ([n, edges]) => {
        const { out } = run(n, edges);
        // Reference: Floyd-Warshall style transitive closure.
        const reach = Array.from({ length: n }, (_, i) =>
          Array.from({ length: n }, (_, j) => i === j || edges.some(([a, b]) => a === i && b === j)),
        );
        for (let k = 0; k < n; k++)
          for (let i = 0; i < n; i++)
            for (let j = 0; j < n; j++) if (reach[i]![k] && reach[k]![j]) reach[i]![j] = true;
        for (let i = 0; i < n; i++) {
          const selfLoop = edges.some(([a, b]) => a === i && b === i);
          let size = 0;
          for (let j = 0; j < n; j++) if (reach[i]![j] && reach[j]![i]) size++;
          const cyclic = size > 1 || selfLoop;
          expect(out.get(`n${i}`)!.scc !== null).toBe(cyclic);
          for (let j = 0; j < n; j++) {
            const same = reach[i]![j] && reach[j]![i];
            const a = out.get(`n${i}`)!;
            const b = out.get(`n${j}`)!;
            if (same) {
              expect(a.scc).toBe(b.scc);
              expect(a.level).toBe(b.level);
            } else if (a.scc !== null && a.scc === b.scc) {
              throw new Error('distinct components share an scc id');
            }
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
