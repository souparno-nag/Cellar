/** Header fields of a `.cypher` file: name, title, why, severity, params (all strings when present). */
export type QueryHeader = Record<string, string>;

export interface ParsedQueryFile {
  header: QueryHeader;
  statement: string;
}

const HEADER_LINE = /^\/\/\s*([A-Za-z_][\w-]*)\s*:\s*(.*)$/;

/**
 * Splits a query file into its `// key: value` header and the statement text.
 * Comment lines are dropped from the statement and one trailing `;` is removed.
 */
export function parseQueryFile(text: string): ParsedQueryFile {
  const header: QueryHeader = {};
  const body: string[] = [];
  let inHeader = true;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('//')) {
      if (inHeader) {
        const m = HEADER_LINE.exec(line);
        if (m) header[m[1]] = m[2].trim();
      }
      continue;
    }
    if (line !== '') inHeader = false;
    body.push(raw);
  }
  let statement = body.join('\n').trim();
  if (statement.endsWith(';')) statement = statement.slice(0, -1).trimEnd();
  return { header, statement };
}
