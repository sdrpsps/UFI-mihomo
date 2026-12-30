import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

export interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  env?: NodeJS.ProcessEnv;
  timeout?: number;
}

export interface MockEnv {
  tmpDir: string;
  mockBinDir: string;
  rootDir: string;
  uploadRoot: string;
  iptablesLog: string;
  ipLog: string;
  baseEnv: NodeJS.ProcessEnv & {
    LOG: string;
    SUB_LOG: string;
    INSTALL_LOG: string;
    PLUGIN_LOG: string;
    CURL: string;
  };
  mockPluginV990: string;
  mockPluginV990Sha: string;
  getHits: () => string[];
  cleanup: () => void;
}

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const pluginPath = path.join(repoRoot, 'dist', 'mihomo-plugin-no-update.js');
export const loaderPath = path.join(repoRoot, 'dist', 'mihomo-plugin-auto-update.js');
export const manifestPath = path.join(repoRoot, 'dist', 'manifest.json');
export const servicePath = path.join(repoRoot, 'device', 'mihomo.service');
export const updateSubPath = path.join(repoRoot, 'device', 'update-sub.sh');
export const installCorePath = path.join(repoRoot, 'device', 'install-core.sh');
export const updatePluginPath = path.join(repoRoot, 'device', 'update-plugin.sh');

export const runAsync = (cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> =>
  new Promise((resolve) => {
    const child = spawn(cmd, args, { env: opts.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    const timer = opts.timeout ? setTimeout(() => { child.kill('SIGKILL'); }, opts.timeout) : null;
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ status: code ?? 1, stdout, stderr });
    });
  });

export const makeMockMihomoScript = (version = 'v1.19.99-mock', failValidate = false): string => `#!/bin/sh
if [ "$1" = "-v" ]; then
  echo "Mihomo Meta ${version} android arm64"
  exit 0
fi
if [ "$1" = "-t" ]; then
  ${failValidate ? 'echo "configuration test failed: intentional mock error" >&2; exit 1' : ''}
  CFG=""
  while [ $# -gt 0 ]; do
    if [ "$1" = "-f" ]; then CFG="$2"; shift 2; else shift; fi
  done
  if [ -n "$CFG" ] && grep -q "INVALID_CONFIG_MARKER" "$CFG" 2>/dev/null; then
    echo "configuration test failed: INVALID_CONFIG_MARKER" >&2
    exit 1
  fi
  echo "configuration file $CFG test is successful"
  exit 0
fi
trap 'exit 0' TERM INT
while true; do sleep 1; done
`;

