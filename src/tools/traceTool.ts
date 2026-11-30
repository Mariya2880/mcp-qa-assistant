import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { collectTests, loadReport, ReportError } from '../report/parse.js';
import { formatTrace, parseCriteria, traceCriteria } from '../report/trace.js';
import { fail, reportPath, text } from './reportTools.js';

export function registerTraceTool(server: McpServer): void {
  server.registerTool(
    'trace_acceptance_criteria',
    {
      title: 'Trace acceptance criteria to tests',
      description:
        'Maps acceptance criteria to the automated tests in a Playwright report and shows how each one did. ' +
        'Criteria written as "AC-1: …" are linked to tests tagged @AC-1 (or with AC-1 in an annotation). ' +
        'Tests that only share keywords are listed as possible matches, not counted as coverage. ' +
        'Criteria with no linked test are flagged as gaps.',
      inputSchema: {
        reportPath,
        criteria: z
          .array(z.string().min(3).max(500))
          .min(1)
          .max(50)
          .describe('One acceptance criterion per item, ideally with an ID, e.g. "AC-1: Totals include shipping"'),
      },
    },
    async ({ reportPath: path, criteria }) => {
      try {
        const tests = collectTests(await loadReport(path));
        return text(formatTrace(traceCriteria(parseCriteria(criteria), tests)));
      } catch (e) {
        if (e instanceof ReportError) return fail(e.message);
        throw e;
      }
    },
  );
}
