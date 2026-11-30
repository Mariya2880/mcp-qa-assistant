import { stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { collectTests, loadReport, ReportError } from '../report/parse.js';
import { compareRuns } from '../report/compare.js';
import { counts, renderRunSummary, verdictOf } from '../report/summary.js';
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
        const out = resolve(outputPath ?? join(dirname(path), 'qa-summary.html'));
        if (extname(out).toLowerCase() !== '.html') {
          return fail(`The output file must end in .html (got "${outputPath}"), so the tool can never overwrite another kind of file.`);
        }
        const folder = await stat(dirname(out)).catch(() => undefined);
        if (!folder?.isDirectory()) return fail(`The folder ${dirname(out)} does not exist.`);

        const report = await loadReport(path);
        const tests = collectTests(report);
        const comparison = baselineReportPath
          ? compareRuns(collectTests(await loadReport(baselineReportPath)), tests)
          : undefined;

        await writeFile(
          out,
          renderRunSummary({ tests, stats: report.stats, title, comparison, generatedAt: options.now?.() }),
          'utf8',
        );

        const c = counts(tests);
        return text(
          [
            `Wrote ${out}`,
            `${tests.length} tests: ${c.passed} passed, ${c.failed} failed, ${c.flaky} flaky, ${c.skipped} skipped.`,
            `Verdict: ${verdictOf(tests).text}`,
            comparison ? `Since the baseline: ${comparison.newFailures.length} new failures, ${comparison.fixed.length} fixed.` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        );
      } catch (e) {
        if (e instanceof ReportError) return fail(e.message);
        throw e;
      }
    },
  );
}
