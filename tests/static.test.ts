import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { installCorePath, pluginPath, repoRoot, servicePath, updateSubPath } from './helpers/mock-env.ts';

test('Static syntax, DOMParser <script> extraction & embedded script sync', () => {
  execFileSync('node', ['--check', pluginPath]);
  execFileSync('sh', ['-n', servicePath]);
  execFileSync('sh', ['-n', updateSubPath]);
  execFileSync('sh', ['-n', installCorePath]);
  execFileSync('node', [path.join(repoRoot, 'scripts', 'build.ts'), '--check']);

  const pluginJs = fs.readFileSync(pluginPath, 'utf8');
  const scriptMatch = pluginJs.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'mihomo-plugin.js must contain <script>...</script>');
  new Function(scriptMatch[1]);

  const svcB64 = pluginJs.match(/(?:var|const) SERVICE_SCRIPT_B64 = ["']([^"']+)["'];/)?.[1];
  const subB64 = pluginJs.match(/(?:var|const) UPDATE_SUB_SCRIPT_B64 = ["']([^"']+)["'];/)?.[1];
  const installB64 = pluginJs.match(/(?:var|const) INSTALL_CORE_SCRIPT_B64 = ["']([^"']+)["'];/)?.[1];
  assert.ok(svcB64 && subB64 && installB64, 'Embedded base64 scripts must exist');
  assert.equal(Buffer.from(svcB64, 'base64').toString('utf8'), fs.readFileSync(servicePath, 'utf8'));
  assert.equal(Buffer.from(subB64, 'base64').toString('utf8'), fs.readFileSync(updateSubPath, 'utf8'));
  assert.equal(Buffer.from(installB64, 'base64').toString('utf8'), fs.readFileSync(installCorePath, 'utf8'));
});
