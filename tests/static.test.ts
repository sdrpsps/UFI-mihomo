import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  installCorePath,
  loaderPath,
  manifestPath,
  pluginPath,
  repoRoot,
  servicePath,
  updatePluginPath,
  updateSubPath,
} from './helpers/mock-env.ts';

const sha256 = (content: string): string =>
  createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex');

test('Static syntax, DOMParser <script> extraction, manifest integrity & embedded script sync', () => {
  execFileSync('node', ['--check', pluginPath]);
  execFileSync('node', ['--check', loaderPath]);
  execFileSync('sh', ['-n', servicePath]);
  execFileSync('sh', ['-n', updateSubPath]);
  execFileSync('sh', ['-n', installCorePath]);
  execFileSync('sh', ['-n', updatePluginPath]);
  execFileSync('node', [path.join(repoRoot, 'scripts', 'build.ts'), '--check']);

  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { version: string };
  const pluginJs = fs.readFileSync(pluginPath, 'utf8');
  const loaderJs = fs.readFileSync(loaderPath, 'utf8');

  for (const [name, src] of [['mihomo-plugin-no-update.js', pluginJs], ['mihomo-plugin-auto-update.js', loaderJs]] as const) {
    const openCount = (src.match(/<script>/g) || []).length;
    const closeCount = (src.match(/<\/script>/g) || []).length;
    assert.equal(openCount, 1, `${name} must contain exactly one literal <script> tag`);
    assert.equal(closeCount, 1, `${name} must contain exactly one literal </script> tag`);
    const scriptMatch = src.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, `${name} must contain <script>...</script>`);
    new Function(scriptMatch[1]);
    assert.ok(src.includes(`// Version: v${pkg.version}`), `${name} header must declare Version: v${pkg.version}`);
  }

  const svcB64 = pluginJs.match(/(?:var|const) SERVICE_SCRIPT_B64 = ["']([^"']+)["'];/)?.[1];
  const subB64 = pluginJs.match(/(?:var|const) UPDATE_SUB_SCRIPT_B64 = ["']([^"']+)["'];/)?.[1];
  const installB64 = pluginJs.match(/(?:var|const) INSTALL_CORE_SCRIPT_B64 = ["']([^"']+)["'];/)?.[1];
  const updatePluginB64 = pluginJs.match(/(?:var|const) UPDATE_PLUGIN_SCRIPT_B64 = ["']([^"']+)["'];/)?.[1];
  assert.ok(svcB64 && subB64 && installB64 && updatePluginB64, 'All embedded base64 scripts must exist');
  assert.equal(Buffer.from(svcB64, 'base64').toString('utf8'), fs.readFileSync(servicePath, 'utf8'));
  assert.equal(Buffer.from(subB64, 'base64').toString('utf8'), fs.readFileSync(updateSubPath, 'utf8'));
  assert.equal(Buffer.from(installB64, 'base64').toString('utf8'), fs.readFileSync(installCorePath, 'utf8'));
  assert.equal(Buffer.from(updatePluginB64, 'base64').toString('utf8'), fs.readFileSync(updatePluginPath, 'utf8'));

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    schemaVersion: number;
    version: string;
    tag: string;
    file: string;
    size: number;
    sha256: string;
    loaderFile: string;
    loaderSize: number;
    loaderSha256: string;
  };
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.tag, `v${pkg.version}`);
  assert.equal(manifest.file, 'mihomo-plugin-no-update.js');
  assert.equal(manifest.size, Buffer.byteLength(pluginJs, 'utf8'));
  assert.equal(manifest.sha256, sha256(pluginJs));
  assert.equal(manifest.loaderFile, 'mihomo-plugin-auto-update.js');
  assert.equal(manifest.loaderSize, Buffer.byteLength(loaderJs, 'utf8'));
  assert.equal(manifest.loaderSha256, sha256(loaderJs));
});
