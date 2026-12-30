import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import type { MockElement } from './helpers/dom-harness.ts';
import { mountPluginHarness } from './helpers/dom-harness.ts';
import { createMockEnv, makeMockMihomoScript } from './helpers/mock-env.ts';

const mustQuery = (el: MockElement, sel: string): MockElement => {
  const found = el.querySelector(sel);
  assert.ok(found, `Expected element matching ${sel}`);
  return found;
};

test('Frontend E2E: GitHub mirror fallback install -> Sub import & scheduler -> Boot -> 3-click Uninstall', async () => {
  const env = createMockEnv();
  try {
    const ui = await mountPluginHarness(env);

    // 0) Before install: clicking "启动" must show clear toast (never silent), and "导入/订阅设置" must open!
    await ui.getBtn('启动').click();
    assert.ok(ui.toasts.some((t) => t.color === 'red' && t.msg.includes('尚未安装 mihomo')), 'Uninstalled action must toast');
    await ui.getBtn('导入/订阅设置').click();
    const initialSubModal = ui.fixedToasts.get('mihomo_subscriptions');
    assert.ok(initialSubModal, 'Subscription modal should open even before install');
    initialSubModal.close();

    // 1) Click "安装/在线更新内核" -> Mirror 1 fails (502) -> falls back to Mirror 2 -> installs & starts!
    await ui.getBtn('安装/在线更新内核').click();
    const installModal = ui.fixedToasts.get('mihomo_install_dialog');
    assert.ok(installModal, 'Install modal should open');
    const installPromise = mustQuery(installModal.el, '.start_install').click();
    const dismissTimer = setInterval(() => {
      const doneDlg = ui.fixedToasts.get('mihomo_installed');
      if (doneDlg) mustQuery(doneDlg.el, '.ok').click();
    }, 100);
    await installPromise;
    clearInterval(dismissTimer);

    const hits = env.getHits();
    assert.ok(hits.some((h) => h.startsWith('https://mirror1.test/')), 'Should try Mirror 1 first');
    assert.ok(
      hits.some((h) => h.startsWith('https://mirror2.test/') && h.includes('mihomo-android-arm64-v8-v1.19.99.gz')),
      'Should fall back to Mirror 2 and download .gz',
    );
    assert.ok(fs.existsSync(path.join(env.rootDir, 'bin', 'mihomo')), 'mihomo binary installed');
    assert.ok(fs.existsSync(path.join(env.rootDir, 'config', 'config.yaml')), 'default config.yaml created');
    assert.match(fs.readFileSync(path.join(env.rootDir, 'config', 'config.yaml'), 'utf8'), /^secret: ''$/m, 'Default install must have empty secret');
    const runningLabel = ui.doc.querySelector('#running_mihomo');
    assert.ok(runningLabel);
    assert.match(runningLabel.textContent, /🟢 运行中/);

    // 1a) Test live-log Stop & Start buttons via UI
    await ui.getBtn('停止').click();
    assert.match(runningLabel.textContent, /🔴 已停止/);
    await ui.getBtn('启动').click();
    assert.match(runningLabel.textContent, /🟢 运行中/);

    // 1b) Change & clear Dashboard password via "面板密码" button
    await ui.getBtn('面板密码').click();
    const secModal = ui.fixedToasts.get('mihomo_secret_dialog');
    assert.ok(secModal, 'Secret modal should open');
    mustQuery(secModal.el, '.secret_input').value = 'my-new-pass';
    await mustQuery(secModal.el, '.save').click();
    assert.match(fs.readFileSync(path.join(env.rootDir, 'config', 'config.yaml'), 'utf8'), /^secret: 'my-new-pass'$/m);

    await ui.getBtn('面板密码').click();
    const secModal2 = ui.fixedToasts.get('mihomo_secret_dialog');
    assert.ok(secModal2, 'Second secret modal should open');
    mustQuery(secModal2.el, '.clear_btn').click();
    await mustQuery(secModal2.el, '.save').click();
    assert.match(fs.readFileSync(path.join(env.rootDir, 'config', 'config.yaml'), 'utf8'), /^secret: ''$/m);

    // 2) Open "导入/订阅设置" -> save URL + autoUpdate=true + interval=12h -> "保存并立即导入"
    await ui.getBtn('导入/订阅设置').click();
    const subModal = ui.fixedToasts.get('mihomo_subscriptions');
    assert.ok(subModal, 'Subscription modal should open');
    mustQuery(subModal.el, '.sub_url').value = 'https://sub.test/valid.yaml';
    mustQuery(subModal.el, '.sub_ua').value = 'clash-verge/v1.7.7';
    mustQuery(subModal.el, '.auto_patch').checked = true;
    mustQuery(subModal.el, '.auto_update').checked = true;
    mustQuery(subModal.el, '.interval_select').value = '12';
    await mustQuery(subModal.el, '.save_and_import').click();

    const subCfg = JSON.parse(fs.readFileSync(path.join(env.rootDir, 'config', 'subscriptions.json'), 'utf8')) as {
      autoUpdate: boolean;
      intervalHours: number;
    };
    assert.equal(subCfg.autoUpdate, true);
    assert.equal(subCfg.intervalHours, 12);
    const updatedYaml = fs.readFileSync(path.join(env.rootDir, 'config', 'config.yaml'), 'utf8');
    assert.match(updatedYaml, /HK-01/);
    assert.match(updatedYaml, /^tproxy-port: 7893$/m);
    assert.match(updatedYaml, /^  listen: 0\.0\.0\.0:1053$/m);
    assert.match(runningLabel.textContent, /定时订阅: 每12h/);

    // 3) Toggle Boot on & off
    const bootFile = path.join(env.tmpDir, 'ufi_tools_boot.sh');
    await ui.getBtn('开机自启').click();
    assert.match(fs.readFileSync(bootFile, 'utf8'), /mihomo\.service start/);
    await ui.getBtn('开机自启').click();
    assert.doesNotMatch(fs.readFileSync(bootFile, 'utf8'), /mihomo\.service start/);

    // 4) 3-click Uninstall safety
    await ui.getBtn('卸载').click();
    assert.ok(fs.existsSync(env.rootDir), '1st click must not uninstall');
    await ui.getBtn('卸载').click();
    assert.ok(fs.existsSync(env.rootDir), '2nd click must not uninstall');
    await ui.getBtn('卸载').click();
    assert.ok(!fs.existsSync(env.rootDir), '3rd click must remove /data/mihomo');
  } finally {
    env.cleanup();
  }
});

