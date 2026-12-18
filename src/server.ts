import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerReportTools } from './tools/reportTools.js';
import { registerBugReportTool } from './tools/bugReportTool.js';
import { registerCompareTool } from './tools/compareTool.js';
import { registerHistoryTool } from './tools/historyTool.js';
import { registerExportTool, type ExportOptions } from './tools/exportTool.js';
import { registerJiraTool, type JiraOptions } from './tools/jiraTool.js';
import { registerTraceTool } from './tools/traceTool.js';
import { registerSummaryTool, type SummaryOptions } from './tools/summaryTool.js';
import { registerTestCasesPrompt } from './prompts/testCasesPrompt.js';

export const SERVER_NAME = 'mcp-qa-assistant';
// package.json is the single source of the version (src/ and dist/ both sit one level below it).
export const SERVER_VERSION: string = (createRequire(import.meta.url)('../package.json') as { version: string }).version;

/**
 * Builds the MCP server and registers its tools and prompts.
 * Kept separate from the stdio entry point so tests can connect to it in memory.
 */
export interface ServerOptions {
  export?: ExportOptions;
  jira?: JiraOptions;
  summary?: SummaryOptions;
}

export function createServer(options: ServerOptions = {}): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool(
    'ping',
    {
      title: 'Ping',
      description: 'Health check. Returns "pong" and the server version.',
    },
    async () => ({
      content: [{ type: 'text', text: `pong (${SERVER_NAME} v${SERVER_VERSION})` }],
    }),
  );

  registerReportTools(server);
  registerBugReportTool(server);
  registerCompareTool(server);
  registerHistoryTool(server);
  registerExportTool(server, options.export);
  registerJiraTool(server, options.jira);
  registerTraceTool(server);
  registerSummaryTool(server, options.summary);

  registerTestCasesPrompt(server);

  return server;
}
