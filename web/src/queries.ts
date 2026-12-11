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
