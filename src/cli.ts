import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { collectTests, loadReport, ReportError } from './report/parse.js';
import { formatTrace, parseCriteria, traceCriteria } from './report/trace.js';
import { writeRunSummary } from './report/writeSummary.js';
import type { Verdict } from './report/summary.js';
import { SERVER_NAME, SERVER_VERSION } from './server.js';

/**
 * Command-line mode, for CI pipelines and people without an AI client. Same logic as the MCP tools,
 * but with exit codes, so a pipeline step can fail on a bad run or an untested requirement.
 *
 * Exit codes: 0 = OK, 1 = the check failed (gate), 2 = usage or input error.
 */

export const USAGE = `Usage:
  mcp-qa-assistant                         Start the MCP server on stdio (for AI clients)
  mcp-qa-assistant summary <report.json>   Write an HTML run summary
      --out <file.html>       Output file (default: qa-summary.html next to the report)
      --baseline <old.json>   Earlier report, adds "since the previous run"
      --title <text>          Page title
      --fail-on <level>       Exit 1 if the verdict is at least: block | warn (default: never)
  mcp-qa-assistant trace <report.json> --criteria <file.txt>
      Map acceptance criteria (one per line, "AC-1: ...") to tests tagged @AC-1.
      Exits 1 if a criterion's tests fail, or if it has no linked test.
      --allow-uncovered       Only fail on failing tests, not on criteria without tests
  mcp-qa-assistant help                    Show this help
  mcp-qa-assistant --version               Show the version`;

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
}

const defaultIo: CliIo = { out: (l) => console.log(l), err: (l) => console.error(l) };

const LEVEL_RANK: Record<Verdict['level'], number> = { pass: 0, warn: 1, block: 2 };

class UsageError extends Error {}

async function summaryCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      baseline: { type: 'string' },
      title: { type: 'string' },
      'fail-on': { type: 'string', default: 'never' },
    },
  });
  if (positionals.length !== 1) throw new UsageError('summary needs exactly one report file.');
  const failOn = values['fail-on'];
  if (!['never', 'warn', 'block'].includes(failOn)) throw new UsageError(`--fail-on must be never, warn or block (got "${failOn}").`);

  const written = await writeRunSummary({
    reportPath: positionals[0]!,
    outputPath: values.out,
    baselineReportPath: values.baseline,
    title: values.title,
  });
  io.out(written.message);

  if (failOn !== 'never' && LEVEL_RANK[written.verdict.level] >= LEVEL_RANK[failOn as 'warn' | 'block']) {
    io.err(`Failing because the verdict is "${written.verdict.level}" (--fail-on ${failOn}).`);
    return 1;
  }
  return 0;
}

async function traceCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { criteria: { type: 'string' }, 'allow-uncovered': { type: 'boolean', default: false } },
  });
  if (positionals.length !== 1) throw new UsageError('trace needs exactly one report file.');
  if (!values.criteria) throw new UsageError('trace needs --criteria <file>.');

  let lines: string[];
  try {
    lines = (await readFile(values.criteria, 'utf8')).split(/\r?\n/).filter((l) => !l.trimStart().startsWith('#'));
  } catch {
    throw new ReportError(`Could not read the criteria file ${values.criteria}.`);
  }
  const criteria = parseCriteria(lines);
  if (!criteria.length) throw new ReportError(`No acceptance criteria found in ${values.criteria}.`);

  const traces = traceCriteria(criteria, collectTests(await loadReport(positionals[0]!)));
  io.out(formatTrace(traces));

  const failing = traces.filter((t) => t.status === 'failing').map((t) => t.criterion.id);
  const uncovered = values['allow-uncovered'] ? [] : traces.filter((t) => t.status === 'uncovered').map((t) => t.criterion.id);
  if (failing.length || uncovered.length) {
    io.err(
      [failing.length ? `Failing: ${failing.join(', ')}.` : '', uncovered.length ? `No linked test: ${uncovered.join(', ')}.` : '']
        .filter(Boolean)
        .join(' '),
    );
    return 1;
  }
  return 0;
}

export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case 'summary':
        return await summaryCommand(rest, io);
      case 'trace':
        return await traceCommand(rest, io);
      case '--version':
      case '-v':
        io.out(`${SERVER_NAME} ${SERVER_VERSION}`);
        return 0;
      case 'help':
      case '--help':
      case '-h':
        io.out(USAGE);
        return 0;
      default:
        throw new UsageError(`Unknown command "${command}".`);
    }
  } catch (e) {
    if (e instanceof UsageError || (e instanceof TypeError && 'code' in e && String(e.code).startsWith('ERR_PARSE_ARGS'))) {
      io.err(`${e.message}\n\n${USAGE}`);
      return 2;
    }
    if (e instanceof ReportError) {
      io.err(e.message);
      return 2;
    }
    throw e;
  }
}
