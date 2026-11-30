import type { Outcome, TestCase } from './parse.js';

/**
 * Requirements traceability: which acceptance criteria are covered by automated tests, and how did
 * those tests do in this run?
 *
 * Two kinds of link, in order of trust:
 * 1. Explicit: the criterion has an ID ("AC-1: …") and a test carries it as a tag (`@AC-1`) or in an
 *    annotation. This is how teams keep traceability honest.
 * 2. Possible match: no explicit link, but the test's title and tags share enough meaningful words with
 *    the criterion. Shown as a suggestion to confirm, never counted as real coverage.
 */

export interface Criterion {
  id: string;
  text: string;
}

export interface TraceLink {
  test: TestCase;
  kind: 'linked' | 'possible';
  /** Words shared with the criterion (possible matches only). */
  sharedWords?: string[];
}

export type CoverageStatus = 'passing' | 'failing' | 'not-run' | 'uncovered';

export interface CriterionTrace {
  criterion: Criterion;
  status: CoverageStatus;
  links: TraceLink[];
}

const STOPWORDS = new Set(
  (
    'the a an and or but if then when while with without into onto from for of on in at to by as is are be ' +
    'been being was were can could should would will shall must may might has have had do does did not no ' +
    'this that these those it its their there they them he she we you your our user users customer customers ' +
    'given after before so such than via per each every all any some able also only same'
  ).split(' '),
);

/** Lower-case words of 3+ letters, minus filler, with a light plural/verb-ending strip. */
export function keywords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/@[\w-]+/g, ' ')
    .split(/[^a-z0-9äöüß]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map((w) => w.replace(/(ies)$/, 'y').replace(/(?<=[^s])s$/, '').replace(/(ing|ed)$/, ''))
    .filter((w) => w.length >= 3);
  return new Set(words);
}

const ID_PATTERN = /^\s*([A-Za-z][A-Za-z0-9]*-\d+)\s*[:.)\-–]\s*(.+)$/;

/** "AC-2: Totals include tax" → { id: "AC-2", text: "Totals include tax" }; no ID → "#1", "#2", … */
export function parseCriteria(lines: string[]): Criterion[] {
  return lines
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, i) => {
      const m = line.match(ID_PATTERN);
      return m ? { id: m[1]!.toUpperCase(), text: m[2]!.trim() } : { id: `#${i + 1}`, text: line };
    });
}

function hasExplicitLink(test: TestCase, id: string): boolean {
  if (id.startsWith('#')) return false;
  const needle = id.toLowerCase();
  return (
    test.tags.some((t) => t.replace(/^@/, '').toLowerCase() === needle) ||
    test.annotations.some((a) => (a.description ?? '').toLowerCase().split(/[^a-z0-9-]+/).includes(needle))
  );
}

function sharedWords(criterion: Set<string>, test: TestCase): string[] {
  const testWords = keywords([...test.titlePath, ...test.tags].join(' '));
  return [...criterion].filter((w) => testWords.has(w));
}

/** Enough overlap to be worth suggesting: half of the criterion's words, and at least two of them. */
const isPossibleMatch = (shared: number, total: number) => shared >= Math.min(2, total) && shared / total >= 0.5;

function statusOf(links: TraceLink[]): CoverageStatus {
  const linked = links.filter((l) => l.kind === 'linked').map((l) => l.test.outcome);
  if (!linked.length) return 'uncovered';
  if (linked.some((o: Outcome) => o === 'failed' || o === 'flaky')) return 'failing';
  if (linked.every((o) => o === 'skipped')) return 'not-run';
  return 'passing';
}

export function traceCriteria(criteria: Criterion[], tests: TestCase[]): CriterionTrace[] {
  return criteria.map((criterion) => {
    const words = keywords(criterion.text);
    const links: TraceLink[] = [];
    for (const test of tests) {
      if (hasExplicitLink(test, criterion.id)) {
        links.push({ test, kind: 'linked' });
        continue;
      }
      const shared = sharedWords(words, test);
      if (words.size && isPossibleMatch(shared.length, words.size)) {
        links.push({ test, kind: 'possible', sharedWords: shared });
      }
    }
    links.sort((a, b) => (a.kind === b.kind ? (b.sharedWords?.length ?? 0) - (a.sharedWords?.length ?? 0) : a.kind === 'linked' ? -1 : 1));
    return { criterion, status: statusOf(links), links };
  });
}

const OUTCOME_ICON: Record<Outcome, string> = { passed: '✓', failed: '✗', flaky: '~', skipped: '-' };
const STATUS_LABEL: Record<CoverageStatus, string> = {
  passing: 'covered, passing',
  failing: 'covered, FAILING or flaky',
  'not-run': 'covered, but skipped in this run',
  uncovered: 'NO linked test',
};

const testLabel = (t: TestCase) => `${t.file} › ${t.titlePath.join(' › ')} [${t.project}]`;

export function formatTrace(traces: CriterionTrace[], maxPossible = 3): string {
  const count = (s: CoverageStatus) => traces.filter((t) => t.status === s).length;
  const lines = [
    `Traceability for ${traces.length} acceptance criteria: ${count('passing')} passing, ${count('failing')} failing, ` +
      `${count('not-run')} not run, ${count('uncovered')} without a linked test.`,
  ];

  for (const { criterion, status, links } of traces) {
    lines.push('', `${criterion.id} ${criterion.text}`, `  Status: ${STATUS_LABEL[status]}`);
    for (const l of links.filter((x) => x.kind === 'linked')) {
      lines.push(`  ${OUTCOME_ICON[l.test.outcome]} linked: ${testLabel(l.test)} (${l.test.outcome})`);
    }
    const possible = links.filter((x) => x.kind === 'possible');
    for (const l of possible.slice(0, maxPossible)) {
      lines.push(`  ? possible match (shares: ${l.sharedWords!.join(', ')}): ${testLabel(l.test)} (${l.test.outcome})`);
    }
    if (possible.length > maxPossible) lines.push(`  … ${possible.length - maxPossible} more possible matches`);
    if (status === 'uncovered') {
      lines.push(
        possible.length
          ? `  → Confirm a possible match by tagging it @${criterion.id.startsWith('#') ? 'AC-n' : criterion.id}, or write a new test.`
          : '  → Candidate for a new test.',
      );
    }
  }

  lines.push('', 'Legend: ✓ passed  ✗ failed  ~ flaky  - skipped. Only explicit links (tag or annotation with the criterion ID) count as coverage.');
  return lines.join('\n');
}
