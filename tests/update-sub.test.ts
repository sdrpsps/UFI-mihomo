import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createMockEnv, makeMockMihomoScript, runAsync, servicePath, updateSubPath } from './helpers/mock-env.ts';

test('update-sub.sh import, YAML merge (2-space & 4-space DNS), validation rollback & scheduled daemon', async () => {
  const env = createMockEnv();
  try {
    fs.mkdirSync(path.join(env.rootDir, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(env.rootDir, 'config'), { recursive: true });
    fs.mkdirSync(path.join(env.rootDir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(env.rootDir, 'bin', 'mihomo'), makeMockMihomoScript(), { mode: 0o755 });
    const cfgPath = path.join(env.rootDir, 'config', 'config.yaml');
    fs.writeFileSync(cfgPath, "mixed-port: 7890\nsecret: 'keep-my-secret'\n");
    const svc = path.join(env.rootDir, 'scripts', 'mihomo.service');
    const subSh = path.join(env.rootDir, 'scripts', 'update-sub.sh');
    fs.copyFileSync(servicePath, svc);
    fs.chmodSync(svc, 0o755);
    fs.copyFileSync(updateSubPath, subSh);
    fs.chmodSync(subSh, 0o755);

    const subCfgPath = path.join(env.rootDir, 'config', 'subscriptions.json');
    const statusPath = path.join(env.rootDir, 'run', 'sub_status.json');

    // 1) Valid YAML with existing 2-space DNS & conflicting port: 7890
    fs.writeFileSync(subCfgPath, JSON.stringify({ url: 'https://sub.test/valid.yaml', ua: 'clash-verge/v1.7.7', autoPatch: true }));
    let res = await runAsync('sh', [subSh, 'run'], { env: env.baseEnv, timeout: 15000 });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const merged1 = fs.readFileSync(cfgPath, 'utf8');
    assert.match(merged1, /^mixed-port: 7890$/m);
    assert.match(merged1, /^tproxy-port: 7893$/m);
    assert.match(merged1, /^ipv6: true$/m);
    assert.match(merged1, /^log-level: error$/m);
    assert.match(merged1, /^find-process-mode: off$/m);
    assert.match(merged1, /^tcp-concurrent: false$/m);
    assert.match(merged1, /^unified-delay: false$/m);
    assert.match(merged1, /^keep-alive-idle: 60$/m);
    assert.match(merged1, /^keep-alive-interval: 60$/m);
    assert.match(merged1, /^geodata-loader: memconservative$/m);
    assert.match(merged1, /^tun:\n  enable: false$/m);
    assert.doesNotMatch(merged1, /stack: mixed/);
    assert.doesNotMatch(merged1, /auto-route: true/);
    assert.match(merged1, /^secret: 'keep-my-secret'$/m);
    assert.match(merged1, /^  listen: 0\.0\.0\.0:1053$/m);
    assert.match(merged1, /^  enable: true$/m);
    assert.match(merged1, /^  ipv6: true$/m);
    assert.doesNotMatch(merged1, /^port: 7890$/m);
    assert.doesNotMatch(merged1, /^socks-port: 7891$/m);
    const st1 = JSON.parse(fs.readFileSync(statusPath, 'utf8')) as { status: string; proxies: number };
    assert.equal(st1.status, 'ok');
    assert.ok(st1.proxies >= 2);

    // 2) Valid YAML with 4-space indented DNS block -> replaces in-place without duplicating keys
    fs.writeFileSync(subCfgPath, JSON.stringify({ url: 'https://sub.test/dns-4space.yaml', autoPatch: true }));
    res = await runAsync('sh', [subSh, 'run'], { env: env.baseEnv, timeout: 15000 });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const merged4 = fs.readFileSync(cfgPath, 'utf8');
    assert.match(merged4, /^    enable: true$/m);
    assert.match(merged4, /^    listen: 0\.0\.0\.0:1053$/m);
    assert.match(merged4, /^    ipv6: true$/m);
    assert.equal((merged4.match(/^\s+listen:/gm) || []).length, 1, 'listen key must not be duplicated');
    assert.equal((merged4.match(/^\s+enable:/gm) || []).length, 2, 'only tun.enable and dns.enable should exist');
    assert.equal((merged4.match(/^\s+ipv6:/gm) || []).length, 1, 'dns.ipv6 key must not be duplicated');

    // 3) Valid YAML without DNS block -> appends fallback DNS
    fs.writeFileSync(subCfgPath, JSON.stringify({ url: 'https://sub.test/no-dns.yaml', autoPatch: true }));
    res = await runAsync('sh', [subSh, 'run'], { env: env.baseEnv, timeout: 15000 });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const merged2 = fs.readFileSync(cfgPath, 'utf8');
    assert.match(merged2, /dns:\n  enable: true\n  listen: 0\.0\.0\.0:1053/);

    // 4) Invalid HTML subscription -> fails & preserves config.yaml
    const beforeFail = fs.readFileSync(cfgPath, 'utf8');
    fs.writeFileSync(subCfgPath, JSON.stringify({ url: 'https://sub.test/invalid-html.yaml', autoPatch: true }));
    res = await runAsync('sh', [subSh, 'run'], { env: env.baseEnv, timeout: 15000 });
    assert.notEqual(res.status, 0);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), beforeFail);

    // 5) Fails mihomo -t -> fails & preserves config.yaml
    fs.writeFileSync(subCfgPath, JSON.stringify({ url: 'https://sub.test/fail-check.yaml', autoPatch: true }));
    res = await runAsync('sh', [subSh, 'run'], { env: env.baseEnv, timeout: 15000 });
    assert.notEqual(res.status, 0);
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), beforeFail);

    // 6) Scheduled daemon auto-update (real background loop!)
    const hitsBefore = env.getHits().length;
    fs.writeFileSync(
      subCfgPath,
      JSON.stringify({
        url: 'https://sub.test/valid.yaml',
        autoPatch: true,
        autoUpdate: true,
        intervalHours: 24,
      }),
    );
    const schedEnv = { ...env.baseEnv, SUB_INTERVAL_SECONDS: '1', SUB_SCHEDULER_TICK: '1' };
    res = await runAsync('sh', [svc, 'sub-start'], { env: schedEnv, timeout: 10000 });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal((await runAsync('sh', [svc, 'sub-status'], { env: schedEnv })).status, 0);

    await new Promise((r) => setTimeout(r, 2600));
    assert.ok(env.getHits().length > hitsBefore, 'Scheduled daemon must automatically fetch subscription');

    res = await runAsync('sh', [svc, 'sub-stop'], { env: schedEnv, timeout: 10000 });
    assert.equal(res.status, 0);
    assert.notEqual((await runAsync('sh', [svc, 'sub-status'], { env: schedEnv })).status, 0);
  } finally {
    env.cleanup();
  }
});
