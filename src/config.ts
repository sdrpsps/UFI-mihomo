export const ENV: PluginEnvConfig = (typeof window !== 'undefined' && window.__MIHOMO_PLUGIN_CONFIG__) || {};

export const ROOT = ENV.ROOT || '/data/mihomo';
export const BIN = `${ROOT}/bin/mihomo`;
export const CONFIG_DIR = `${ROOT}/config`;
export const CONFIG = `${CONFIG_DIR}/config.yaml`;
export const SUB_CONFIG = `${CONFIG_DIR}/subscriptions.json`;
export const INSTALL_CONFIG = `${CONFIG_DIR}/install.json`;
export const SUB_DIR = `${ROOT}/subscriptions`;
export const DASHBOARD_DIR = `${CONFIG_DIR}/ui`;
export const SERVICE = `${ROOT}/scripts/mihomo.service`;
export const UPDATE_SUB_SCRIPT_PATH = `${ROOT}/scripts/update-sub.sh`;
export const SUB_STATUS_FILE = `${ROOT}/run/sub_status.json`;
export const LOG_DIR = `${ROOT}/logs`;
export const LOG = ENV.LOG || `${LOG_DIR}/mihomo.log`;
export const SUB_LOG = ENV.SUB_LOG || `${LOG_DIR}/sub.log`;
export const INSTALL_LOG = ENV.INSTALL_LOG || `${LOG_DIR}/install.log`;
export const PLUGIN_LOG = ENV.PLUGIN_LOG || `${LOG_DIR}/plugin-update.log`;
export const PLUGIN_DIR = `${ROOT}/plugin`;
export const PLUGIN_FILE = `${PLUGIN_DIR}/mihomo-plugin.js`;
export const PLUGIN_BACKUP_FILE = `${PLUGIN_FILE}.bak`;
export const BOOT = ENV.BOOT || '/sdcard/ufi_tools_boot.sh';
export const CURL = ENV.CURL || '/data/data/com.minikano.f50_sms/files/curl';
export const UPLOAD_ROOT = ENV.UPLOAD_ROOT || '/data/data/com.minikano.f50_sms/files';
export const API_PORT = ENV.API_PORT || 9090;
export const MIXED_PORT = ENV.MIXED_PORT || 7890;
export const TPROXY_PORT = ENV.TPROXY_PORT || 7893;
export const DNS_PORT = ENV.DNS_PORT || 1053;
export const PLUGIN_VERSION: string = __PLUGIN_VERSION__;
export const PLUGIN_REPO = ENV.PLUGIN_REPO || 'sdrpsps/UFI-mihomo';
export const PLUGIN_RELEASE_BASE = ENV.PLUGIN_RELEASE_BASE || `https://github.com/${PLUGIN_REPO}/releases`;
export const PLUGIN_API_LATEST = ENV.PLUGIN_API_LATEST || `https://api.github.com/repos/${PLUGIN_REPO}/releases/latest`;
export const GITHUB_RELEASE_BASE = ENV.GITHUB_RELEASE_BASE || 'https://github.com/MetaCubeX/mihomo/releases';
export const GITHUB_API_LATEST = ENV.GITHUB_API_LATEST || 'https://api.github.com/repos/MetaCubeX/mihomo/releases/latest';
export const ZASHBOARD_RAW_URL = 'https://github.com/Zephyruso/zashboard/releases/latest/download/dist.zip';

export const MIRROR_PRESETS: MirrorPreset[] = ENV.MIRROR_PRESETS || [
  { label: 'gh-proxy.org（推荐）', value: 'https://gh-proxy.org/' },
  { label: 'ghfast.top', value: 'https://ghfast.top/' },
  { label: 'ghproxy.net', value: 'https://ghproxy.net/' },
  { label: 'mirror.ghproxy.com', value: 'https://mirror.ghproxy.com/' },
  { label: '直连 GitHub（无镜像）', value: '' },
  { label: '自定义镜像源…', value: 'custom' },
];

export const normalizeMirrorPrefix = (raw = ''): string => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
};

export const applyMirror = (url: string, mirrorPrefix = ''): string => {
  const prefix = normalizeMirrorPrefix(mirrorPrefix);
  return prefix ? `${prefix}${url}` : url;
};

export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const randomString = (length = 16): string => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let value = '';
  for (let i = 0; i < length; i++) value += chars[Math.floor(Math.random() * chars.length)];
  return value;
};

export const escapeHtml = (value: unknown = ''): string => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

export const shQuote = (value: unknown = ''): string => `'${String(value).replaceAll("'", `'"'"'`)}'`;

export const utf8ToBase64 = (value: string): string => {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

export const lsGet = (key: string, fallback = ''): string => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
};

export const lsSet = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
};

export const formatBytes = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
};
