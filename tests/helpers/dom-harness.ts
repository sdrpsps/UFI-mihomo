import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { MockEnv } from './mock-env.ts';
import { pluginPath, runAsync } from './mock-env.ts';

export interface ToastEntry {
  msg: string;
  color: string;
}

export interface FixedToastModal {
  el: MockElement;
  close: () => void;
}

interface MockDocument {
  byId: Map<string, MockElement>;
  createElement: (tag: string) => MockElement;
  querySelector: (sel: string) => MockElement | null;
}

export class MockElement {
  tagName: string;
  id = '';
  className = '';
  classList: {
    _set: Set<string>;
    add: (...cs: string[]) => void;
    toggle: (c: string, force?: boolean) => boolean;
    contains: (c: string) => boolean;
  };
  style: { cssText: string; [key: string]: string } = { cssText: '' };
  children: MockElement[] = [];
  textContent = '';
  innerHTML = '';
  value = '';
  checked = false;
  src = '';
  accept = '';
  type = '';
  scrollTop = 0;
  scrollHeight = 0;
  onclick: ((ev: { target: MockElement }) => unknown) | null = null;
  onchange: ((ev: { target: MockElement | { files: File[] } }) => unknown) | null = null;
  oninput: ((ev: { target: MockElement }) => unknown) | null = null;
  _html = '';
  _doc: MockDocument | null = null;
  _byClass?: Map<string, MockElement>;

  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    const set = new Set<string>();
    this.classList = {
      _set: set,
      add: (...cs: string[]) => {
        cs.forEach((c) => set.add(c));
      },
      toggle: (c: string, force?: boolean) => {
        const next = force ?? !set.has(c);
        if (next) set.add(c);
        else set.delete(c);
        return next;
      },
      contains: (c: string) => set.has(c),
    };
  }

  append(...nodes: MockElement[]): void {
    this.children.push(...nodes);
  }

  appendChild(node: MockElement): MockElement {
    this.children.push(node);
    return node;
  }

  click(): unknown {
    if (this.onclick) return this.onclick({ target: this });
    return undefined;
  }

  insertAdjacentHTML(_pos: string, html: string): void {
    this._html += html;
    if (!this._doc) return;
    const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    for (const id of ids) {
      if (!this._doc.byId.has(id)) {
        const el = new MockElement('div');
        el.id = id;
        el._doc = this._doc;
        this._doc.byId.set(id, el);
      }
    }
  }

  querySelector(sel: string): MockElement | null {
    if (sel.startsWith('#')) return this._doc?.byId.get(sel.slice(1)) || null;
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      if (!this._byClass) this._byClass = new Map<string, MockElement>();
      let found = this._byClass.get(cls);
      if (!found) {
        found = new MockElement('div');
        found._doc = this._doc;
        this._byClass.set(cls, found);
      }
      return found;
    }
    return null;
  }

  querySelectorAll(sel: string): MockElement[] {
    if (sel === 'button') return this.children.filter((c) => c.tagName === 'BUTTON');
    return [];
  }

  remove(): void {
    if (this.id && this._doc?.byId.get(this.id) === this) {
      this._doc.byId.delete(this.id);
    }
  }
}

export interface PluginHarness {
  doc: MockDocument;
  toasts: ToastEntry[];
  fixedToasts: Map<string, FixedToastModal>;
  storage: Map<string, string>;
  getBtn: (label: string) => MockElement;
  coreInput: MockElement;
  configInput: MockElement;
  pluginInput: MockElement;
  reloadCount: () => number;
  getCustomHead: () => string;
}

