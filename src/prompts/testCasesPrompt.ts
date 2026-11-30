import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/**
 * Builds the instructions for turning a user story into test cases.
 * The output format is fixed on purpose: every case names the acceptance criterion it covers, so the
 * cases can be automated with a matching @AC-n tag and checked later with trace_acceptance_criteria.
 */
export function buildTestCasePrompt(args: { story: string; acceptanceCriteria?: string; context?: string }): string {
  const sections = [
    'You are a senior QA engineer. Derive test cases for the user story below.',
    '',
    '## User story',
    args.story.trim(),
  ];
  if (args.acceptanceCriteria?.trim()) {
    sections.push('', '## Acceptance criteria', args.acceptanceCriteria.trim());
  }
  if (args.context?.trim()) {
    sections.push('', '## Product context', args.context.trim());
  }
  sections.push(
    '',
    '## How to derive the cases',
    '- Number the acceptance criteria AC-1, AC-2, … if they have no IDs yet, and keep those IDs.',
    '- Cover every criterion with at least one positive and one negative case.',
    '- Apply equivalence partitioning and boundary value analysis to every input or limit; use a decision table when several conditions combine.',
    '- Add cases for state changes, permissions or roles, error handling and data persistence where the story implies them.',
    '- Do not invent requirements. Anything ambiguous or missing goes under "Open questions" instead of into a test case.',
    '',
    '## Output',
    'A Markdown table with these columns, then the two lists below it:',
    '',
    '| ID | Covers | Title | Technique | Preconditions | Steps | Expected result | Priority | Automate? |',
    '',
    '- ID: TC-01, TC-02, …',
    '- Covers: the criterion ID(s), e.g. AC-2',
    '- Technique: positive, negative, boundary, equivalence class, decision table, state transition or exploratory',
    '- Priority: High (money, data loss, security or the main path), Medium or Low',
    '- Automate?: "Yes (UI)", "Yes (API)" or "No" with a short reason. Prefer API level when the UI adds nothing.',
    '',
    '**Open questions**: ambiguities to clarify with the product owner before testing.',
    '',
    '**Traceability**: for each test you would automate, the tag to put on it (e.g. `@AC-2`), so coverage can later be ' +
      'checked against a Playwright report with the trace_acceptance_criteria tool.',
  );
  return sections.join('\n');
}

export function registerTestCasesPrompt(server: McpServer): void {
  server.registerPrompt(
    'test_cases_from_story',
    {
      title: 'Test cases from a user story',
      description:
        'Turns a user story (and its acceptance criteria) into structured test cases using ISTQB test design ' +
        'techniques, with criterion IDs and automation tags for traceability.',
      argsSchema: {
        story: z.string().min(10).describe('The user story, e.g. "As a shopper I want to …"'),
        acceptanceCriteria: z.string().optional().describe('Acceptance criteria, one per line'),
        context: z.string().optional().describe('Anything else testers should know: platforms, roles, limits'),
      },
    },
    (args) => ({
      messages: [{ role: 'user', content: { type: 'text', text: buildTestCasePrompt(args) } }],
    }),
  );
}
