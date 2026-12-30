import esbuild from 'esbuild';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { MockElement } from './helpers/dom-harness.ts';
import { mountPluginHarness } from './helpers/dom-harness.ts';
import { createMockEnv, pluginPath, repoRoot, runAsync, updatePluginPath } from './helpers/mock-env.ts';

const mustQuery = (el: MockElement, sel: string): MockElement => {
  const found = el.querySelector(sel);
  assert.ok(found, `Expected element matching ${sel}`);
  return found;
};

const loadPluginUpdateModule = async () => {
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
  return (await import(dataUrl)) as {
    compareSemver: (a: string, b: string) => number;
    extractPluginScript: (src: string) => string | null;
    replaceMihomoPluginInCustomHead: (
      customHead: string,
      nextSource: string,
    ) => { ok: boolean; nextCustomHead?: string; previousContent?: string; pluginName?: string; error?: string };
  };
};

test('compareSemver & extractPluginScript work accurately', async () => {
  const mod = await loadPluginUpdateModule();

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

test('replaceMihomoPluginInCustomHead preserves siblings, handles $& safely, normalizes legacy names & guards edge cases', async () => {
  const mod = await loadPluginUpdateModule();
  const sibling = '<!-- [KANO_PLUGIN_START] 电信流量查询.js -->\n//<script>\nconst s = "keep";\n//</script>\n<!-- [KANO_PLUGIN_END] 电信流量查询.js -->';
  const oldMihomo = '// [UFI-MIHOMO-PLUGIN]\n// Version: v1.0.0\n//<script>\nconst oldVal = 1;\n//</script>';
  const nextMihomo = '// [UFI-MIHOMO-PLUGIN]\n// Version: v2.0.0\n//<script>\nconst tricky = "$& $\' $1";\n//</script>\n';

  // 1) Normal replacement preserves sibling byte-for-byte and keeps special $ sequences verbatim
  const head1 = `${sibling}\n\n\n\n<!-- [KANO_PLUGIN_START] mihomo-plugin.js -->\n${oldMihomo}\n<!-- [KANO_PLUGIN_END] mihomo-plugin.js -->\n\n\n\n`;
  const r1 = mod.replaceMihomoPluginInCustomHead(head1, nextMihomo);
  assert.equal(r1.ok, true);
  assert.equal(r1.pluginName, 'mihomo-plugin.js');
  assert.equal(r1.previousContent, oldMihomo);
  assert.ok(r1.nextCustomHead?.startsWith(sibling));
  assert.ok(r1.nextCustomHead?.includes('const tricky = "$& $\' $1";'));

  // 2) Normalizes legacy auto-update / no-update names to mihomo-plugin.js
  for (const legacyName of ['mihomo-plugin-auto-update.js', 'mihomo-plugin-no-update.js']) {
    const legacyHead = `<!-- [KANO_PLUGIN_START] ${legacyName} -->\n${oldMihomo}\n<!-- [KANO_PLUGIN_END] ${legacyName} -->`;
    const rl = mod.replaceMihomoPluginInCustomHead(legacyHead, nextMihomo);
    assert.equal(rl.ok, true);
    assert.equal(rl.pluginName, 'mihomo-plugin.js');
    assert.ok(rl.nextCustomHead?.includes('[KANO_PLUGIN_START] mihomo-plugin.js'));
    assert.ok(rl.nextCustomHead?.includes('[KANO_PLUGIN_END] mihomo-plugin.js'));
  }

  // 3) Preserves custom plugin name
  const customHead = `<!-- [KANO_PLUGIN_START] my-mihomo-custom.js -->\n${oldMihomo}\n<!-- [KANO_PLUGIN_END] my-mihomo-custom.js -->`;
  const rc = mod.replaceMihomoPluginInCustomHead(customHead, nextMihomo);
  assert.equal(rc.ok, true);
  assert.equal(rc.pluginName, 'my-mihomo-custom.js');

  // 4) Ignores disabled mihomo block when one enabled mihomo block exists
  const disabledBlock = `<!-- [KANO_PLUGIN_START] old.js -->\n<!-- [kano_disabled]\n${oldMihomo}\n[kano_disabled] -->\n<!-- [KANO_PLUGIN_END] old.js -->`;
  const mixedHead = `${disabledBlock}\n<!-- [KANO_PLUGIN_START] mihomo-plugin.js -->\n${oldMihomo}\n<!-- [KANO_PLUGIN_END] mihomo-plugin.js -->`;
  const rm = mod.replaceMihomoPluginInCustomHead(mixedHead, nextMihomo);
  assert.equal(rm.ok, true);
  assert.ok(rm.nextCustomHead?.includes(disabledBlock), 'Disabled block must remain untouched');

  // 5) Rejects duplicate enabled mihomo blocks
  const dupHead = `<!-- [KANO_PLUGIN_START] a.js -->\n${oldMihomo}\n<!-- [KANO_PLUGIN_END] a.js -->\n<!-- [KANO_PLUGIN_START] b.js -->\n${oldMihomo}\n<!-- [KANO_PLUGIN_END] b.js -->`;
  const rd = mod.replaceMihomoPluginInCustomHead(dupHead, nextMihomo);
  assert.equal(rd.ok, false);
  assert.match(rd.error || '', /多个已启用/);

  // 6) Rejects missing mihomo block when other plugins exist
  const rmMissing = mod.replaceMihomoPluginInCustomHead(sibling, nextMihomo);
  assert.equal(rmMissing.ok, false);
  assert.match(rmMissing.error || '', /未在 UFI Tools/);

  // 7) Supports single raw mihomo plugin with no block markers
  const rawRes = mod.replaceMihomoPluginInCustomHead(oldMihomo, nextMihomo);
  assert.equal(rawRes.ok, true);
  assert.equal(rawRes.previousContent, oldMihomo);
  assert.equal(rawRes.nextCustomHead, `${nextMihomo.trim()}\n`);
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

test('Frontend E2E: In-place UFI Tools plugin update -> check -> online update -> rollback -> offline upload', async () => {
  const env = createMockEnv();
  try {
    const pluginDir = path.join(env.rootDir, 'plugin');
    const targetFile = path.join(pluginDir, 'mihomo-plugin.js');
    const backupFile = `${targetFile}.bak`;
    const initialPluginText = fs.readFileSync(pluginPath, 'utf8').trim();
    const siblingSnippet = '<!-- [KANO_PLUGIN_START] 电信流量查询.js -->\n//<script>\nwindow.__SIBLING_PLUGIN__ = "保留不变";\n//</script>\n<!-- [KANO_PLUGIN_END] 电信流量查询.js -->';

    const ui = await mountPluginHarness(env);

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
    assert.equal(fs.readFileSync(backupFile, 'utf8'), initialPluginText, 'Previous plugin must be backed up to .bak');
    assert.ok(ui.getCustomHead().includes(siblingSnippet), 'Sibling plugin must be preserved byte-for-byte on online update');
    assert.ok(ui.getCustomHead().includes(env.mockPluginV990.trim()), 'Updated plugin must be written into UFI Tools custom_head');
    assert.equal(ui.reloadCount(), 1, 'Reload should trigger when user confirms');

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
    assert.ok(ui.getCustomHead().includes(siblingSnippet), 'Sibling plugin must be preserved byte-for-byte on rollback');
    assert.ok(ui.getCustomHead().includes(initialPluginText), 'Rollback must restore .bak content into UFI Tools custom_head');

    // 4) Offline upload: invalid file rejected
    const badFile = new File(['not javascript'], 'bad.js', { type: 'text/javascript' });
    await ui.pluginInput.onchange?.({ target: { files: [badFile] } });
    assert.ok(ui.toasts.some((t) => t.color === 'red' && t.msg.includes('无效的插件文件')));
    assert.ok(ui.getCustomHead().includes(initialPluginText));

    // 5) Offline upload: valid plugin replaces mihomo block in custom_head and backs up old
    const goodUploadText = '// [UFI-MIHOMO-PLUGIN]\n// Version: v8.8.8\n//<script>\nvar OFFLINE_V8 = true;\n//</script>\n';
    const goodFile = new File([goodUploadText], 'mihomo-plugin.js', { type: 'text/javascript' });
    const upTimer = setInterval(() => {
      const reloadDlg = ui.fixedToasts.get('mihomo_plugin_reload');
      if (reloadDlg) mustQuery(reloadDlg.el, '.cancel').click();
    }, 100);
    await ui.pluginInput.onchange?.({ target: { files: [goodFile] } });
    clearInterval(upTimer);
    assert.ok(ui.getCustomHead().includes(siblingSnippet), 'Sibling plugin must be preserved byte-for-byte on offline upload');
    assert.ok(ui.getCustomHead().includes(goodUploadText.trim()), 'Offline upload must update UFI Tools custom_head');
    assert.equal(fs.readFileSync(backupFile, 'utf8'), initialPluginText);
  } finally {
    env.cleanup();
  }
});