export const mountPluginHarness = async (env: MockEnv): Promise<PluginHarness> => {
  const toasts: ToastEntry[] = [];
  const fixedToasts = new Map<string, FixedToastModal>();
  let uploadSeq = 0;
  let reloads = 0;

  const pluginJs = fs.readFileSync(pluginPath, 'utf8');
  const siblingBlock = [
    '<!-- [KANO_PLUGIN_START] 电信流量查询.js -->',
    '//<script>',
    'window.__SIBLING_PLUGIN__ = "保留不变";',
    '//</script>',
    '<!-- [KANO_PLUGIN_END] 电信流量查询.js -->',
  ].join('\n');
  let customHeadText = `${siblingBlock}\n\n\n\n<!-- [KANO_PLUGIN_START] mihomo-plugin.js -->\n${pluginJs.trim()}\n<!-- [KANO_PLUGIN_END] mihomo-plugin.js -->\n\n\n\n`;

  let anchor!: MockElement;
  const doc: MockDocument = {
    byId: new Map<string, MockElement>(),
    createElement(tag: string): MockElement {
      const el = new MockElement(tag);
      el._doc = doc;
      return el;
    },
    querySelector(sel: string): MockElement | null {
      if (sel === '.functions-container') return anchor;
      if (sel.startsWith('#')) return doc.byId.get(sel.slice(1)) || null;
      return null;
    },
  };
  anchor = doc.createElement('div');

  const store = new Map<string, string>();
  const mockFetch = async (url: string | URL, init: { method?: string; body?: FormData | string } = {}) => {
    const urlStr = String(url);
    if (urlStr.endsWith('/get_custom_head') && (!init.method || init.method === 'GET')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ text: customHeadText }),
      };
    }
    if (urlStr.endsWith('/set_custom_head') && init.method === 'POST' && typeof init.body === 'string') {
      const parsed = JSON.parse(init.body) as { text?: string };
      customHeadText = typeof parsed.text === 'string' ? parsed.text : '';
      return {
        ok: true,
        status: 200,
        json: async () => ({ result: 'success' }),
      };
    }
    if (urlStr.endsWith('/upload_img') && init.method === 'POST' && init.body instanceof FormData) {
      uploadSeq += 1;
      const file = init.body.get('file') as File;
      const buf = Buffer.from(await file.arrayBuffer());
      const fname = `upload_${Date.now()}_${uploadSeq}.bin`;
      fs.mkdirSync(path.join(env.uploadRoot, 'uploads'), { recursive: true });
      fs.writeFileSync(path.join(env.uploadRoot, 'uploads', fname), buf);
      return {
        ok: true,
        status: 200,
        json: async () => ({ url: `/uploads/${fname}` }),
      };
    }
    throw new Error(`Unexpected fetch: ${urlStr}`);
  };

  const sandboxGlobals: Record<string, unknown> = {
    window: {
      UFI_DATA: { lan_ipaddr: '192.168.0.1' },
      location: {
        reload: () => {
          reloads += 1;
        },
      },
      __MIHOMO_PLUGIN_CONFIG__: {
        ROOT: env.rootDir,
        LOG: env.baseEnv.LOG,
        SUB_LOG: env.baseEnv.SUB_LOG,
        INSTALL_LOG: env.baseEnv.INSTALL_LOG,
        PLUGIN_LOG: env.baseEnv.PLUGIN_LOG,
        BOOT: path.join(env.tmpDir, 'ufi_tools_boot.sh'),
        CURL: env.baseEnv.CURL,
        UPLOAD_ROOT: env.uploadRoot,
        GITHUB_RELEASE_BASE: 'https://github.com/MetaCubeX/mihomo/releases',
        GITHUB_API_LATEST: 'https://mirror1.test/api-disabled',
        PLUGIN_RELEASE_BASE: 'https://github.com/sdrpsps/UFI-mihomo/releases',
        PLUGIN_API_LATEST: 'https://mirror1.test/plugin-api-disabled',
        MIRROR_PRESETS: [
          { label: 'Mirror 1 (Failing 502)', value: 'https://mirror1.test/' },
          { label: 'Mirror 2 (Working)', value: 'https://mirror2.test/' },
          { label: '自定义镜像源…', value: 'custom' },
        ],
      },
    },
    document: doc,
    UFI_DATA: { lan_ipaddr: '192.168.0.1' },
    KANO_baseURL: '/api',
    common_headers: {},
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k) ?? null : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
    createToast: (msg: string, color = '') => {
      toasts.push({ msg: String(msg), color });
    },
    createFixedToast: (id: string, html: string) => {
      const el = doc.createElement('div');
      el._html = html;
      const modal: FixedToastModal = { el, close: () => { fixedToasts.delete(id); } };
      fixedToasts.set(id, modal);
      return modal;
    },
    collapseGen: () => {},
    // Match real UFI-TOOLS v4.1.5 /api/root_shell behavior: HTTP 200 always sets success:true regardless of shell exit code!
    runShellWithRoot: async (cmd: string) => {
      const res = await runAsync('sh', ['-c', cmd], { env: env.baseEnv, timeout: 30000 });
      const content = `${res.stdout || ''}${res.stderr || ''}`;
      return { success: true, content };
    },
    fetch: mockFetch,
    FormData: globalThis.FormData,
    File: globalThis.File,
    Blob: globalThis.Blob,
    URL: globalThis.URL,
    URLSearchParams: globalThis.URLSearchParams,
    TextEncoder: globalThis.TextEncoder,
    TextDecoder: globalThis.TextDecoder,
    btoa: globalThis.btoa,
    atob: globalThis.atob,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };

  const scriptMatch = pluginJs.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'mihomo-plugin.js must contain <script>...</script>');
  const keys = Object.keys(sandboxGlobals);
  const runner = new Function(...keys, scriptMatch[1]) as (...args: unknown[]) => unknown;
  runner(...keys.map((k) => sandboxGlobals[k]));

  await new Promise((r) => setTimeout(r, 300));
  const actionsBox = doc.querySelector('#mihomo_actions');
  assert.ok(actionsBox, 'Plugin must mount #mihomo_actions');

  const getBtn = (label: string): MockElement => {
    const btn = actionsBox.children.find((c) => c.tagName === 'BUTTON' && c.textContent === label);
    assert.ok(btn, `Button "${label}" must exist`);
    return btn;
  };
  const coreInput = actionsBox.children.find((c) => c.tagName === 'INPUT' && c.accept === '.gz,*/*');
  assert.ok(coreInput, 'coreInput must exist');
  const configInput = actionsBox.children.find((c) => c.tagName === 'INPUT' && c.accept.includes('.yaml'));
  assert.ok(configInput, 'configInput must exist');
  const pluginInput = actionsBox.children.find((c) => c.tagName === 'INPUT' && c.accept.includes('.js'));
  assert.ok(pluginInput, 'pluginInput must exist');

  return {
    doc,
    toasts,
    fixedToasts,
    storage: store,
    getBtn,
    coreInput,
    configInput,
    pluginInput,
    reloadCount: () => reloads,
    getCustomHead: () => customHeadText,
  };
};
