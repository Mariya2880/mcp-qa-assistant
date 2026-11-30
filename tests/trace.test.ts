import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { collectTests, loadReport } from '../src/report/parse.js';
import { formatTrace, keywords, parseCriteria, traceCriteria } from '../src/report/trace.js';
import { buildTestCasePrompt } from '../src/prompts/testCasesPrompt.js';
import { connectClient, textOf } from './helpers.js';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const tracedTests = async () => collectTests(await loadReport(fixture('traced.json')));

describe('parseCriteria', () => {
  it('reads IDs in common formats and numbers the rest', () => {
    expect(parseCriteria(['AC-1: Totals are correct', 'ac-2. Cart keeps items', 'story-7) Something', '', 'No id here'])).toEqual([
      { id: 'AC-1', text: 'Totals are correct' },
      { id: 'AC-2', text: 'Cart keeps items' },
      { id: 'STORY-7', text: 'Something' },
      { id: '#4', text: 'No id here' },
    ]);
  });
});

describe('keywords', () => {
  it('drops filler words and tags, and normalises plurals and verb endings', () => {
    expect([...keywords('The customer adds items to the cart @smoke')]).toEqual(['add', 'item', 'cart']);
    expect([...keywords('Totals and categories')]).toEqual(['total', 'category']);
  });
});

describe('traceCriteria', () => {
  it('links a criterion to the test tagged with its ID', async () => {
    const [trace] = traceCriteria(parseCriteria(['AC-1: Several items can be bought with correct totals']), await tracedTests());
    expect(trace!.status).toBe('failing');
    expect(trace!.links[0]).toMatchObject({ kind: 'linked' });
    expect(trace!.links[0]!.test.titlePath.at(-1)).toMatch(/correct totals/);
  });

  it('also links through annotations, and reports a flaky linked test as failing', async () => {
    const [ac2, ac3] = traceCriteria(parseCriteria(['AC-2: Product details match the list', 'AC-3: Added items show in the cart']), await tracedTests());
    expect(ac2!.links.filter((l) => l.kind === 'linked')).toHaveLength(2);
    expect(ac2!.status).toBe('failing'); // one of its two tests is flaky
    expect(ac3!.links.map((l) => l.kind)).toEqual(['linked']);
    expect(ac3!.status).toBe('failing');
  });

  it('marks a criterion whose only test was skipped as not run', async () => {
    const [trace] = traceCriteria(parseCriteria(['AC-5: The API reports its health']), await tracedTests());
    expect(trace!.status).toBe('not-run');
  });

  it('suggests keyword matches without counting them as coverage', async () => {
    const [trace] = traceCriteria(parseCriteria(['AC-9: A customer can buy several items']), await tracedTests());
    expect(trace!.status).toBe('uncovered');
    expect(trace!.links[0]).toMatchObject({ kind: 'possible', sharedWords: ['buy', 'several', 'item'] });
  });

  it('finds nothing for an unrelated criterion', async () => {
    const [trace] = traceCriteria(parseCriteria(['AC-4: Invoices can be downloaded as PDF']), await tracedTests());
    expect(trace).toMatchObject({ status: 'uncovered', links: [] });
  });

  it('does not treat a criterion without an ID as linked', async () => {
    const [trace] = traceCriteria(parseCriteria(['Product details match the list']), await tracedTests());
    expect(trace!.links.every((l) => l.kind === 'possible')).toBe(true);
  });
});

describe('formatTrace', () => {
  it('summarises the run and points out what to do with gaps', async () => {
    const out = formatTrace(
      traceCriteria(parseCriteria(['AC-1: Totals are correct', 'AC-9: A customer can buy several items', 'AC-4: Invoices as PDF']), await tracedTests()),
    );
    expect(out).toContain('Traceability for 3 acceptance criteria: 0 passing, 1 failing, 0 not run, 2 without a linked test.');
    expect(out).toContain('  Status: covered, FAILING');
    expect(out).toContain('  ✗ linked: ui/checkout.spec.ts › End-to-end purchase › a customer can buy several items with correct totals [chromium] (failed)');
    expect(out).toContain('  ? possible match (shares: buy, several, item)');
    expect(out).toContain('  → Confirm a possible match by tagging it @AC-9, or write a new test.');
    expect(out).toContain('AC-4 Invoices as PDF\n  Status: NO linked test\n  → Candidate for a new test.');
  });
});

describe('trace_acceptance_criteria over MCP', () => {
  it('returns the traceability report', async () => {
    const client = await connectClient();
    const out = textOf(
      await client.callTool({
        name: 'trace_acceptance_criteria',
        arguments: { reportPath: fixture('traced.json'), criteria: ['AC-1: Totals are correct'] },
      }),
    );
    expect(out).toMatch(/^Traceability for 1 acceptance criteria: 0 passing, 1 failing/);
  });

  it('explains an unreadable report', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'trace_acceptance_criteria',
      arguments: { reportPath: fixture('not-a-report.json'), criteria: ['AC-1: anything'] },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Not a Playwright JSON report');
  });
});

describe('test_cases_from_story prompt', () => {
  it('includes the story, criteria and the fixed output format', () => {
    const text = buildTestCasePrompt({
      story: 'As a shopper I want to apply a discount code',
      acceptanceCriteria: 'AC-1: A valid code reduces the total',
    });
    expect(text).toContain('## User story\nAs a shopper I want to apply a discount code');
    expect(text).toContain('## Acceptance criteria\nAC-1: A valid code reduces the total');
    expect(text).toContain('| ID | Covers | Title | Technique | Preconditions | Steps | Expected result | Priority | Automate? |');
    expect(text).toContain('boundary value analysis');
    expect(text).not.toContain('## Product context');
  });

  it('is listed and served over MCP', async () => {
    const client = await connectClient();
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toContain('test_cases_from_story');
    expect(prompts.find((p) => p.name === 'test_cases_from_story')!.arguments!.map((a) => [a.name, a.required])).toEqual([
      ['story', true],
      ['acceptanceCriteria', false],
      ['context', false],
    ]);

    const result = await client.getPrompt({
      name: 'test_cases_from_story',
      arguments: { story: 'As an admin I want to lock a user account', context: 'Roles: admin, viewer' },
    });
    expect(result.messages).toHaveLength(1);
    const content = result.messages[0]!.content;
    expect(content.type).toBe('text');
    expect(content.type === 'text' && content.text).toContain('## Product context\nRoles: admin, viewer');
  });
});
