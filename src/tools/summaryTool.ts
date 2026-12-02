import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ReportError } from '../report/parse.js';
import { writeRunSummary } from '../report/writeSummary.js';
import { fail, reportPath, text } from './reportTools.js';

export interface SummaryOptions {
  now?: () => Date;
}

export function registerSummaryTool(server: McpServer, options: SummaryOptions = {}): void {
  server.registerTool(
    'export_run_summary',
    {
      title: 'Export an HTML run summary',
      description:
        'Writes a one-page, self-contained HTML summary of a Playwright run for people without an AI client: ' +
        'a release verdict, counts and pass rate, failures sorted by suggested severity with the failing step and error, ' +
        'flaky and skipped tests, and (with a baseline report) what changed since the previous run.',
      inputSchema: {
        reportPath,
        outputPath: z
          .string()
          .min(1)
          .optional()
          .describe('Where to write the .html file (default: qa-summary.html next to the report)'),
        baselineReportPath: z.string().min(1).optional().describe('An earlier report, to add a "since the previous run" section'),
        title: z.string().min(1).max(120).optional().describe('Page title, e.g. "Nightly regression, build 2026.11.3"'),
      },
    },
    async ({ reportPath: path, outputPath, baselineReportPath, title }) => {
      try {
        const written = await writeRunSummary({ reportPath: path, outputPath, baselineReportPath, title, now: options.now?.() });
        return text(written.message);
      } catch (e) {
        if (e instanceof ReportError) return fail(e.message);
        throw e;
      }
    },
  );
}
