import esbuild from 'esbuild';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { MockElement } from './helpers/dom-harness.ts';
import { mountPluginHarness } from './helpers/dom-harness.ts';
import { createMockEnv, repoRoot, runAsync, updatePluginPath } from './helpers/mock-env.ts';

const mustQuery = (el: MockElement, sel: string): MockElement => {
  const found = el.querySelector(sel);
  assert.ok(found, `Expected element matching ${sel}`);
  return found;
};

test('compareSemver orders stable and prerelease versions accurately', async () => {
  const built = await esbuild.build({
    entryPoints: [path.join(repoRoot, 'src', 'plugin-update.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    define: {
      __PLUGIN_VERSION__: JSON.stringify('1.0.0'),
      __SERVICE_SCRIPT_B64__: JSON.stringify(''),
      __UPDATE_SUB_SCRIPT_B64__: JSON.stringify(''),
      __INSTALL_CORE_SCRIPT_B64__: JSON.stringify(''),
      __UPDATE_PLUGIN_SCRIPT_B64__: JSON.stringify(''),
    },
  });
  const dataUrl = `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text, 'utf8').toString('base64')}`;
  const mod = (await import(dataUrl)) as {
    compareSemver: (a: string, b: string) => number;
    extractPluginScript: (src: string) => string | null;
  };

  assert.equal(mod.compareSemver('v1.2.0', '1.1.9'), 1);
  assert.equal(mod.compareSemver('1.0.0', 'v1.0.0'), 0);
  assert.equal(mod.compareSemver('1.0.0-rc.1', '1.0.0'), -1);
  assert.equal(mod.compareSemver('1.0.0-rc.2', '1.0.0-rc.1'), 1);
  assert.equal(mod.compareSemver('2.0.0', '1.9.9'), 1);
  assert.equal(mod.compareSemver('1.2.3', '1.2.4'), -1);

  assert.equal(mod.extractPluginScript('<html><body>bad</body></html>'), null);
  assert.equal(mod.extractPluginScript('//<script>\nfunction broken( {\n//</script>'), null);
  assert.ok(mod.extractPluginScript('//<script>\nconst ok = 1;\n//</script>'));
});

test('update-plugin.sh: check fallback, atomic update + .bak, SHA-256 mismatch & HTML rejection', async () => {
  const env = createMockEnv();
  try {
    const pluginDir = path.join(env.rootDir, 'plugin');
    const targetFile = path.join(pluginDir, 'mihomo-plugin.js');
    const backupFile = `${targetFile}.bak`;
    fs.mkdirSync(pluginDir, { recursive: true });
    const oldContent = '// Version: v1.0.0\n//<script>\nvar OLD_PLUGIN = true;\n//</script>\n';
    fs.writeFileSync(targetFile, oldContent, 'utf8');

    const baseScriptEnv = {
      ...env.baseEnv,
      PLUGIN_DIR: pluginDir,
      PLUGIN_FILE: targetFile,
      PLUGIN_BACKUP_FILE: backupFile,
      PLUGIN_RELEASE_BASE: 'https://github.com/sdrpsps/UFI-mihomo/releases',
      PLUGIN_API_LATEST: 'https://mirror1.test/api-disabled',
      MIRROR_LIST: 'https://mirror1.test/ https://mirror2.test/ __DIRECT__',
    };

    // 1) check mode falls back from mirror1 (502) to mirror2
    const checkRes = await runAsync('sh', [updatePluginPath, 'check'], { env: baseScriptEnv });
    assert.equal(checkRes.status, 0, checkRes.stderr);
    const manifest = JSON.parse(checkRes.stdout) as { version: string; sha256: string };
    assert.equal(manifest.version, '9.9.0');
    assert.equal(manifest.sha256, env.mockPluginV990Sha);

    // 2) SHA-256 mismatch (v9.9.1) must fail and preserve existing file
    const badShaRes = await runAsync('sh', [updatePluginPath, 'update'], {
      env: { ...baseScriptEnv, CUSTOM_VERSION: 'v9.9.1' },
    });
    assert.equal(badShaRes.status, 3, 'SHA-256 mismatch must exit 3');
    assert.match(badShaRes.stdout, /SHA-256/);
    assert.equal(fs.readFileSync(targetFile, 'utf8'), oldContent, 'Existing plugin must not be overwritten on SHA mismatch');

    // 3) Invalid HTML structure (v9.9.2, even with matching SHA-256) must fail and preserve existing file
    const badHtmlRes = await runAsync('sh', [updatePluginPath, 'update'], {
      env: { ...baseScriptEnv, CUSTOM_VERSION: 'v9.9.2' },
    });
    assert.equal(badHtmlRes.status, 3, 'Invalid HTML payload must exit 3');
    assert.equal(fs.readFileSync(targetFile, 'utf8'), oldContent, 'Existing plugin must not be overwritten on invalid HTML');

    // 4) Valid update (latest -> v9.9.0) backs up old version and atomically replaces target
    const okRes = await runAsync('sh', [updatePluginPath, 'update'], { env: baseScriptEnv });
    assert.equal(okRes.status, 0, okRes.stdout + okRes.stderr);
    assert.equal(fs.readFileSync(targetFile, 'utf8'), env.mockPluginV990);
    assert.equal(fs.readFileSync(backupFile, 'utf8'), oldContent);
  } finally {
    env.cleanup();
  }
});

test('Frontend E2E: Plugin update dialog -> check -> online update -> rollback -> offline upload', async () => {
  const env = createMockEnv();
  try {
    const pluginDir = path.join(env.rootDir, 'plugin');
    const targetFile = path.join(pluginDir, 'mihomo-plugin.js');
    const backupFile = `${targetFile}.bak`;
    fs.mkdirSync(pluginDir, { recursive: true });
    const v1Content = '// Version: v1.0.0\n//<script>\nvar INITIAL_V1 = true;\n//</script>\n';
    fs.writeFileSync(targetFile, v1Content, 'utf8');

    const ui = await mountPluginHarness(env, { loaderActive: true });

    // 1) Open "更新插件" -> click "检查更新"
    await ui.getBtn('更新插件').click();
    const dlg = ui.fixedToasts.get('mihomo_plugin_update_dialog');
    assert.ok(dlg, 'Plugin update dialog must open');
    await mustQuery(dlg.el, '.check_plugin_update').click();
    assert.match(mustQuery(dlg.el, '.plugin_check_status').textContent, /发现新版本 v9\.9\.0/);

    // 2) Click "立即更新插件" -> dismiss reload prompt with "立即刷新"
    const updatePromise = mustQuery(dlg.el, '.start_plugin_update').click();
    const dismissTimer = setInterval(() => {
      const reloadDlg = ui.fixedToasts.get('mihomo_plugin_reload');
      if (reloadDlg) mustQuery(reloadDlg.el, '.ok').click();
    }, 100);
    await updatePromise;
    clearInterval(dismissTimer);

    assert.equal(fs.readFileSync(targetFile, 'utf8'), env.mockPluginV990);
    assert.equal(fs.readFileSync(backupFile, 'utf8'), v1Content);
    assert.equal(ui.reloadCount(), 1, 'Reload should trigger when user confirms in loader mode');

    // 3) Reopen dialog -> rollback button must exist -> click rollback
    await ui.getBtn('更新插件').click();
    const dlg2 = ui.fixedToasts.get('mihomo_plugin_update_dialog');
    assert.ok(dlg2, 'Plugin update dialog must reopen');
    const rbPromise = mustQuery(dlg2.el, '.rollback_plugin').click();
    const rbTimer = setInterval(() => {
      const reloadDlg = ui.fixedToasts.get('mihomo_plugin_reload');
      if (reloadDlg) mustQuery(reloadDlg.el, '.cancel').click();
    }, 100);
    await rbPromise;
    clearInterval(rbTimer);
    assert.equal(fs.readFileSync(targetFile, 'utf8'), v1Content, 'Rollback must restore .bak content');

    // 4) Offline upload: invalid file rejected
    const badFile = new File(['not javascript'], 'bad.js', { type: 'text/javascript' });
    await ui.pluginInput.onchange?.({ target: { files: [badFile] } });
    assert.ok(ui.toasts.some((t) => t.color === 'red' && t.msg.includes('无效的插件文件')));
    assert.equal(fs.readFileSync(targetFile, 'utf8'), v1Content);

    // 5) Offline upload: valid plugin replaces target and backs up old
    const goodUploadText = '// Version: v8.8.8\n//<script>\nvar OFFLINE_V8 = true;\n//</script>\n';
    const goodFile = new File([goodUploadText], 'mihomo-plugin-no-update.js', { type: 'text/javascript' });
    const upTimer = setInterval(() => {
      const reloadDlg = ui.fixedToasts.get('mihomo_plugin_reload');
      if (reloadDlg) mustQuery(reloadDlg.el, '.cancel').click();
    }, 100);
    await ui.pluginInput.onchange?.({ target: { files: [goodFile] } });
    clearInterval(upTimer);
    assert.equal(fs.readFileSync(targetFile, 'utf8'), goodUploadText);
    assert.equal(fs.readFileSync(backupFile, 'utf8'), v1Content);
  } finally {
    env.cleanup();
  }
});
