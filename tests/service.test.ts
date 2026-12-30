import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createMockEnv, makeMockMihomoScript, runAsync, servicePath } from './helpers/mock-env.ts';

test('mihomo.service TProxy start / status / restart / stop & failure rollback', async () => {
  const env = createMockEnv();
  try {
    fs.mkdirSync(path.join(env.rootDir, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(env.rootDir, 'config'), { recursive: true });
    fs.mkdirSync(path.join(env.rootDir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(env.rootDir, 'bin', 'mihomo'), makeMockMihomoScript(), { mode: 0o755 });
    fs.writeFileSync(path.join(env.rootDir, 'config', 'config.yaml'), 'mixed-port: 7890\n');
    const svc = path.join(env.rootDir, 'scripts', 'mihomo.service');
    fs.copyFileSync(servicePath, svc);
    fs.chmodSync(svc, 0o755);

    // Start (also verify oversized log is trimmed in-place via LOG_MAX_BYTES / LOG_KEEP_LINES)
    fs.writeFileSync(env.baseEnv.LOG, Array.from({ length: 50 }, (_, i) => `log-line-${i + 1}`).join('\n') + '\n');
    const startRes = await runAsync('sh', [svc, 'start'], {
      env: { ...env.baseEnv, LOG_MAX_BYTES: '100', LOG_KEEP_LINES: '5' },
      timeout: 10000,
    });
    assert.equal(startRes.status, 0, startRes.stdout + startRes.stderr);
    assert.match(startRes.stdout, /TProxy 启动成功/);
    const trimmedLines = fs.readFileSync(env.baseEnv.LOG, 'utf8').trim().split('\n');
    assert.equal(trimmedLines.length, 5, 'Oversized log must be trimmed to LOG_KEEP_LINES');
    assert.equal(trimmedLines[trimmedLines.length - 1], 'log-line-50');
    const iptLog = fs.readFileSync(env.iptablesLog, 'utf8');
    assert.match(iptLog, /-t mangle -A MIHOMO -p udp --dport 443 -j RETURN/);
    assert.match(iptLog, /-t mangle -A MIHOMO -p tcp -j TPROXY --on-ip 127\.0\.0\.1 --on-port 7893/);
    assert.match(iptLog, /-t mangle -I PREROUTING 1 -i br0 -m socket --transparent -j MIHOMO_DIVERT/);
    assert.match(iptLog, /-I FORWARD 1 -i br0 -p udp --dport 443 -j REJECT/);
    assert.match(iptLog, /ip6tables -w 10 -t mangle -A MIHOMO6 -d fc00::\/18 -p tcp -j TPROXY --on-ip ::1 --on-port 7893/);
    assert.match(iptLog, /ip6tables -w 10 -t mangle -A MIHOMO6 -d fc00::\/7 -j RETURN/);
    assert.match(iptLog, /ip6tables -w 10 -t mangle -I PREROUTING 1 -i br0 -m socket --transparent -j MIHOMO6_DIVERT/);
    assert.match(iptLog, /-t nat -A MIHOMO_DNS -p udp --dport 53 -j REDIRECT --to-ports 1053/);

    assert.equal((await runAsync('sh', [svc, 'status'], { env: env.baseEnv })).status, 0);
    assert.equal((await runAsync('sh', [svc, 'restart'], { env: env.baseEnv })).status, 0);
    assert.equal((await runAsync('sh', [svc, 'status'], { env: env.baseEnv })).status, 0);
    assert.equal((await runAsync('sh', [svc, 'stop'], { env: env.baseEnv })).status, 0);
    assert.notEqual((await runAsync('sh', [svc, 'status'], { env: env.baseEnv })).status, 0);

    const failRes = await runAsync('sh', [svc, 'start'], {
      env: { ...env.baseEnv, MOCK_IPTABLES_FAIL: '1' },
      timeout: 10000,
    });
    assert.notEqual(failRes.status, 0);
    assert.match(failRes.stdout, /已回滚/);
    assert.notEqual((await runAsync('sh', [svc, 'status'], { env: env.baseEnv })).status, 0);
  } finally {
    env.cleanup();
  }
});
