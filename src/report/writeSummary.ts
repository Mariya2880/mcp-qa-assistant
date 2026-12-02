import { stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { collectTests, loadReport, ReportError } from './parse.js';
import { compareRuns } from './compare.js';
import { counts, renderRunSummary, verdictOf, type Verdict } from './summary.js';

export interface WriteSummaryOptions {
  reportPath: string;
  outputPath?: string;
  baselineReportPath?: string;
  title?: string;
  now?: Date;
}

export interface WrittenSummary {
  path: string;
  verdict: Verdict;
  /** Human-readable result, the same for the MCP tool and the command line. */
  message: string;
}

/**
 * Renders and writes the HTML summary. Shared by the export_run_summary tool and the `summary` CLI
 * command, so both apply the same safety rules: only .html files, and never create folders.
 */
export async function writeRunSummary(options: WriteSummaryOptions): Promise<WrittenSummary> {
  const { reportPath, outputPath, baselineReportPath, title, now } = options;
  const path = resolve(outputPath ?? join(dirname(reportPath), 'qa-summary.html'));
  if (extname(path).toLowerCase() !== '.html') {
    throw new ReportError(`The output file must end in .html (got "${outputPath}"), so it can never overwrite another kind of file.`);
  }
  const folder = await stat(dirname(path)).catch(() => undefined);
  if (!folder?.isDirectory()) throw new ReportError(`The folder ${dirname(path)} does not exist.`);

  const report = await loadReport(reportPath);
  const tests = collectTests(report);
  const comparison = baselineReportPath ? compareRuns(collectTests(await loadReport(baselineReportPath)), tests) : undefined;

  await writeFile(path, renderRunSummary({ tests, stats: report.stats, title, comparison, generatedAt: now }), 'utf8');

  const c = counts(tests);
  const verdict = verdictOf(tests);
  const message = [
    `Wrote ${path}`,
    `${tests.length} tests: ${c.passed} passed, ${c.failed} failed, ${c.flaky} flaky, ${c.skipped} skipped.`,
    `Verdict: ${verdict.text}`,
    comparison ? `Since the baseline: ${comparison.newFailures.length} new failures, ${comparison.fixed.length} fixed.` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return { path, verdict, message };
}
