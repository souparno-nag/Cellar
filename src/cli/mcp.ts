import { existsSync } from 'node:fs';
import { startMcpServer } from '../mcp/server.js';

/** Failure of the mcp command; the CLI prints the message and exits non-zero. */
export class McpCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpCommandError';
  }
}

/** Checks the store exists (never creating it), then serves MCP over stdio until the transport closes. */
export async function runMcpCommand(store: string): Promise<void> {
  if (!existsSync(store)) throw new McpCommandError(`store not found: ${store}`);
  // The stdio transport does not close itself when the client hangs up; stop on end of input.
  process.stdin.once('end', () => process.exit(0));
  await startMcpServer(store);
}
