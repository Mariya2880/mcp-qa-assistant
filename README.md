# mcp-qa-assistant

[![CI](https://github.com/Mariya2880/mcp-qa-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/Mariya2880/mcp-qa-assistant/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![MCP](https://img.shields.io/badge/Model_Context_Protocol-server-6E56CF)
[![Release](https://img.shields.io/github/v/release/Mariya2880/mcp-qa-assistant)](https://github.com/Mariya2880/mcp-qa-assistant/releases)

An **MCP (Model Context Protocol) server** that gives AI assistants such as Claude practical QA tools for triaging test runs. It reads a Playwright JSON report, lists what failed or flaked, explains a single failure down to the failing step, drafts a bug report that is ready to review, can file it as a GitHub or Jira issue (after a preview), and exports a one-page HTML summary for people who don't use an AI client. It also works before the code exists: it turns user stories into test cases and traces acceptance criteria to the tests that cover them.

Current version: **1.0.0**. What changed in each release is in [CHANGELOG.md](CHANGELOG.md).

**Why:** triaging a red CI run means opening the report, finding the failures, reading errors and digging out traces. This server gives an assistant structured access to the same information, so you can ask *"what broke in last night's run, and draft the bug for the checkout failure"* and get an answer based on the actual report.

## Tools

| Tool | Input | What it returns |
| --- | --- | --- |
| `list_failures` | `reportPath`, `includeFlaky?` | Run summary plus every failed and flaky test, with an id and the key error (`expected X, received Y` for assertions) |
| `get_failure_details` | `reportPath`, `test` (id or title fragment) | Full error, the failing step path, all steps, annotations, trace and screenshot paths |
| `draft_bug_report` | `reportPath`, `test`, `environment?`, `severity?` | Markdown bug report: title, suggested severity **with its reason**, frequency, environment, steps (failing step marked), expected vs actual, evidence, reproduce command |
| `compare_runs` | `baselineReportPath`, `currentReportPath` | What changed between two runs: **new failures** first, then newly flaky, still failing, fixed, added and removed tests |
| `flaky_history` | `reportPaths` (2+, oldest first), `top?` | Ranks tests that flaked or failed in some runs but passed in others, with a per-run timeline; tests failing every time are listed separately |
| `export_bug_to_github` | `reportPath`, `test`, `repo`, `labels?`, `dryRun?` (default `true`) | Turns the drafted bug into a GitHub issue labelled `bug` + `severity:…`. **Dry run by default**; creates the issue only with `dryRun: false` and a `GITHUB_TOKEN` |
| `export_bug_to_jira` | `reportPath`, `test`, `projectKey`, `issueType?` (default `Bug`), `labels?`, `attachEvidence?` (default `true`), `dryRun?` (default `true`) | Turns the drafted bug into a Jira issue labelled `bug` + `severity-…`, with the description converted to Atlassian Document Format, and uploads the test's screenshot, trace and video as attachments. **Dry run by default**; creates the issue only with `dryRun: false` and Jira credentials |
| `trace_acceptance_criteria` | `reportPath`, `criteria` (one per item, e.g. `AC-1: …`) | Requirements traceability: links each criterion to tests tagged `@AC-1` (or with the ID in an annotation), shows how they did in this run, lists keyword-based **possible** matches separately, and flags criteria with no test |
| `export_run_summary` | `reportPath`, `outputPath?`, `baselineReportPath?`, `title?` | Writes a self-contained HTML page: release verdict, counts and pass rate, failures sorted by suggested severity (with failing step and error), flaky and skipped tests, and what changed since a baseline run |
| `ping` | none | Health check |

## Prompts

MCP prompts are reusable, parameterised instructions the AI client can offer as a command (in Claude Desktop, under the **+** menu).

| Prompt | Arguments | What it produces |
|---|---|---|
| `test_cases_from_story` | `story`, `acceptanceCriteria?`, `context?` | Test cases from a user story, derived with equivalence partitioning, boundary values and decision tables: a table with ID, the criterion it covers, technique, steps, expected result, priority and whether to automate (UI or API), plus open questions for the product owner and the `@AC-n` tag for each automated test |

### Example: `list_failures`
Output from the real server on [`examples/sample-report.json`](examples/sample-report.json):

```text
Report: 4 tests: 1 passed, 1 failed, 1 flaky, 1 skipped.

- [FAILED] End-to-end purchase › a customer can buy several items with correct totals (chromium, 2 attempts)
  id: ui/checkout.spec.ts:62 › End-to-end purchase › a customer can buy several items with correct totals [chromium]
  error: expected 3.84, received 3.83
- [FLAKY] Product details page › add to cart on the details page is reflected back on the products page (chromium, 2 attempts)
  id: ui/products.spec.ts:101 › Product details page › add to cart on the details page is reflected back on the products page [chromium]
  error: Error: strict mode violation: getByRole('button', { name: 'Add to cart' }) resolved to 6 elements
```

### Example: `compare_runs`
Comparing [`examples/sample-baseline.json`](examples/sample-baseline.json) (an earlier run) with the report above:

```text
Compared 5 baseline tests with 4 current tests.
⚠️ 1 new failure since the baseline: start with these.

## New failures (1)
- End-to-end purchase › a customer can buy several items with correct totals (chromium)
  error: expected 3.84, received 3.83

## Newly flaky (1)
- Product details page › add to cart on the details page is reflected back on the products page (chromium)
  error: Error: strict mode violation: getByRole('button', { name: 'Add to cart' }) resolved to 6 elements

## Fixed (1)
- Product details page › shows the same name and price as the product clicked in the list (chromium)

## Removed tests (1)
- deleted booking returns 404 (api)
```

### Example: `flaky_history`
Three runs, oldest first (`sample-baseline.json`, `sample-report.json`, `sample-later.json`):

```text
Analysed 3 runs. Timeline is oldest → newest (✓ passed, ~ flaky, ✗ failed, - not run).

## Unstable tests (3)
- Product details page › add to cart on the details page is reflected back on the products page (chromium)
  ✓ ~ ~  ·  unstable in 2/3 runs (67%): 2 flaky, 0 failed
- End-to-end purchase › a customer can buy several items with correct totals (chromium)
  ✓ ✗ ✓  ·  unstable in 1/3 runs (33%): 0 flaky, 1 failed
- Product details page › shows the same name and price as the product clicked in the list (chromium)
  ✗ ✓ ✓  ·  unstable in 1/3 runs (33%): 0 flaky, 1 failed
```

### Example: `draft_bug_report` (excerpt)

```markdown
# [End-to-end purchase] a customer can buy several items with correct totals: 3.83

**Severity:** high: A @smoke/@e2e test failed consistently: a critical user path is affected.
**Frequency:** Consistent: failed on all 2 attempts.

## Steps to reproduce
1. log in and pick products after sorting by price
2. review the cart
3. enter customer details
4. verify the price summary is calculated correctly ← **fails here**

## Expected result
A customer can buy several items with correct totals.
Assertion expected: `3.84`

## Actual result
Assertion received: `3.83`
```

### Example: `trace_acceptance_criteria`

```text
Traceability for 5 acceptance criteria: 1 passing, 2 failing, 0 not run, 2 without a linked test.

AC-1 A customer can buy several items with correct totals
  Status: covered, FAILING or flaky
  ✗ linked: ui/checkout.spec.ts › End-to-end purchase › a customer can buy several items with correct totals [chromium] (failed)

AC-2 The details page shows the same name and price as the list
  Status: covered, passing
  ✓ linked: ui/products.spec.ts › Product details page › shows the same name and price as the product clicked in the list [chromium] (passed)

AC-3 Adding to cart on the details page updates the products page
  Status: covered, FAILING or flaky
  ~ linked: ui/products.spec.ts › Product details page › add to cart on the details page is reflected back on the products page [chromium] (flaky)
  ? possible match (shares: detail, page, product): ui/products.spec.ts › Product details page › shows the same name and price as the product clicked in the list [chromium] (passed)

AC-4 The cart badge shows the number of items in the cart
  Status: NO linked test
  → Candidate for a new test.
…
```

### Example: `export_run_summary`

![HTML run summary: release verdict, counts, changes since the previous run, failures by severity, flaky and skipped tests](docs/run-summary.png)

### Example: `export_bug_to_github` (dry run, the default)

```text
DRY RUN: nothing was created. This issue would be opened in my-org/web-shop:

Title: [End-to-end purchase] a customer can buy several items with correct totals: 3.83
Labels: bug, severity:high, checkout

**Severity:** high: A @smoke/@e2e test failed consistently: a critical user path is affected.
…
To create it, call again with dryRun: false (requires GITHUB_TOKEN).
```

### Example: `export_bug_to_jira` (dry run, the default)

```text
DRY RUN: nothing was created. This issue would be created in Jira project SHOP:

Summary: [End-to-end purchase] a customer can buy several items with correct totals: 3.83
Issue type: Bug
Labels: bug, severity-high, checkout
Attachments:
- screenshot: test-failed-1.png (48 KB)
- trace: trace.zip (1.2 MB)

Description (sent to Jira as Atlassian Document Format):

**Severity:** high: A @smoke/@e2e test failed consistently: a critical user path is affected.
…
To create it, call again with dryRun: false (requires JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN).
```

After `dryRun: false`:

```text
Created SHOP-42 in Jira project SHOP: https://your-team.atlassian.net/browse/SHOP-42
Attached 2 files: test-failed-1.png, trace.zip
```

The developer can open the trace straight from the ticket at [trace.playwright.dev](https://trace.playwright.dev) without re-running anything.

## Getting started

```bash
git clone https://github.com/Mariya2880/mcp-qa-assistant.git
cd mcp-qa-assistant
npm ci          # installs dependencies and builds dist/ (prepare script)
```

**Without cloning**, `npx` can install it straight from GitHub, depending on your npm version (`npm --version`):

| npm | Command |
|---|---|
| 11 | `npx -y github:Mariya2880/mcp-qa-assistant#v1.0.0 --version` |
| 12 | `npx -y --allow-git=all github:Mariya2880/mcp-qa-assistant#v1.0.0 --version` (npm 12 blocks installs from git unless you opt in) |
| 10 | Not supported: an npm 10 bug breaks git packages that need a build step (`GitFetcher requires an Arborist constructor`). Use the clone above, or `npm install -g npm@11`. |

The examples below use the clone; with `npx`, replace `node /ABSOLUTE/PATH/TO/mcp-qa-assistant/dist/index.js` by the `npx` command for your npm version.

Generate a report in any Playwright project:

```bash
npx playwright test --reporter=json > report.json
```

### Use with Claude Desktop
Add the server to `claude_desktop_config.json` (**Settings → Developer → Edit Config**) and restart Claude Desktop:

```json
{
  "mcpServers": {
    "qa-assistant": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/mcp-qa-assistant/dist/index.js"]
    }
  }
}
```

A copy is in [`examples/claude_desktop_config.json`](examples/claude_desktop_config.json). With npm 11 you can skip the clone: `"command": "npx"`, `"args": ["-y", "github:Mariya2880/mcp-qa-assistant#v1.0.0"]`.

### Creating GitHub issues (optional)
`export_bug_to_github` previews by default and needs no setup. To let it actually create issues, create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens) limited to the target repository with **Issues: Read and write**, and pass it to the server as an environment variable:

```json
{
  "mcpServers": {
    "qa-assistant": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/mcp-qa-assistant/dist/index.js"],
      "env": { "GITHUB_TOKEN": "github_pat_..." }
    }
  }
}
```

Never commit a token to a repository. The server reads it from the environment at call time, so it never appears in tool arguments or responses.

### Creating Jira issues (optional)
`export_bug_to_jira` also previews by default. To let it create issues in Jira Cloud, create an [API token](https://id.atlassian.com/manage-profile/security/api-tokens) for an account that may create issues in the project, and add three variables to the same `env` block:

```json
"env": {
  "JIRA_BASE_URL": "https://your-team.atlassian.net",
  "JIRA_EMAIL": "you@example.com",
  "JIRA_API_TOKEN": "..."
}
```

If your project calls bugs something else (for example "Defect"), pass `issueType`. Evidence paths in the report are resolved relative to the report file, so run the server against the report inside your Playwright project (where `test-results/` lives). Set `attachEvidence: false` to skip uploads. Severity is sent as a `severity-…` label rather than the Priority field, because Priority is often not on a project's create screen and would make the request fail.

### Use with Claude Code

```bash
claude mcp add --transport stdio qa-assistant -- node /ABSOLUTE/PATH/TO/mcp-qa-assistant/dist/index.js
```

### Try it without an AI client
The MCP Inspector lets you call each tool by hand:

```bash
npx @modelcontextprotocol/inspector node dist/index.js
```

Then call `list_failures` with `reportPath` set to the absolute path of any Playwright JSON report, for example this repo's `examples/sample-report.json`.

### Use in CI (command line)

The same features run without an AI client. With arguments, the server becomes a command-line tool with exit codes, so a pipeline step can **gate a release** or **enforce requirement coverage**:

```bash
node dist/index.js summary report.json --out qa-summary.html --fail-on block   # exit 1 if a @smoke/@e2e/@security test failed
node dist/index.js trace report.json --criteria acceptance-criteria.txt        # exit 1 if a criterion is failing or untested
node dist/index.js help
node dist/index.js --version
```

| Exit code | Meaning |
|---|---|
| 0 | OK |
| 1 | The gate failed (verdict too severe, or a criterion failing or without a test) |
| 2 | Usage or input error (bad option, unreadable report or criteria file) |

`--fail-on` accepts `block` (critical-path failures) or `warn` (any failure, or tests that only passed on retry); the default is `never`. `trace --allow-uncovered` fails only on failing tests, useful while coverage is still being built up. The criteria file holds one criterion per line (`AC-1: …`); lines starting with `#` are ignored.

A GitHub Actions step in a Playwright project:

```yaml
- run: npx playwright test --reporter=json > report.json || true   # let the gate decide
- run: |
    git clone --depth 1 --branch v1.0.0 https://github.com/Mariya2880/mcp-qa-assistant "$RUNNER_TEMP/qa"
    npm ci --prefix "$RUNNER_TEMP/qa"   # also builds dist/
    node "$RUNNER_TEMP/qa/dist/index.js" summary report.json --out qa-summary.html --fail-on block
- uses: actions/upload-artifact@v4
  if: ${{ !cancelled() }}
  with:
    name: qa-summary
    path: qa-summary.html
```

This repository's own CI runs these commands against the sample report on every PR, packs the package and installs that file outside the repo to prove the install works, and publishes the result as the `sample-qa-summary` artifact.

### Example prompts
- *"Read `./report.json` and tell me what failed and what is flaky."*
- *"Show me the details of the checkout failure. Which step failed?"*
- *"Draft a bug report for it. The environment is staging, build 2026.11.3."*
- *"Compare `./yesterday.json` with `./report.json`. What broke since yesterday?"*
- *"Here are this week's nightly reports. Which tests are the least reliable?"*
- *"Preview a GitHub issue for the checkout failure in `my-org/web-shop`. If it looks right, create it."*
- *"File the same bug in Jira project SHOP, but show me the preview first."*
- *"Make an HTML summary of last night's run for the release meeting, compared with yesterday's."*
- *"Use test_cases_from_story for this story: As a shopper I want to apply a discount code at checkout."*
- *"Here are the acceptance criteria for the checkout story. Which ones have no automated test in `./report.json`?"*

## Design decisions

- **Validated but tolerant input.** Reports are parsed with Zod; unknown fields are allowed so newer Playwright versions keep working. A file that isn't a report gets a message explaining how to generate one.
- **Flaky ≠ failed.** A flaky test is explained by its *first* failure (why it flaked); a failed test by its *last* attempt. Flaky tests get a low severity suggestion, because a pass on retry points to test instability rather than a confirmed defect.
- **Failing step path.** Reported from the business step down to the assertion (`verify the price summary › expect.toBe`), and taken from the latest attempt that recorded steps.
- **Severity is a suggestion with a reason.** It's derived from test tags (`@smoke`, `@e2e`, `@security`) and outcome, always explained, and can be overridden.
- **Errors are tool results, not crashes.** Bad paths, ambiguous test names and passing tests come back as `isError: true` with guidance, so the assistant can recover.
- **Comparisons match tests by file, title and project**, not line number, so editing a spec file doesn't make every test look new. Tests skipped in either run are left out, because a skip says nothing about a change in behaviour.
- **Unstable ≠ broken.** `flaky_history` only ranks tests that both passed and misbehaved across runs; a test failing every time is a consistent failure, reported separately, not flakiness.
- **The tool drafts, a human decides.** Every bug report ends with "Review before filing", and both export tools are **dry runs unless explicitly told otherwise**. A tool that writes to another system should never do so by surprise.
- **Secrets stay out of the conversation.** The GitHub token and Jira credentials come from the environment, never from tool arguments. API errors are translated into plain-language causes; for a Jira 400, the field-level reason Jira gives (such as an unknown issue type) is passed on, because it usually names the exact fix.
- **One bug, two trackers.** Both exports start from the same drafted report. For Jira, a small converter turns that Markdown into Atlassian Document Format (headings, lists, code blocks, bold/code/italic), so the issue keeps its structure instead of arriving as raw text.
- **Evidence travels with the bug.** The Jira export uploads the screenshot, trace and video from every failing attempt (traces are often only recorded on retry). Missing, inline or oversized files (over Jira's default 10 MB) are listed as "not attached" with the reason, never dropped silently. The issue is created first; if the upload then fails, the result says so and keeps the issue, rather than reporting an error for something that half-succeeded. GitHub's issues API has no file upload, so GitHub issues list the evidence paths instead.
- **Traceability you can trust.** Only an explicit link (the criterion ID as a tag or annotation) counts as coverage. Keyword overlap is shown as a *possible* match to confirm, because "the test title mentions the cart" is not the same as "the cart rule is tested". A linked test that is flaky counts as failing coverage: a criterion that only sometimes passes is not met.
- **A summary anyone can open.** `export_run_summary` writes one HTML file with inline CSS and no scripts or external assets, so it can be attached to a ticket, emailed or kept as a CI artifact and still render. Everything taken from the report is HTML-escaped, because error messages can contain markup. It only ever writes `.html` files and never creates folders.
- **One codebase, two front doors.** Started without arguments it is an MCP server; with arguments it is a CLI. Both call the same functions, so the summary an AI writes and the one CI writes are identical. Exit codes separate "the check failed" (1) from "the command was wrong" (2), so a pipeline never mistakes a typo for a failed release.
- **A verdict, not just numbers.** The page opens with one line a release meeting can act on: a failing `@smoke`/`@e2e`/`@security` test means "not release-ready"; other failures or flaky tests mean "review first".
- **Prompt and tool work as a pair.** `test_cases_from_story` assigns `AC-n` IDs and recommends the `@AC-n` tag for every case to automate; `trace_acceptance_criteria` later checks exactly those tags against a real run. Test design and test results stay connected.

## Testing

142 Vitest tests. Tool tests connect a **real MCP client over an in-memory transport**, so they exercise the actual JSON-RPC surface and input schemas, not internal functions. They cover parsing, outcome mapping, step and error extraction, flaky handling, run comparison, flakiness history, GitHub and Jira export (with the APIs mocked, so tests never create real issues), Markdown-to-ADF conversion, requirements tracing (explicit vs possible links, status rules), the command-line mode (commands, options, exit codes for every gate), the HTML summary (verdict rules, HTML escaping, no external resources, file-writing safety), the test-case prompt (listed and served over MCP), evidence collection and upload (against real files in a temporary folder), bad input, schema validation and the full bug-report content.

| Script | Purpose |
| --- | --- |
| `npm test` | Run the test suite |
| `npm run test:coverage` | Tests with a coverage report (`coverage/index.html`) and minimum thresholds |
| `npm run lint` | ESLint |
| `npm run typecheck` | Strict TypeScript |
| `npm run build` | Compile to `dist/` |
| `npm run dev` | Run from TypeScript source |

**Coverage:** about 95% of statements and lines, 85% of branches. CI enforces minimums (90% statements, lines and functions, 80% branches), so a change that removes tests or adds untested code fails the build. Each run shows a coverage table in the job summary and uploads the full HTML report.

CI runs lint, typecheck, tests with coverage, build and a smoke test of the built CLI on every pull request (Node 22). **Dependabot** opens weekly update PRs for npm packages and GitHub Actions, grouped so tooling updates arrive as one PR, and each one goes through the same CI before it can be merged. Major updates that break the toolchain are held back with an explicit rule and a reason: TypeScript 7 is ignored until typescript-eslint supports it, after it was found to break `npm ci`.

## Project structure

```
src/
├── index.ts              # entry point: MCP server (no args) or CLI (with args)
├── cli.ts                # summary / trace commands with exit codes
├── server.ts             # creates the server and registers tools and prompts
├── report/
│   ├── types.ts          # Zod schema for Playwright's JSON report
│   ├── parse.ts          # flattens suites into test cases, finds tests
│   ├── bugReport.ts      # severity rules and bug-report drafting
│   ├── compare.ts        # matching and classifying tests across two runs
│   ├── history.ts        # per-test history and instability ranking
│   ├── trace.ts          # acceptance criteria → test traceability
│   └── summary.ts        # self-contained HTML run summary
├── integrations/         # GitHub and Jira clients, ADF converter, evidence files
├── prompts/              # MCP prompt definitions
└── tools/                # MCP tool definitions
tests/                    # Vitest, with report fixtures
examples/                 # sample reports and Claude Desktop config
docs/                     # images for this README
scripts/                  # small Node scripts used by CI
```

## Roadmap
- Export to Linear and Azure DevOps with the same dry-run-first design
- Publish the package so CI can run it with `npx` instead of a clone

Related project: **[playwright-ts-e2e-framework](https://github.com/Mariya2880/playwright-ts-e2e-framework)**, whose reports this server reads.

## Author

**Mariya Tony Konikkara**, QA Automation Engineer, Berlin · [LinkedIn](https://www.linkedin.com/in/mariya-tony-konikkara)
