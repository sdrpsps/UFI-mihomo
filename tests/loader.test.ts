import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createMockEnv, loaderPath, pluginPath, runAsync } from './helpers/mock-env.ts';

interface LoaderTestContext {
  context: vm.Context;
  toasts: Array<{ msg: string; color: string }>;
  removedIds: string[];
  getMountedText: () => string;
}

const runLoaderInVm = (env: ReturnType<typeof createMockEnv>): LoaderTestContext => {
  const toasts: Array<{ msg: string; color: string }> = [];
  const removedIds: string[] = [];
  const byId = new Map<string, Record<string, unknown>>();
  let mountedHtml = '';

  const makeEl = (tag = 'div', id = ''): Record<string, unknown> => ({
    tagName: tag.toUpperCase(),
    id,
    className: '',
    textContent: '',
    innerHTML: '',
    style: {},
    children: [] as unknown[],
    classList: { add: () => {}, toggle: () => false, contains: () => false },
    append(...nodes: unknown[]) { (this.children as unknown[]).push(...nodes); },
    appendChild(n: unknown) { (this.children as unknown[]).push(n); return n; },
    insertAdjacentHTML(_pos: string, html: string) {
      mountedHtml += html;
      for (const m of html.matchAll(/id="([^"]+)"/g)) {
        if (!byId.has(m[1])) byId.set(m[1], makeEl('div', m[1]));
      }
    },
    querySelector(sel: string) { return sel.startsWith('#') ? byId.get(sel.slice(1)) || null : null; },
    querySelectorAll() { return []; },
    remove() {
      if (id) {
        removedIds.push(id);
        byId.delete(id);
      }
    },
  });

  const anchor = makeEl('div');
  const document = {
    head: makeEl('head'),
    createElement: (tag: string) => makeEl(tag),
    querySelector: (sel: string) => {
      if (sel === '.functions-container') return anchor;
      if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
      return null;
    },
  };

  const sandbox: Record<string, unknown> = {
    document,
    UFI_DATA: { lan_ipaddr: '192.168.0.1' },
    KANO_baseURL: '/api',
    common_headers: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    createToast: (msg: string, color = '') => { toasts.push({ msg: String(msg), color }); },
    createFixedToast: (_id: string, html: string) => ({ el: makeEl('div'), html, close: () => {} }),
    collapseGen: () => {},
    runShellWithRoot: async (cmd: string) => {
      const res = await runAsync('sh', ['-c', cmd], { env: env.baseEnv, timeout: 30000 });
      return { success: true, content: `${res.stdout || ''}${res.stderr || ''}` };
    },
    TextDecoder,
    TextEncoder,
    atob,
    btoa,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    URLSearchParams,
    console,
  };
  sandbox.window = sandbox;
  sandbox.__MIHOMO_PLUGIN_CONFIG__ = {
    ROOT: env.rootDir,
    LOG: env.baseEnv.LOG,
    SUB_LOG: env.baseEnv.SUB_LOG,
    INSTALL_LOG: env.baseEnv.INSTALL_LOG,
    PLUGIN_LOG: env.baseEnv.PLUGIN_LOG,
    BOOT: path.join(env.tmpDir, 'ufi_tools_boot.sh'),
    CURL: env.baseEnv.CURL,
    UPLOAD_ROOT: env.uploadRoot,
    PLUGIN_RELEASE_BASE: 'https://github.com/sdrpsps/UFI-mihomo/releases',
    PLUGIN_API_LATEST: 'https://mirror1.test/plugin-api-disabled',
    MIRROR_PRESETS: [
      { label: 'Mirror 1 (502)', value: 'https://mirror1.test/' },
      { label: 'Mirror 2 (OK)', value: 'https://mirror2.test/' },
    ],
  };

  const context = vm.createContext(sandbox);
  const loaderJs = fs.readFileSync(loaderPath, 'utf8');
  const scriptMatch = loaderJs.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'mihomo-plugin-auto-update.js must contain <script>...</script>');
  vm.runInContext(scriptMatch[1], context);

  return { context, toasts, removedIds, getMountedText: () => mountedHtml };
};