export const createMockEnv = (): MockEnv => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ufi-mihomo-test-'));
  const mockBinDir = path.join(tmpDir, 'mock-bin');
  const rootDir = path.join(tmpDir, 'mihomo');
  const uploadRoot = path.join(tmpDir, 'ufi-files');
  const httpFixtureDir = path.join(tmpDir, 'mock-http');
  fs.mkdirSync(mockBinDir, { recursive: true });
  fs.mkdirSync(path.join(uploadRoot, 'uploads'), { recursive: true });
  fs.mkdirSync(httpFixtureDir, { recursive: true });

  const iptablesLog = path.join(tmpDir, 'iptables.log');
  const ipLog = path.join(tmpDir, 'ip.log');
  const hitsLog = path.join(httpFixtureDir, 'hits.log');
  const gzAssetPath = path.join(httpFixtureDir, 'mihomo-android-arm64-v8-v1.19.99.gz');
  fs.writeFileSync(gzAssetPath, zlib.gzipSync(Buffer.from(makeMockMihomoScript('v1.19.99-mirror'))));

  const mockPluginV990 = [
    '// Mock updated plugin bundle',
    '// Version: v9.9.0',
    '//<script>',
    'globalThis.__MOCK_PLUGIN_LOADED__ = "v9.9.0-中文测试";',
    '//</script>',
    '',
  ].join('\n');
  const mockPluginV990Sha = createHash('sha256').update(Buffer.from(mockPluginV990, 'utf8')).digest('hex');
  const mockPluginV990Path = path.join(httpFixtureDir, 'mihomo-plugin-v9.9.0.js');
  fs.writeFileSync(mockPluginV990Path, mockPluginV990, 'utf8');

  const mockManifestV990 = JSON.stringify({
    schemaVersion: 1,
    version: '9.9.0',
    tag: 'v9.9.0',
    file: 'mihomo-plugin-no-update.js',
    size: Buffer.byteLength(mockPluginV990, 'utf8'),
    sha256: mockPluginV990Sha,
  }, null, 2);

  const mockManifestV991BadSha = JSON.stringify({
    schemaVersion: 1,
    version: '9.9.1',
    tag: 'v9.9.1',
    file: 'mihomo-plugin-no-update.js',
    size: Buffer.byteLength(mockPluginV990, 'utf8'),
    sha256: '0'.repeat(64),
  }, null, 2);

  const mockBadHtmlPlugin = '<html><body>Bad plugin payload without script tags at all padding padding padding</body></html>';
  const mockBadHtmlSha = createHash('sha256').update(Buffer.from(mockBadHtmlPlugin, 'utf8')).digest('hex');
  const mockManifestV992BadHtml = JSON.stringify({
    schemaVersion: 1,
    version: '9.9.2',
    tag: 'v9.9.2',
    file: 'mihomo-plugin-no-update.js',
    size: Buffer.byteLength(mockBadHtmlPlugin, 'utf8'),
    sha256: mockBadHtmlSha,
  }, null, 2);

  // Mock iptables
  fs.writeFileSync(
    path.join(mockBinDir, 'iptables'),
    `#!/bin/sh
echo "iptables $*" >> "${iptablesLog}"
if [ -n "$MOCK_IPTABLES_FAIL" ] && echo "$*" | grep -q "TPROXY"; then
  echo "iptables: No chain/target/match by that name." >&2
  exit 1
fi
exit 0
`,
    { mode: 0o755 },
  );

  // Mock ip6tables
  fs.writeFileSync(
    path.join(mockBinDir, 'ip6tables'),
    `#!/bin/sh
echo "ip6tables $*" >> "${iptablesLog}"
exit 0
`,
    { mode: 0o755 },
  );

  // Mock ip
  fs.writeFileSync(
    path.join(mockBinDir, 'ip'),
    `#!/bin/sh
echo "ip $*" >> "${ipLog}"
if [ "$1" = "rule" ] && [ "$2" = "del" ]; then exit 1; fi
if [ "$1" = "-6" ] && [ "$2" = "rule" ] && [ "$3" = "del" ]; then exit 1; fi
exit 0
`,
    { mode: 0o755 },
  );

  // Mock getprop (Android arm64-v8a)
  fs.writeFileSync(
    path.join(mockBinDir, 'getprop'),
    `#!/bin/sh
if [ "$1" = "ro.product.cpu.abi" ]; then echo "arm64-v8a"; exit 0; fi
if [ "$1" = "ro.product.cpu.abilist" ]; then echo "arm64-v8a,armeabi-v7a"; exit 0; fi
exit 0
`,
    { mode: 0o755 },
  );

  // Mock whoami -> root
  fs.writeFileSync(path.join(mockBinDir, 'whoami'), '#!/bin/sh\necho root\n', { mode: 0o755 });

  // Mock curl (handles -o, -w '%{url_effective}', -A, -x, mirror1=502, mirror2=200, subscription URLs)
  const mockCurlPath = path.join(mockBinDir, 'curl');
  fs.writeFileSync(
    mockCurlPath,
    `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
let outFile = null;
let hdrFile = null;
let writeOut = null;
let url = '';
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-o') { outFile = args[++i]; continue; }
  if (a === '-D') { hdrFile = args[++i]; continue; }
  if (a === '-w') { writeOut = args[++i]; continue; }
  if (a === '-A' || a === '-x' || a === '--connect-timeout' || a === '--max-time') { i++; continue; }
  if (!a.startsWith('-')) url = a;
}
fs.appendFileSync(${JSON.stringify(hitsLog)}, url + '\\n');

// Mirror 1: simulate 502 failure to test automatic fallback
if (url.startsWith('https://mirror1.test/') || url.includes('/mirror1/')) {
  process.stderr.write('curl: (22) The requested URL returned error: 502\\n');
  process.exit(22);
}

// Mirror 2: GitHub release mirror (redirect + asset download)
if (url.startsWith('https://mirror2.test/')) {
  if (url.endsWith('/releases/latest')) {
    const eff = 'https://mirror2.test/https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.99';
    if (outFile && outFile !== '/dev/null') {
      fs.writeFileSync(outFile, '<html><a href="/MetaCubeX/mihomo/releases/tag/v1.19.99">v1.19.99</a></html>');
    }
    if (writeOut === '%{url_effective}') process.stdout.write(eff);
    process.exit(0);
  }
  if (url.includes('mihomo-android-arm64-v8-v1.19.99.gz')) {
    const buf = fs.readFileSync(${JSON.stringify(gzAssetPath)});
    if (hdrFile) fs.writeFileSync(hdrFile, 'HTTP/1.1 200 OK\\r\\nContent-Length: ' + buf.length + '\\r\\n\\r\\n');
    if (outFile) fs.writeFileSync(outFile, buf);
    else process.stdout.write(buf);
    process.exit(0);
  }
  if (url.includes('/UFI-mihomo/releases/')) {
    const sendText = (text) => {
      if (outFile) fs.writeFileSync(outFile, text);
      else process.stdout.write(text);
      process.exit(0);
    };
    if (url.endsWith('/latest/download/manifest.json') || url.endsWith('/download/v9.9.0/manifest.json')) {
      sendText(${JSON.stringify(mockManifestV990)});
    }
    if (url.endsWith('/download/v9.9.0/mihomo-plugin-no-update.js')) {
      sendText(fs.readFileSync(${JSON.stringify(mockPluginV990Path)}, 'utf8'));
    }
    if (url.endsWith('/download/v9.9.1/manifest.json')) {
      sendText(${JSON.stringify(mockManifestV991BadSha)});
    }
    if (url.endsWith('/download/v9.9.1/mihomo-plugin-no-update.js')) {
      sendText(fs.readFileSync(${JSON.stringify(mockPluginV990Path)}, 'utf8'));
    }
    if (url.endsWith('/download/v9.9.2/manifest.json')) {
      sendText(${JSON.stringify(mockManifestV992BadHtml)});
    }
    if (url.endsWith('/download/v9.9.2/mihomo-plugin-no-update.js')) {
      sendText(${JSON.stringify(mockBadHtmlPlugin)});
    }
    if (url.endsWith('/releases/latest')) {
      const eff = 'https://mirror2.test/https://github.com/sdrpsps/UFI-mihomo/releases/tag/v9.9.0';
      if (outFile && outFile !== '/dev/null') fs.writeFileSync(outFile, '<a href="/sdrpsps/UFI-mihomo/releases/tag/v9.9.0">v9.9.0</a>');
      if (writeOut === '%{url_effective}') process.stdout.write(eff);
      process.exit(0);
    }
  }
  process.exit(22);
}

// Subscription mock fixtures
const fixtures = {
  'https://sub.test/valid.yaml': [
    'port: 7890',
    'socks-port: 7891',
    'allow-lan: false',
    'ipv6: true',
    'tcp-concurrent: true',
    'tun:',
    '  enable: true',
    '  stack: mixed',
    '  auto-route: true',
    '  dns-hijack:',
    '    - any:53',
    'dns:',
    '  enable: false',
    '  ipv6: true',
    '  listen: 127.0.0.1:53',
    '  nameserver:',
    '    - 8.8.8.8',
    'proxies:',
    '  - { name: HK-01, type: ss, server: 1.2.3.4, port: 443, cipher: aes-128-gcm, password: pass }',
    '  - { name: JP-01, type: ss, server: 1.2.3.5, port: 443, cipher: aes-128-gcm, password: pass }',
    'proxy-groups:',
    '  - name: PROXY',
    '    type: select',
    '    proxies: [HK-01, JP-01, DIRECT]',
    'rules:',
    '  - MATCH,PROXY',
    '',
  ].join('\\n'),
  'https://sub.test/dns-4space.yaml': [
    'dns:',
    '    enable: false',
    '    ipv6: false',
    '    listen: 127.0.0.1:53',
    '    nameserver:',
    '        - 8.8.8.8',
    'proxies:',
    '    - { name: US-01, type: ss, server: 3.3.3.3, port: 443 }',
    'rules:',
    '    - MATCH,DIRECT',
    '',
  ].join('\\n'),
  'https://sub.test/no-dns.yaml': 'proxies:\\n  - { name: SG-01, type: ss, server: 2.2.2.2, port: 443 }\\nrules:\\n  - MATCH,DIRECT\\n',
  'https://sub.test/invalid-html.yaml': '<html><body>Subscription expired</body></html>',
  'https://sub.test/fail-check.yaml': 'proxies:\\n  - { name: BAD, type: ss }\\n# INVALID_CONFIG_MARKER\\n',
};

if (Object.prototype.hasOwnProperty.call(fixtures, url)) {
  if (outFile) fs.writeFileSync(outFile, fixtures[url]);
  else process.stdout.write(fixtures[url]);
  process.exit(0);
}

process.stderr.write('curl: (22) 404 Not Found: ' + url + '\\n');
process.exit(22);
`,
    { mode: 0o755 },
  );

  const baseEnv: MockEnv['baseEnv'] = {
    ...process.env,
    PATH: `${mockBinDir}:${process.env.PATH}`,
    ROOT: rootDir,
    LOG: path.join(tmpDir, 'mihomo.log'),
    SUB_LOG: path.join(tmpDir, 'mihomo-sub.log'),
    INSTALL_LOG: path.join(tmpDir, 'mihomo-install.log'),
    PLUGIN_LOG: path.join(tmpDir, 'mihomo-plugin-update.log'),
    MIHOMO_START_WAIT: '1',
    CURL: mockCurlPath,
  };

  const getHits = (): string[] =>
    fs.existsSync(hitsLog) ? fs.readFileSync(hitsLog, 'utf8').trim().split('\n').filter(Boolean) : [];

  const cleanup = (): void => {
    try {
      const svc = path.join(rootDir, 'scripts', 'mihomo.service');
      if (fs.existsSync(svc)) {
        spawnSync('sh', [svc, 'stop'], { env: baseEnv, timeout: 5000 });
      }
    } catch {
      /* ignore */
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };

  return {
    tmpDir,
    mockBinDir,
    rootDir,
    uploadRoot,
    iptablesLog,
    ipLog,
    baseEnv,
    mockPluginV990,
    mockPluginV990Sha,
    getHits,
    cleanup,
  };
};
