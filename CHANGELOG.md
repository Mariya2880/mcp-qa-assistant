# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/): a new tool or option is a minor version, a changed or
removed tool input or output is a major version.

## [Unreleased]

### Added

- `prepare` script: `npm ci` in a clone also builds `dist/`, and npm builds the package when
  installing from git. With npm 11, `npx -y github:Mariya2880/mcp-qa-assistant` runs it without
  cloning (npm 12 needs `--allow-git=all`; npm 10 has a bug with git packages that need a build).
- CI packs the package and installs that file outside the repo as a smoke test, so a broken
  install (missing build, wrong file list) is caught before a release.

### Changed

- The package contains only what users need (`dist`, README, CHANGELOG, LICENSE).

### Fixed

- The first install smoke test ran `npx github:...`, which fails on npm 10 (the version Node 22
  ships) and turned CI red after #21. It now tests the packed package, which works with npm 10,
  11 and 12.

## [1.0.0] - 2026-12-18

First stable release: 10 MCP tools, 1 MCP prompt and a CLI for CI pipelines, built in 19 pull
requests between 18 November and 16 December 2026.

### Read and triage Playwright results
- `list_failures` and `get_failure_details`: read a Playwright JSON report; failing step, error
  without ANSI codes, attachments from every failed attempt, and flaky tests explained by their
  first failure (#1, #3).
- `compare_runs`: new failures, fixed tests and newly flaky tests between two runs, matched by
  file, title path and project (#4).
- `flaky_history`: ranks unstable tests across several reports, with a timeline per test (#5).

### Bug reports
- `draft_bug_report`: a structured bug report with expected vs actual, failing step, evidence and
  a suggested severity based on tags and outcome (#2).
- `export_bug_to_github`: files the drafted bug as a GitHub issue with `bug` and severity labels.
  Dry run by default; the token comes from the environment, never from tool arguments (#6).
- `export_bug_to_jira`: the same for Jira Cloud, with the description converted from Markdown to
  Atlassian Document Format. Dry run by default (#7).
- Jira issues get the test's screenshot, trace and video as attachments. A failed upload keeps
  the created issue and says why (#8).

### Test design and coverage
- `test_cases_from_story` (MCP prompt): test cases from a user story using equivalence
  partitioning, boundary values and decision tables, with an `@AC-n` tag per case (#9).
- `trace_acceptance_criteria`: links acceptance criteria to tests tagged `@AC-n` and reports
  coverage per criterion; keyword overlap is shown only as a possible match (#9).

### Reporting and CI
- `export_run_summary`: a self-contained HTML page with a release verdict, failures by severity,
  flaky and skipped tests, and changes since a baseline run (#10).
- CLI mode: `summary --fail-on block|warn` as a release gate and `trace` as a coverage gate,
  with exit codes 0 (OK), 1 (gate failed) and 2 (usage or input error) (#11).
- `--version` for the CLI. The version now comes from `package.json` only, so the server, the
  CLI and the package can no longer disagree.

### Quality and maintenance
- 142 Vitest tests; CI enforces coverage minimums (90% statements, lines and functions, 80%
  branches) and smoke-tests the built CLI on every pull request (#11, #12).
- Dependabot for npm packages and GitHub Actions, with tooling updates grouped (#12–#16, #19).
- Node 22 in CI (#12).

### Fixed
- TypeScript 7 broke `npm ci` because typescript-eslint does not support it yet. Reverted to
  TypeScript 6, and Dependabot now holds back TypeScript major updates with a documented
  reason (#17, #18).

[Unreleased]: https://github.com/Mariya2880/mcp-qa-assistant/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/Mariya2880/mcp-qa-assistant/releases/tag/v1.0.0