test('Loader happy path: loads device mihomo-plugin.js via Base64+UTF-8 and mounts plugin', async () => {
  const env = createMockEnv();
  try {
    const pluginDir = path.join(env.rootDir, 'plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.copyFileSync(pluginPath, path.join(pluginDir, 'mihomo-plugin.js'));

    const vmRun = runLoaderInVm(env);
    await new Promise((r) => setTimeout(r, 500));

    assert.equal(vmRun.context.__MIHOMO_LOADER_ACTIVE__, true);
    assert.equal(vmRun.context.__MIHOMO_LOADER_FALLBACK__, false);
    assert.match(vmRun.getMountedText(), /id="KANO_MIHOMO"/);
    const actionsBox = (vmRun.context.document as { querySelector: (s: string) => { children: Array<{ textContent: string }> } | null }).querySelector('#mihomo_actions');
    assert.ok(actionsBox, '#mihomo_actions should be mounted');
    assert.ok(
      actionsBox.children.some((c) => c.textContent === '更新插件'),
      'UTF-8 Chinese button labels must decode intact',
    );
  } finally {
    env.cleanup();
  }
});

test('Loader fallback: cleans up partial DOM and falls back to .bak when primary throws', async () => {
  const env = createMockEnv();
  try {
    const pluginDir = path.join(env.rootDir, 'plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    const brokenPrimary = [
      '// Version: v9.0.0-broken',
      '//<script>',
      'window.__MIHOMO_PLUGIN_BOOT__ = (async () => {',
      '  document.querySelector(".functions-container").insertAdjacentHTML("afterend", "<div id=\\"KANO_MIHOMO\\">stale</div>");',
      '  const err = new Error("boom after partial mount");',
      '  window.__MIHOMO_PLUGIN_BOOT_ERROR__ = err;',
      '  throw err;',
      '})();',
      '//</script>',
    ].join('\n');
    const healthyBackup = [
      '// Version: v1.0.0-bak',
      '//<script>',
      'window.__BACKUP_MOUNTED__ = "回滚成功";',
      'if (window.__MIHOMO_LOADER_FALLBACK__) createToast("fallback active", "red");',
      '//</script>',
    ].join('\n');
    fs.writeFileSync(path.join(pluginDir, 'mihomo-plugin.js'), brokenPrimary, 'utf8');
    fs.writeFileSync(path.join(pluginDir, 'mihomo-plugin.js.bak'), healthyBackup, 'utf8');

    const vmRun = runLoaderInVm(env);
    await new Promise((r) => setTimeout(r, 500));

    assert.equal(vmRun.context.__MIHOMO_LOADER_FALLBACK__, true);
    assert.ok(vmRun.removedIds.includes('KANO_MIHOMO'), 'Stale partial #KANO_MIHOMO must be removed before fallback');
    assert.equal(vmRun.context.__BACKUP_MOUNTED__, '回滚成功');
  } finally {
    env.cleanup();
  }
});

test('Loader first-run bootstrap: downloads plugin via mirror fallback, verifies SHA-256 & executes', async () => {
  const env = createMockEnv();
  try {
    const vmRun = runLoaderInVm(env);
    await new Promise((r) => setTimeout(r, 800));

    const savedPath = path.join(env.rootDir, 'plugin', 'mihomo-plugin.js');
    assert.ok(fs.existsSync(savedPath), 'Bootstrap must save mihomo-plugin.js to device');
    assert.equal(fs.readFileSync(savedPath, 'utf8'), env.mockPluginV990);
    assert.equal(vmRun.context.__MOCK_PLUGIN_LOADED__, 'v9.9.0-中文测试');
    assert.ok(env.getHits().some((h) => h.startsWith('https://mirror1.test/')), 'Should try Mirror 1 first');
    assert.ok(env.getHits().some((h) => h.startsWith('https://mirror2.test/')), 'Should fall back to Mirror 2');
  } finally {
    env.cleanup();
  }
});
