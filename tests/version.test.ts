import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SERVER_NAME, SERVER_VERSION } from '../src/server.js';
import { runCli } from '../src/cli.js';
import { connectClient, textOf } from './helpers.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

describe('version', () => {
  it('comes from package.json, the single source', () => {
    expect(SERVER_VERSION).toBe(pkg.version);
    expect(SERVER_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('is what MCP clients see when they connect', async () => {
    const client = await connectClient();
    expect(client.getServerVersion()).toMatchObject({ name: SERVER_NAME, version: pkg.version });
    expect(textOf(await client.callTool({ name: 'ping', arguments: {} }))).toBe(`pong (mcp-qa-assistant v${pkg.version})`);
  });

  it('is printed by the CLI with --version and -v', async () => {
    for (const flag of ['--version', '-v']) {
      const out: string[] = [];
      const code = await runCli([flag], { out: (l) => out.push(l), err: () => {} });
      expect({ code, out }).toEqual({ code: 0, out: [`mcp-qa-assistant ${pkg.version}`] });
    }
  });

  it('has a CHANGELOG entry', () => {
    const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
    expect(changelog).toContain(`## [${pkg.version}]`);
  });
});
