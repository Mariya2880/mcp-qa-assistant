import type { Report } from './types.js';
import type { Outcome, TestCase } from './parse.js';
import type { RunComparison } from './compare.js';
import { summariseError, suggestSeverity, type Severity } from './bugReport.js';

/**
 * A one-page, self-contained HTML summary of a test run for people who don't use an AI client:
 * product owners, developers on another team, a release meeting. No scripts and no external assets,
 * so it can be attached to a ticket, emailed or archived as a CI artifact and still render.
 */

export interface SummaryInput {
  tests: TestCase[];
  stats?: Report['stats'];
  title?: string;
  /** Results compared with an earlier run, when one is given. */
  comparison?: RunComparison;
  generatedAt?: Date;
}

/** Everything from the report is untrusted text: error messages can contain HTML. */
export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

export interface Verdict {
  level: 'pass' | 'warn' | 'block';
  text: string;
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export function counts(tests: TestCase[]): Record<Outcome, number> {
  const c: Record<Outcome, number> = { passed: 0, failed: 0, flaky: 0, skipped: 0 };
  for (const t of tests) c[t.outcome]++;
  return c;
}

/** The one line a release meeting needs: can we ship, and if not, why not. */
export function verdictOf(tests: TestCase[]): Verdict {
  const failed = tests.filter((t) => t.outcome === 'failed');
  const blocking = failed.filter((t) => SEVERITY_RANK[suggestSeverity(t).severity] <= SEVERITY_RANK.high);
  const flaky = tests.filter((t) => t.outcome === 'flaky').length;
  if (blocking.length) {
    return { level: 'block', text: `${blocking.length} critical-path test${blocking.length === 1 ? '' : 's'} failing (@smoke / @e2e / @security). Not release-ready.` };
  }
  if (failed.length) {
    return { level: 'warn', text: `${failed.length} test${failed.length === 1 ? '' : 's'} failing outside the critical path. Review before release.` };
  }
  if (flaky) {
    return { level: 'warn', text: `All tests passed, ${flaky} only on retry. Fix the flaky test${flaky === 1 ? '' : 's'} before trusting this run.` };
  }
  return { level: 'pass', text: 'All executed tests passed on the first attempt.' };
}

const name = (t: TestCase) => escapeHtml(t.titlePath.join(' › '));
const where = (t: TestCase) => `${escapeHtml(t.file)}${t.line ? `:${t.line}` : ''} · ${escapeHtml(t.project)}`;

function failureRows(tests: TestCase[]): string {
  return tests
    .map((t) => ({ t, sev: suggestSeverity(t).severity }))
    .sort((a, b) => SEVERITY_RANK[a.sev] - SEVERITY_RANK[b.sev])
    .map(
      ({ t, sev }) => `
      <tr>
        <td><span class="sev sev-${sev}">${sev}</span></td>
        <td><strong>${name(t)}</strong><div class="muted">${where(t)}</div></td>
        <td>${t.failedStep ? escapeHtml(t.failedStep) : '<span class="muted">n/a</span>'}</td>
        <td><code>${escapeHtml(summariseError(t.error) ?? 'no error message')}</code></td>
      </tr>`,
    )
    .join('');
}

function table(headers: string[], rows: string): string {
  return `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
}

function simpleList(tests: TestCase[], extra?: (t: TestCase) => string): string {
  return `<ul>${tests.map((t) => `<li><strong>${name(t)}</strong> <span class="muted">${where(t)}</span>${extra ? extra(t) : ''}</li>`).join('')}</ul>`;
}

const skipReason = (t: TestCase) => {
  const reason = t.annotations.find((a) => a.type === 'skip' || a.type === 'fixme')?.description;
  return reason ? ` · <em>${escapeHtml(reason)}</em>` : '';
};

function comparisonSection(c: RunComparison): string {
  const parts: string[] = [];
  const block = (title: string, tests: TestCase[], cls = '') =>
    tests.length ? `<h3 class="${cls}">${title} (${tests.length})</h3>${simpleList(tests)}` : '';
  parts.push(block('New failures', c.newFailures, 'bad'), block('Newly flaky', c.newlyFlaky, 'warn'), block('Fixed', c.fixed, 'good'));
  const body = parts.join('') || '<p>No changes in test outcomes compared with the earlier run.</p>';
  return `<section><h2>Since the previous run</h2>${body}</section>`;
}

export function renderRunSummary(input: SummaryInput): string {
  const { tests, stats, comparison } = input;
  const c = counts(tests);
  const executed = c.passed + c.failed + c.flaky;
  const passRate = executed ? Math.round(((c.passed + c.flaky) / executed) * 1000) / 10 : 0;
  const verdict = verdictOf(tests);
  const title = escapeHtml(input.title ?? 'Test run summary');
  const started = stats?.startTime ? new Date(stats.startTime) : undefined;
  const generated = (input.generatedAt ?? new Date()).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const projects = [...new Set(tests.map((t) => t.project))].sort();

  const failed = tests.filter((t) => t.outcome === 'failed');
  const flaky = tests.filter((t) => t.outcome === 'flaky');
  const skipped = tests.filter((t) => t.outcome === 'skipped');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { --ink:#1d2433; --muted:#5f6b7a; --line:#e3e7ee; --good:#1f7a4a; --warn:#9a6700; --bad:#b42318; --bg:#f7f8fa; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink); background: var(--bg); }
  main { max-width: 1040px; margin: 0 auto; padding: 32px 24px 48px; }
  h1 { font-size: 26px; margin: 0 0 4px; } h2 { font-size: 19px; margin: 32px 0 12px; } h3 { font-size: 16px; margin: 20px 0 8px; }
  .muted { color: var(--muted); font-size: 13px; }
  .verdict { margin: 20px 0; padding: 14px 18px; border-radius: 8px; font-weight: 600; border-left: 6px solid; background: #fff; }
  .verdict.pass { border-color: var(--good); } .verdict.warn { border-color: var(--warn); } .verdict.block { border-color: var(--bad); }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; }
  .kpi { background: #fff; border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px; }
  .kpi b { display: block; font-size: 24px; } .kpi span { color: var(--muted); font-size: 13px; }
  table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  th, td { text-align: left; vertical-align: top; padding: 10px 12px; border-bottom: 1px solid var(--line); }
  th { background: #eef1f5; font-size: 13px; } tr:last-child td { border-bottom: 0; }
  code { font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; }
  .sev { display: inline-block; padding: 2px 8px; border-radius: 99px; font-size: 12px; font-weight: 600; color: #fff; text-transform: uppercase; }
  .sev-critical, .sev-high { background: var(--bad); } .sev-medium { background: var(--warn); } .sev-low { background: var(--muted); }
  ul { background: #fff; border: 1px solid var(--line); border-radius: 8px; margin: 0; padding: 10px 12px 10px 32px; }
  li { margin: 4px 0; } .good { color: var(--good); } .warn { color: var(--warn); } .bad { color: var(--bad); }
  footer { margin-top: 40px; } @media print { body { background: #fff; } main { padding: 0; } }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <div class="muted">${started ? `Run started ${escapeHtml(started.toISOString().replace('T', ' ').slice(0, 16))} UTC · ` : ''}${stats ? `Duration ${formatDuration(stats.duration)} · ` : ''}Projects: ${escapeHtml(projects.join(', ') || 'none')}</div>

  <div class="verdict ${verdict.level}" role="status">${escapeHtml(verdict.text)}</div>

  <div class="kpis">
    <div class="kpi"><b>${tests.length}</b><span>tests</span></div>
    <div class="kpi"><b class="good">${c.passed}</b><span>passed</span></div>
    <div class="kpi"><b class="bad">${c.failed}</b><span>failed</span></div>
    <div class="kpi"><b class="warn">${c.flaky}</b><span>flaky (passed on retry)</span></div>
    <div class="kpi"><b>${c.skipped}</b><span>skipped</span></div>
    <div class="kpi"><b>${passRate}%</b><span>pass rate of executed tests</span></div>
  </div>

  ${comparison ? comparisonSection(comparison) : ''}

  <section>
    <h2>Failures (${failed.length})</h2>
    ${failed.length ? table(['Severity', 'Test', 'Failing step', 'Error'], failureRows(failed)) : '<p>No failing tests.</p>'}
    ${failed.length ? '<p class="muted">Severity is a suggestion based on test tags and outcome; confirm before filing.</p>' : ''}
  </section>

  ${flaky.length ? `<section><h2>Flaky (${flaky.length})</h2><p class="muted">Failed at least once, then passed on retry. Not a confirmed defect, but not trustworthy either.</p>${simpleList(flaky, (t) => ` · ${t.attempts} attempts`)}</section>` : ''}

  ${skipped.length ? `<section><h2>Skipped (${skipped.length})</h2>${simpleList(skipped, skipReason)}</section>` : ''}

  <footer class="muted">Generated ${generated} by mcp-qa-assistant from a Playwright JSON report.</footer>
</main>
</body>
</html>
`;
}
