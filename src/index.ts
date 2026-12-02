#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';
import { runCli } from './cli.js';

const args = process.argv.slice(2);

if (args.length) {
  // Command-line mode (summary, trace, help): same features, with exit codes for CI.
  process.exitCode = await runCli(args);
} else {
  // No arguments: run as an MCP server, which is how AI clients start it.
  const server = createServer();
  await server.connect(new StdioServerTransport());

  // stdout is reserved for the MCP protocol; log to stderr only.
  console.error('mcp-qa-assistant running on stdio');
}
