// Cellar MCP server: four read-only tools over stdio. Stdout carries protocol messages only.
import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { NodeRunner } from '../cli/node-runner.js';
import { loadPreflightQueries, loadSmellQueries } from '../cli/query-files.js';
import { takeCapped } from '../core/caps.js';
import { blastRadius, explainCell } from '../core/explain.js';
import { preflightEdits, type Edit } from '../core/preflight/index.js';
import { filterFindings, runSmells, sortFindings, unknownSmells } from '../core/smells.js';

const FINDING_CAP = 100;

const Severity = z.enum(['high', 'medium', 'low', 'info']);

const EditSchema = z
  .object({
    cell: z.string().min(1),
    formula: z.string().optional(),
    value: z.union([z.number(), z.string(), z.boolean()]).optional(),
  })
  .refine((e) => (e.formula !== undefined) !== (e.value !== undefined), {
    message: 'give exactly one of formula or value',
  });

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

function ok(result: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(result) }] };
}

/** Turns any thrown error into a tool error that names the problem; the server keeps running. */
function wrap<A>(handler: (args: A) => Promise<unknown>): (args: A) => Promise<ToolResult> {
  return async (args: A) => {
    try {
      return ok(await handler(args));
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      console.error(err.stack ?? err.message);
      return { isError: true, content: [{ type: 'text', text: err.message }] };
    }
  };
}

function packageVersion(): string {
  try {
    const url = new URL('../../package.json', import.meta.url);
    return (JSON.parse(readFileSync(url, 'utf8')) as { version?: string }).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export async function startMcpServer(store: string): Promise<void> {
  // Guard against any library that prints to stdout.
  console.log = console.error;
  console.info = console.error;

  const smellQueries = loadSmellQueries();
  const preflightQueries = loadPreflightQueries();
  // A fresh read-only open per call, so a re-import is seen by the next call.
  const open = () => new NodeRunner(store, { readOnly: true });

  const server = new McpServer({ name: 'cellar', version: packageVersion() });

  server.registerTool(
    'explain_cell',
    {
      description:
        'Call this when the user asks why a cell has its value, where a number comes from, or what feeds a total. ' +
        'Returns the chain of precedents nearest first, with formulas, cached values and row and column labels. ' +
        'Values are the cached results Excel saved; Cellar never recalculates.',
      inputSchema: {
        cell: z.string().min(1),
        max_steps: z.number().int().positive().default(6),
      },
    },
    wrap(async ({ cell, max_steps }: { cell: string; max_steps: number }) =>
      explainCell(open(), cell, max_steps),
    ),
  );

  server.registerTool(
    'blast_radius',
    {
      description:
        'Call this when the user asks what a change to one or more cells would affect, before proposing an edit to inputs. ' +
        'Returns how many cells depend on them, which dependents are final outputs that nothing else reads, and the nearest 50 dependents. ' +
        'For a full check of a specific edit, call preflight_edit instead.',
      inputSchema: { cells: z.array(z.string().min(1)).min(1) },
    },
    wrap(async ({ cells }: { cells: string[] }) => blastRadius(open(), cells)),
  );

  server.registerTool(
    'find_smells',
    {
      description:
        'Call this when asked to audit the workbook, and after you have written an edit and re-imported the workbook, to confirm nothing new appeared. ' +
        'Returns named silent-error findings (smell, cell, severity, evidence), highest severity first. ' +
        'Finding nothing does not mean the workbook is correct.',
      inputSchema: {
        only: z.array(z.string()).optional(),
        min_severity: Severity.optional(),
      },
    },
    wrap(async ({ only, min_severity }: { only?: string[]; min_severity?: z.infer<typeof Severity> }) => {
      if (only) {
        const unknown = unknownSmells(smellQueries, only);
        if (unknown.length > 0) {
          throw new Error(
            `Unknown smell "${unknown[0]}". Known smells: ${smellQueries.map((q) => q.name).join(', ')}`,
          );
        }
      }
      const found = await runSmells(open(), smellQueries, only);
      const sorted = sortFindings(filterFindings(found, { minSeverity: min_severity }));
      // Fetch one more than the cap so a list of exactly 100 is not marked truncated.
      const capped = takeCapped(sorted.slice(0, FINDING_CAP + 1), FINDING_CAP);
      return { findings: capped.items, truncated: capped.truncated };
    }),
  );

  server.registerTool(
    'preflight_edit',
    {
      description:
        'Call this before editing any cell of this workbook, with every cell you intend to change. ' +
        'If the verdict is not ok, show the warnings to the user before writing. ' +
        'After writing, re-import the workbook and call find_smells to confirm nothing new appeared. ' +
        'Verdict block means do not write. This tool never changes the workbook.',
      inputSchema: { edits: z.array(EditSchema).min(1) },
    },
    wrap(async ({ edits }: { edits: z.infer<typeof EditSchema>[] }) => {
      const seen = new Set<string>();
      const list: Edit[] = edits.map((e) => {
        if (seen.has(e.cell)) throw new Error(`two edits for the same cell: ${e.cell}`);
        seen.add(e.cell);
        return e.formula !== undefined
          ? { cell: e.cell, formula: e.formula }
          : { cell: e.cell, value: e.value as string | number | boolean };
      });
      return preflightEdits(open(), preflightQueries, list);
    }),
  );

  const transport = new StdioServerTransport();
  const closed = new Promise<void>((resolve) => {
    transport.onclose = () => resolve();
  });
  await server.connect(transport);
  await closed;
}
