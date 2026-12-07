// Turns Vitest's coverage/coverage-summary.json into a Markdown table for the GitHub Actions job summary.
// Usage: node scripts/coverage-summary.mjs >> "$GITHUB_STEP_SUMMARY"
import { readFileSync } from 'node:fs';

const { total } = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'));
const rows = ['statements', 'branches', 'functions', 'lines'].map((metric) => {
  const { pct, covered, total: all } = total[metric];
  return `| ${metric[0].toUpperCase()}${metric.slice(1)} | ${pct}% | ${covered} / ${all} |`;
});

console.log(['### Test coverage', '', '| Metric | Coverage | Covered |', '|---|---|---|', ...rows].join('\n'));