test('Frontend E2E: Manual Kernel Upload (invalid rejection, offline .gz bootstrap, .gz upgrade, failed-check rollback)', async () => {
  const env = createMockEnv();
  try {
    const ui = await mountPluginHarness(env);
    assert.ok(ui.coreInput.onchange, 'coreInput.onchange must be attached');

    // 1) Reject invalid file (plain text)
    const badFile = new File(['not an elf or gzip'], 'bad.txt');
    await ui.coreInput.onchange({ target: { files: [badFile] } });
    assert.ok(ui.toasts.some((t) => t.color === 'red' && t.msg.includes('ELF')), 'Invalid file must be rejected');
    assert.ok(!fs.existsSync(path.join(env.rootDir, 'bin', 'mihomo')));

    // 2) Offline fresh install via .gz upload (when mihomo is NOT installed yet!)
    const gzV1 = zlib.gzipSync(Buffer.from(makeMockMihomoScript('v1.19.50-offline')));
    const gzFileV1 = new File([gzV1], 'mihomo-android-arm64-v8-v1.19.50.gz');
    const dismissTimer = setInterval(() => {
      const dlg = ui.fixedToasts.get('mihomo_uploaded_installed');
      if (dlg) mustQuery(dlg.el, '.ok').click();
    }, 100);
    await ui.coreInput.onchange({ target: { files: [gzFileV1] } });
    clearInterval(dismissTimer);

    assert.ok(fs.existsSync(path.join(env.rootDir, 'bin', 'mihomo')), 'Offline .gz upload must install mihomo');
    assert.match(execFileSync(path.join(env.rootDir, 'bin', 'mihomo'), ['-v']).toString(), /v1\.19\.50-offline/);
    const runningLabel = ui.doc.querySelector('#running_mihomo');
    assert.ok(runningLabel);
    assert.match(runningLabel.textContent, /🟢 运行中/);

    // 3) Upgrade existing install via .gz upload (v2)
    const gzV2 = zlib.gzipSync(Buffer.from(makeMockMihomoScript('v1.19.60-upgraded')));
    const gzFileV2 = new File([gzV2], 'mihomo-android-arm64-v8-v1.19.60.gz');
    await ui.coreInput.onchange({ target: { files: [gzFileV2] } });
    assert.match(execFileSync(path.join(env.rootDir, 'bin', 'mihomo'), ['-v']).toString(), /v1\.19\.60-upgraded/);

    // 4) Upload broken kernel (fails -t) -> rejected & v2 remains untouched!
    const gzBroken = zlib.gzipSync(Buffer.from(makeMockMihomoScript('v9.9.9-broken', true)));
    const gzFileBroken = new File([gzBroken], 'mihomo-broken.gz');
    await ui.coreInput.onchange({ target: { files: [gzFileBroken] } });
    assert.match(execFileSync(path.join(env.rootDir, 'bin', 'mihomo'), ['-v']).toString(), /v1\.19\.60-upgraded/);
  } finally {
    env.cleanup();
  }
});

test('Frontend E2E: Config upload rollback when mihomo.service restart fails', async () => {
  const env = createMockEnv();
  try {
    const ui = await mountPluginHarness(env);
    assert.ok(ui.configInput.onchange, 'configInput.onchange must be attached');
    fs.mkdirSync(path.join(env.rootDir, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(env.rootDir, 'config'), { recursive: true });
    fs.mkdirSync(path.join(env.rootDir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(env.rootDir, 'bin', 'mihomo'), makeMockMihomoScript('v1.19.99-rollback'), { mode: 0o755 });
    const cfgPath = path.join(env.rootDir, 'config', 'config.yaml');
    const originalConfig = 'mixed-port: 7890\n# ORIGINAL_CONFIG_MARKER\n';
    fs.writeFileSync(cfgPath, originalConfig);
    const svcPath = path.join(env.rootDir, 'scripts', 'mihomo.service');
    fs.writeFileSync(
      svcPath,
      '#!/bin/sh\nif [ "$1" = "restart" ]; then exit 1; fi\nif [ "$1" = "start" ]; then exit 0; fi\nexit 1\n',
      { mode: 0o755 },
    );

    const nextFile = new File(['mixed-port: 7890\n# NEW_CONFIG_SHOULD_ROLLBACK\n'], 'config.yaml', { type: 'text/yaml' });
    await ui.configInput.onchange({ target: { files: [nextFile] } });

    assert.equal(fs.readFileSync(cfgPath, 'utf8'), originalConfig, 'Old config.yaml must be restored when restart fails');
    assert.ok(ui.toasts.some((t) => t.color === 'red' && t.msg.includes('保存失败')), 'Failure toast must be displayed');
  } finally {
    env.cleanup();
  }
});
