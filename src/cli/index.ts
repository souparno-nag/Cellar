#!/usr/bin/env node
import { Command } from 'commander';
import { formatSummary, ImportError, runImport } from './import.js';
import { formatImpact, runImpact } from './impact.js';
import { runPreflightCommand, type PreflightOptions } from './preflight.js';
import { runMcpCommand } from './mcp.js';
import { formatQuery, runQuery } from './query.js';
import { formatHandcheck, formatStats, runHandcheckCommand, runStatsCommand } from './stats.js';
import { formatFindings, runSmellsCommand } from './smells.js';
import { formatTrace, runTrace } from './trace.js';

/**
 * Exit once standard output has been flushed. process.exit() right after
 * console.log() truncates piped output at 64 KiB, because pipe writes are async.
 */
function exitAfterFlush(code: number): void {
  process.stdout.write('', () => process.exit(code));
}


const program = new Command();
program.name('cellar').description('Turn a spreadsheet into a graph you can trace and query.');

program
  .command('import <file>')
  .description('Import an .xlsx or .xls workbook into one .rl store')
  .option('-o, --output <path>', 'output store path (default: stores/<base name>.rl)')
  .action(async (file: string, opts: { output?: string }) => {
    try {
      const summary = await runImport(file, opts.output);
      console.log(formatSummary(summary));
      // The Relate client has no close method; exit explicitly to release the store.
      exitAfterFlush(0);
    } catch (e) {
      if (e instanceof ImportError) {
        console.error(e.stage === 'input' ? `Error: ${e.message}` : `Import failed at stage "${e.stage}": ${e.message}`);
      } else {
        console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      }
      process.exit(1);
    }
  });

program
  .command('trace <store> <cellId>')
  .description('Show every precedent of a cell, nearest first')
  .action(async (store: string, cellId: string) => {
    try {
      const rows = await runTrace(store, cellId);
      console.log(formatTrace(rows));
      exitAfterFlush(0);
    } catch (e) {
      console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  });

program
  .command('impact <store> <cellIds...>')
  .description('Show every dependent of one or more cells, nearest first')
  .action(async (store: string, cellIds: string[]) => {
    try {
      const rows = await runImpact(store, cellIds);
      console.log(formatImpact(rows));
      exitAfterFlush(0);
    } catch (e) {
      console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  });

program
  .command('query <store> <cypher>')
  .description('Run a read-only Cypher statement against a store')
  .action(async (store: string, cypher: string) => {
    try {
      const rows = await runQuery(store, cypher);
      console.log(formatQuery(rows));
      exitAfterFlush(0);
    } catch (e) {
      console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  });

program
  .command('smells <store>')
  .description('Report formula smells found in a store')
  .option('--only <names...>', 'run only these smells (comma or space separated)')
  .option('--json', 'print findings as JSON')
  .action(async (store: string, opts: { only?: string[]; json?: boolean }) => {
    try {
      const findings = await runSmellsCommand(store, opts.only);
      console.log(formatFindings(findings, opts.json === true));
      exitAfterFlush(0);
    } catch (e) {
      console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  });

program
  .command('preflight <store>')
  .description('Check proposed edits against a store before they are made')
  .option('--cell <id>', 'cell to edit')
  .option('--formula <formula>', 'new formula for --cell')
  .option('--value <number>', 'new value for --cell')
  .option('--edits <path>', 'JSON file with an "edits" list')
  .action(async (store: string, opts: PreflightOptions) => {
    try {
      const report = await runPreflightCommand(store, opts);
      console.log(JSON.stringify(report, null, 2));
      exitAfterFlush(0);
    } catch (e) {
      console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  });
program
  .command('mcp <store>')
  .description('Serve a store to AI agents over MCP (stdio)')
  .action(async (store: string) => {
    try {
      // No process.exit(0): the server runs until the transport closes.
      await runMcpCommand(store);
    } catch (e) {
      console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  });
program
  .command('stats <dir>')
  .description('Import every spreadsheet in a directory into memory and write eval/results/corpus.json')
  .action(async (dir: string) => {
    try {
      console.log(formatStats(await runStatsCommand(dir)));
      exitAfterFlush(0);
    } catch (e) {
      console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  });
program
  .command('handcheck <dir>')
  .description('Write eval/handcheck.csv with random findings to label by hand')
  .option('--seed <n>', 'random seed', '42')
  .option('--count <n>', 'number of findings', '40')
  .action(async (dir: string, opts: { seed: string; count: string }) => {
    try {
      const seed = Number.parseInt(opts.seed, 10);
      const count = Number.parseInt(opts.count, 10);
      if (!Number.isInteger(seed) || !Number.isInteger(count) || count < 1) {
        throw new Error('--seed and --count must be integers, and --count at least 1');
      }
      console.log(formatHandcheck(await runHandcheckCommand(dir, seed, count), count));
      exitAfterFlush(0);
    } catch (e) {
      console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  });
await program.parseAsync(process.argv);
