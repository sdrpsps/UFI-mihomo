interface MirrorPreset {
  label: string;
  value: string;
}

interface PluginEnvConfig {
  ROOT?: string;
  LOG?: string;
  SUB_LOG?: string;
  INSTALL_LOG?: string;
  PLUGIN_LOG?: string;
  BOOT?: string;
  CURL?: string;
  UPLOAD_ROOT?: string;
  API_PORT?: number;
  MIXED_PORT?: number;
  TPROXY_PORT?: number;
  DNS_PORT?: number;
  GITHUB_RELEASE_BASE?: string;
  GITHUB_API_LATEST?: string;
  PLUGIN_REPO?: string;
  PLUGIN_RELEASE_BASE?: string;
  PLUGIN_API_LATEST?: string;
  MIRROR_PRESETS?: MirrorPreset[];
}

interface PluginManifest {
  schemaVersion: number;
  version: string;
  tag: string;
  file: string;
  size: number;
  sha256: string;
  loaderFile?: string;
  loaderSize?: number;
  loaderSha256?: string;
}

interface ShellResult {
  success: boolean;
  content?: string;
  exitCode?: number;
}

interface InstallSettings {
  mirrorPreset: string;
  customMirror: string;
  version: string;
  directUrl: string;
}

interface SubscriptionConfig {
  url?: string;
  ua?: string;
  autoPatch?: boolean;
  autoUpdate?: boolean;
  intervalHours?: number;
}

interface SubscriptionStatus {
  status?: string;
  message?: string;
  proxies?: number;
  timestamp?: number;
  updatedAt?: string;
}

interface FixedToastHandle {
  el: HTMLElement;
  close: () => void;
}

interface BackgroundTaskProgress {
  meta: string;
  logText: string;
  lastLog: string;
  elapsedSec: number;
  barEl: HTMLElement;
  statusEl: HTMLElement;
  detailEl: HTMLElement | null;
}

interface BackgroundTaskOptions {
  modalId: string;
  lockKey: string;
  title: string;
  initialStatus?: string;
  initialLog?: string;
  initialBarWidth?: string;
  detailHtml?: string;
  maxWidth?: string;
  logHeight?: string;
  logMaxHeight?: string;
  logPath: string;
  pidPath: string;
  rcPath: string;
  scriptPath: string;
  scriptBody: string;
  pollIntervalMs?: number;
  timeoutMs?: number;
  launchTimeoutMs?: number;
  pollTimeoutMs?: number;
  extraPollShell?: string;
  onPoll?: (ctx: BackgroundTaskProgress) => boolean | void;
  onSuccess?: (ctx: { barEl: HTMLElement; statusEl: HTMLElement; close: () => void }) => Promise<void> | void;
  onFailure?: (rc: number, lastLog: string) => void;
  successStatusText?: string;
}

interface BackgroundTaskResult {
  ok: boolean;
  exitCode: number;
  lastLog: string;
  busy?: boolean;
}

interface Window {
  UFI_DATA?: { lan_ipaddr?: string };
  __MIHOMO_PLUGIN_CONFIG__?: PluginEnvConfig;
  __MIHOMO_LOADER_ACTIVE__?: boolean;
  __MIHOMO_LOADER_VERSION__?: string;
  __MIHOMO_LOADER_FALLBACK__?: boolean;
  __MIHOMO_PLUGIN_BOOT__?: Promise<void>;
  __MIHOMO_PLUGIN_BOOT_ERROR__?: unknown;
}

declare const __PLUGIN_VERSION__: string;
declare const __SERVICE_SCRIPT_B64__: string;
declare const __UPDATE_SUB_SCRIPT_B64__: string;
declare const __INSTALL_CORE_SCRIPT_B64__: string;
declare const __UPDATE_PLUGIN_SCRIPT_B64__: string;

declare const UFI_DATA: { lan_ipaddr: string };
declare const KANO_baseURL: string;
declare const common_headers: Record<string, string>;

declare function runShellWithRoot(command: string, timeout?: number): Promise<ShellResult>;
declare function createToast(message: string, color?: string): void;
declare function createFixedToast(id: string, html: string, bg?: string): FixedToastHandle;
declare function collapseGen(btnSel: string, boxSel: string, targetSel: string, onToggle?: () => void): void;
