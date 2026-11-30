import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectTests, loadReport, type TestCase } from '../src/report/parse.js';
import { compareRuns } from '../src/report/compare.js';
import { escapeHtml, formatDuration, renderRunSummary, verdictOf } from '../src/report/summary.js';
import { connectClient, textOf } from './helpers.js';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const testsOf = async (name: string) => collectTests(await loadReport(fixture(name)));

const makeTest = (overrides: Partial<TestCase>): TestCase => ({
  id: 'x',
  titlePath: ['Suite', 'test'],
  file: 'ui/a.spec.ts',
  project: 'chromium',
  tags: [],
  outcome: 'passed',
  attempts: 1,
  durationMs: 10,
  steps: [],
  attachments: [],
  annotations: [],
  ...overrides,
});

describe('helpers', () => {
  it('escapes every HTML special character', () => {
    expect(escapeHtml(`<img src=x onerror="a('b')">&`)).toBe('&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
  });

  it('formats durations for people', () => {
    expect(formatDuration(450)).toBe('450 ms');
    expect(formatDuration(18_000)).toBe('18 s');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
  });
});

describe('verdictOf', () => {
  it('blocks a release when a critical-path test fails', async () => {
    expect(verdictOf(await testsOf('report.json'))).toEqual({
      level: 'block',
      text: '1 critical-path test failing (@smoke / @e2e / @security). Not release-ready.',
    });
  });

  it('warns about a failure outside the critical path', () => {
    expect(verdictOf([makeTest({ outcome: 'failed', tags: ['@regression'] })]).level).toBe('warn');
  });

  it('warns when everything passed but some only on retry', async () => {
    expect(verdictOf(await testsOf('later.json'))).toEqual({
      level: 'warn',
      text: 'All tests passed, 1 only on retry. Fix the flaky test before trusting this run.',
    });
  });

  it('passes a clean run', async () => {
    expect(verdictOf(await testsOf('passing.json')).level).toBe('pass');
  });
});

describe('renderRunSummary', () => {
  it('renders counts, pass rate, failures, flaky and skipped tests', async () => {
    const report = await loadReport(fixture('report.json'));
    const html = renderRunSummary({ tests: collectTests(report), stats: report.stats, title: 'Nightly', generatedAt: new Date('2026-11-30T08:00:00Z') });

    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('<title>Nightly</title>');
    expect(html).toContain('<div class="kpi"><b>4</b><span>tests</span></div>');
    expect(html).toContain('<b class="bad">1</b><span>failed</span>');
    expect(html).toContain('<b>66.7%</b><span>pass rate of executed tests</span>'); // 2 of 3 executed
    expect(html).toContain('<span class="sev sev-high">high</span>');
    expect(html).toContain('<h2>Flaky (1)</h2>');
    expect(html).toContain('<em>API down for maintenance</em>');
    expect(html).toContain('Generated 2026-11-30 08:00 UTC');
  });

  it('is self-contained: no scripts and no external resources', async () => {
    const html = renderRunSummary({ tests: await testsOf('report.json') });
    expect(html).not.toMatch(/<script|<link|src="http|url\(http/i);
  });

  it('escapes test titles and error messages from the report', () => {
    const html = renderRunSummary({
      tests: [makeTest({ outcome: 'failed', titlePath: ['<b>Login</b>'], error: '<script>alert(1)</script>' })],
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;Login&lt;/b&gt;');
  });

  it('lists the most severe failures first', () => {
    const html = renderRunSummary({
      tests: [
        makeTest({ outcome: 'failed', titlePath: ['Minor'], tags: ['@regression'] }),
        makeTest({ outcome: 'failed', titlePath: ['Checkout'], tags: ['@smoke'] }),
      ],
    });
    expect(html.indexOf('Checkout')).toBeLessThan(html.indexOf('Minor'));
  });

  it('adds what changed since an earlier run', async () => {
    const comparison = compareRuns(await testsOf('baseline.json'), await testsOf('later.json'));
    const html = renderRunSummary({ tests: await testsOf('later.json'), comparison });
    expect(html).toContain('<h2>Since the previous run</h2>');
    expect(html).toContain('<h3 class="warn">Newly flaky (1)</h3>');
    expect(html).toContain('<h3 class="good">Fixed (1)</h3>');
    expect(html).not.toContain('New failures (');
  });

  it('says so when there are no failures', async () => {
    expect(renderRunSummary({ tests: await testsOf('passing.json') })).toContain('<p>No failing tests.</p>');
  });
});

describe('export_run_summary over MCP', () => {
  let dir: string;
  let reportCopy: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'qa-summary-'));
    reportCopy = join(dir, 'report.json');
    await writeFile(reportCopy, await readFile(fixture('report.json')));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes qa-summary.html next to the report by default', async () => {
    const client = await connectClient({ summary: { now: () => new Date('2026-11-30T08:00:00Z') } });
    const out = textOf(await client.callTool({ name: 'export_run_summary', arguments: { reportPath: reportCopy } }));

    expect(out).toBe(
      [
        `Wrote ${join(dir, 'qa-summary.html')}`,
        '4 tests: 1 passed, 1 failed, 1 flaky, 1 skipped.',
        'Verdict: 1 critical-path test failing (@smoke / @e2e / @security). Not release-ready.',
      ].join('\n'),
    );
    expect(await readFile(join(dir, 'qa-summary.html'), 'utf8')).toContain('Generated 2026-11-30 08:00 UTC');
  });

  it('accepts an output path, a title and a baseline', async () => {
    const client = await connectClient();
    const outputPath = join(dir, 'nightly.html');
    const out = textOf(
      await client.callTool({
        name: 'export_run_summary',
        arguments: { reportPath: fixture('later.json'), baselineReportPath: fixture('baseline.json'), outputPath, title: 'Nightly 18 Nov' },
      }),
    );
    expect(out).toContain('Since the baseline: 0 new failures, 1 fixed.');
    expect(await readFile(outputPath, 'utf8')).toContain('<title>Nightly 18 Nov</title>');
  });

  it('refuses to write anything that is not an .html file', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'export_run_summary',
      arguments: { reportPath: reportCopy, outputPath: join(dir, 'report.json') },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('must end in .html');
    expect(JSON.parse(await readFile(reportCopy, 'utf8'))).toHaveProperty('suites'); // untouched
  });

  it('reports a missing folder instead of creating it', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'export_run_summary',
      arguments: { reportPath: reportCopy, outputPath: join(dir, 'nope', 'summary.html') },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('does not exist');
  });

  it('explains an unreadable report', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'export_run_summary',
      arguments: { reportPath: fixture('not-a-report.json'), outputPath: join(dir, 'x.html') },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Not a Playwright JSON report');
  });
});
