import { parseQueryFile } from '../../src/core/queryfile.js';
import type { Severity, SmellQuery } from '../../src/core/smells.js';

const files = import.meta.glob('../../queries/smells/*.cypher', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export interface ShownQuery {
  file: string;
  raw: string;
}

/** The six smell queries, sorted by file name. */
export const smellQueries: SmellQuery[] = [];
/** The raw text of each query file, for "Show the Cypher". */
export const smellQueryTexts: ShownQuery[] = [];

for (const path of Object.keys(files).sort()) {
  const raw = files[path];
  const file = path.slice(path.lastIndexOf('/') + 1);
  const { header, statement } = parseQueryFile(raw);
  smellQueries.push({
    name: header.name ?? file.replace(/\.cypher$/, ''),
    title: header.title ?? '',
    why: header.why ?? '',
    severity: (header.severity ?? 'info') as Severity,
    params: header.params ?? '',
    text: statement,
  });
  smellQueryTexts.push({ file, raw });
}

const edgeFiles = import.meta.glob('../../queries/web/*.cypher', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** The two graph-panel edge queries: statement for the worker, raw text for "Show the Cypher". */
export const edgeQueries: { direct: ShownQuery & { statement: string }; range: ShownQuery & { statement: string } } = (() => {
  const pick = (name: string): ShownQuery & { statement: string } => {
    const path = Object.keys(edgeFiles).find((k) => k.endsWith(`/${name}`));
    if (!path) throw new Error(`missing queries/web/${name}`);
    return { file: name, raw: edgeFiles[path], statement: parseQueryFile(edgeFiles[path]).statement };
  };
  return { direct: pick('edges-direct.cypher'), range: pick('edges-range.cypher') };
})();
