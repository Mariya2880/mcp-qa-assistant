import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli, USAGE } from '../src/cli.js';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

/** Runs the CLI with captured output instead of the console. */
async function run(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, { out: (l) => out.push(l), err: (l) => err.push(l) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'qa-cli-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('help and usage errors', () => {
  it('prints usage for help', async () => {
    expect(await run('help')).toEqual({ code: 0, out: USAGE, err: '' });
  });

  it('exits 2 with usage for an unknown command or a bad option', async () => {
    const unknown = await run('deploy');
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('Unknown command "deploy".');
    expect(unknown.err).toContain('Usage:');

    expect((await run('summary', fixture('report.json'), '--colour')).code).toBe(2);
    expect((await run('summary')).err).toContain('summary needs exactly one report file.');
  });
});

describe('summary', () => {
  it('writes the HTML file and exits 0 by default, even for a failing run', async () => {
    const out = join(dir, 'a.html');
    const result = await run('summary', fixture('report.json'), '--out', out, '--title', 'CI run');

    expect(result.code).toBe(0);
    expect(result.out).toContain(`Wrote ${out}`);
    expect(result.out).toContain('Verdict: 1 critical-path test failing');
    expect(await readFile(out, 'utf8')).toContain('<title>CI run</title>');
  });

  it('fails the build with --fail-on block when a critical-path test fails', async () => {
    const result = await run('summary', fixture('report.json'), '--out', join(dir, 'b.html'), '--fail-on', 'block');
    expect(result.code).toBe(1);
    expect(result.err).toBe('Failing because the verdict is "block" (--fail-on block).');
  });

  it('treats a flaky-only run as warn: passes --fail-on block, fails --fail-on warn', async () => {
    const args = ['summary', fixture('later.json'), '--out', join(dir, 'c.html')];
    expect((await run(...args, '--fail-on', 'block')).code).toBe(0);
    expect((await run(...args, '--fail-on', 'warn')).code).toBe(1);
  });

  it('passes a clean run at the strictest level', async () => {
    expect((await run('summary', fixture('passing.json'), '--out', join(dir, 'd.html'), '--fail-on', 'warn')).code).toBe(0);
  });

  it('rejects an unknown --fail-on level', async () => {
    const result = await run('summary', fixture('report.json'), '--fail-on', 'sometimes');
    expect(result.code).toBe(2);
    expect(result.err).toContain('--fail-on must be never, warn or block');
  });

  it('exits 2 with the reason for a bad report or a non-HTML output', async () => {
    expect(await run('summary', fixture('not-a-report.json'), '--out', join(dir, 'e.html'))).toMatchObject({ code: 2 });
    const notHtml = await run('summary', fixture('report.json'), '--out', join(dir, 'e.txt'));
    expect(notHtml.code).toBe(2);
    expect(notHtml.err).toContain('must end in .html');
  });
});

describe('trace', () => {
  const criteriaFile = async (name: string, content: string) => {
    const path = join(dir, name);
    await writeFile(path, content);
    return path;
  };

  it('passes when no criterion is failing or untested, and ignores comment lines', async () => {
    // AC-5's only test was skipped in this run: covered, not failing, so the gate passes.
    const criteria = await criteriaFile('ok.txt', '# health story\nAC-5: The API reports its health\n');
    const result = await run('trace', fixture('traced.json'), '--criteria', criteria);

    expect(result.out).toContain('Traceability for 1 acceptance criteria');
    expect(result).toMatchObject({ code: 0, err: '' });
  });

  it('treats a flaky linked test as failing', async () => {
    const criteria = await criteriaFile('flaky.txt', 'AC-2: Product details match the list\n');
    expect(await run('trace', fixture('traced.json'), '--criteria', criteria)).toMatchObject({ code: 1, err: 'Failing: AC-2.' });
  });

  it('fails and names failing and untested criteria', async () => {
    const criteria = await criteriaFile('mixed.txt', 'AC-1: Totals are correct\n\nAC-4: Invoices can be downloaded\n');
    const result = await run('trace', fixture('traced.json'), '--criteria', criteria);

    expect(result.code).toBe(1);
    expect(result.out).toMatch(/^Traceability for 2 acceptance criteria/);
    expect(result.err).toBe('Failing: AC-1. No linked test: AC-4.');
  });

  it('--allow-uncovered only fails on failing tests', async () => {
    const criteria = await criteriaFile('uncovered.txt', 'AC-4: Invoices can be downloaded\n');
    expect((await run('trace', fixture('traced.json'), '--criteria', criteria, '--allow-uncovered')).code).toBe(0);
    expect((await run('trace', fixture('traced.json'), '--criteria', criteria)).code).toBe(1);
  });

  it('exits 2 for a missing or empty criteria file', async () => {
    expect((await run('trace', fixture('traced.json'))).err).toContain('trace needs --criteria <file>.');
    expect((await run('trace', fixture('traced.json'), '--criteria', join(dir, 'nope.txt'))).err).toContain('Could not read the criteria file');
    const empty = await criteriaFile('empty.txt', '# nothing yet\n\n');
    expect(await run('trace', fixture('traced.json'), '--criteria', empty)).toMatchObject({ code: 2 });
  });
});
