import assert from 'node:assert/strict';
import test from 'node:test';
import { formatMessageHtml, parseLogLine, renderLog } from '../src/ui/log-format.ts';

test('parseLogLine handles mihomo logfmt, subscription timestamps, stage lines & plain text', () => {
  const errLine = parseLogLine(
    'time="2026-12-15T18:25:54.952319416+08:00" level=error msg="[Provider] AppleTV pull error: Get \\"https://example.com/a.yaml\\": EOF"',
  );
  assert.equal(errLine.time, '12-15 18:25:54');
  assert.equal(errLine.fullTime, '2026-12-15T18:25:54.952319416+08:00');
  assert.equal(errLine.level, 'error');
  assert.equal(errLine.badge, 'ERR');
  assert.equal(errLine.message, '[Provider] AppleTV pull error: Get "https://example.com/a.yaml": EOF');

  const warnLine = parseLogLine('time="2026-12-30T10:43:20.074929838+08:00" level=warning msg="slow handshake"');
  assert.equal(warnLine.level, 'warn');
  assert.equal(warnLine.badge, 'WARN');

  const infoLine = parseLogLine(
    'time="2026-12-30T10:43:20.088444376+08:00" level=info msg="Initial configuration complete, total time: 12ms"',
  );
  assert.equal(infoLine.level, 'info');
  assert.equal(infoLine.badge, 'INFO');

  const subOk = parseLogLine('[2026-12-30 10:44:00] 订阅更新成功并已生效');
  assert.equal(subOk.time, '12-30 10:44:00');
  assert.equal(subOk.level, 'info');

  const subWarn = parseLogLine('[2026-12-30 10:44:01] 直连下载失败，尝试通过本地代理下载...');
  assert.equal(subWarn.level, 'error');

  const subTry = parseLogLine('[2026-12-30 10:44:02] 尝试备用地址');
  assert.equal(subTry.level, 'warn');

  const stage = parseLogLine('[2/7] 通过镜像源下载 Android 内核');
  assert.equal(stage.level, 'step');
  assert.equal(stage.badge, 'STEP');
  assert.equal(stage.message, '[2/7] 通过镜像源下载 Android 内核');

  const tsStage = parseLogLine('[2026-12-30 10:43:20] [2/7] 通过镜像源下载 Android 内核');
  assert.equal(tsStage.time, '12-30 10:43:20');
  assert.equal(tsStage.level, 'step');
  assert.equal(tsStage.badge, 'STEP');
  assert.equal(tsStage.message, '[2/7] 通过镜像源下载 Android 内核');

  const plain = parseLogLine('Mihomo Meta v1.19.34 android arm64');
  assert.equal(plain.level, 'info');
  assert.equal(plain.badge, 'INFO');
});

test('formatMessageHtml escapes HTML and highlights tags & URLs safely', () => {
  const html = formatMessageHtml('[Provider] [2/7] <script>alert(1)</script> https://example.com/a?x=1&y=2');
  assert.match(html, /<span class="mh-tag">\[Provider\]<\/span>/);
  assert.match(html, /<span class="mh-tag">\[2\/7\]<\/span>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /<span class="mh-url">https:\/\/example\.com\/a\?x=1&amp;y=2<\/span>/);
  assert.doesNotMatch(html, /<script>/);
});

test('renderLog filters by level, searches keywords & tracks accurate counts', () => {
  const sample = [
    'time="2026-12-30T10:43:20.074+08:00" level=info msg="Start initial configuration in progress"',
    'time="2026-12-30T10:43:21.765+08:00" level=warning msg="DNS fallback used"',
    'time="2026-12-30T10:43:22.404+08:00" level=error msg="[Provider] AppleTV pull error: 404 Not Found"',
    'time="2026-12-30T10:43:25.425+08:00" level=error msg="[Provider] Paypal pull error: EOF"',
  ].join('\n');

  const all = renderLog(sample);
  assert.equal(all.total, 4);
  assert.equal(all.shown, 4);
  assert.deepEqual(all.counts, { error: 2, warn: 1, info: 1 });
  assert.match(all.html, /mh-row-error/);
  assert.match(all.html, /mh-row-warn/);
  assert.match(all.html, /mh-lvl-info/);

  const onlyErr = renderLog(sample, { level: 'error' });
  assert.equal(onlyErr.shown, 2);
  assert.doesNotMatch(onlyErr.html, /DNS fallback/);

  const searched = renderLog(sample, { level: 'error', query: 'appletv' });
  assert.equal(searched.shown, 1);
  assert.match(searched.html, /AppleTV/);

  const empty = renderLog('');
  assert.equal(empty.total, 0);
  assert.match(empty.html, /暂无日志/);

  const noMatch = renderLog(sample, { query: 'nonexistent-xyz' });
  assert.equal(noMatch.shown, 0);
  assert.match(noMatch.html, /没有匹配的日志行/);
});
