import {
  CURL,
  MIRROR_PRESETS,
  MIXED_PORT,
  PLUGIN_API_LATEST,
  PLUGIN_BACKUP_FILE,
  PLUGIN_DIR,
  PLUGIN_FILE,
  PLUGIN_LOG,
  PLUGIN_RELEASE_BASE,
  PLUGIN_VERSION,
  ROOT,
  escapeHtml,
  formatBytes,
  shQuote,
} from './config';
import { INIT_DIRS_SH, UPDATE_PLUGIN_SCRIPT_B64 } from './embedded';
import {
  buildMirrorCandidates,
  readInstallSettings,
  resolveActiveMirror,
  saveInstallSettings,
} from './install';
import { requireRoot, shell, uploadFileToDevice } from './shell';
import { runBackgroundTask } from './task-runner';
import { confirmDialog } from './ui/dialogs';
import { ensurePluginStyles } from './ui/styles';

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  pre: string[];
}

const parseSemver = (raw: string): ParsedSemver | null => {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  const m = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split('.') : [],
  };
};

export const compareSemver = (a: string, b: string): number => {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return String(a).localeCompare(String(b));
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.pre.length && !pb.pre.length) return 0;
  if (!pa.pre.length) return 1;
  if (!pb.pre.length) return -1;
  const maxLen = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < maxLen; i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xNum = /^\d+$/.test(x);
    const yNum = /^\d+$/.test(y);
    if (xNum && yNum) return Number(x) > Number(y) ? 1 : -1;
    if (xNum) return -1;
    if (yNum) return 1;
    return x > y ? 1 : -1;
  }
  return 0;
};

export const extractPluginScript = (source: string): string | null => {
  if (!source || typeof source !== 'string') return null;
  const head = source.trimStart().slice(0, 64).toLowerCase();
  if (head.startsWith('<html') || head.startsWith('<!doctype')) return null;
  const match = source.match(/<[s]cript>([\s\S]*?)<\/[s]cript>/);
  if (!match || !match[1].trim()) return null;
  try {
    new Function(match[1]);
  } catch {
    return null;
  }
  return match[1];
};

export interface DevicePluginInfo {
  hasPrimary: boolean;
  primaryVersion: string;
  hasBackup: boolean;
  backupVersion: string;
}

export const readDevicePluginInfo = async (): Promise<DevicePluginInfo> => {
  const res = await shell(`
    HAS_PRIMARY=0; PRIMARY_VER=""; HAS_BACKUP=0; BACKUP_VER=""
    if test -s ${shQuote(PLUGIN_FILE)}; then
      HAS_PRIMARY=1
      PRIMARY_VER=$(sed -n 's|^// Version:[[:space:]]*\\([^[:space:]]*\\).*|\\1|p' ${shQuote(PLUGIN_FILE)} | head -n 1)
    fi
    if test -s ${shQuote(PLUGIN_BACKUP_FILE)}; then
      HAS_BACKUP=1
      BACKUP_VER=$(sed -n 's|^// Version:[[:space:]]*\\([^[:space:]]*\\).*|\\1|p' ${shQuote(PLUGIN_BACKUP_FILE)} | head -n 1)
    fi
    printf 'HAS_PRIMARY=%s\\nPRIMARY_VER=%s\\nHAS_BACKUP=%s\\nBACKUP_VER=%s\\n' "$HAS_PRIMARY" "$PRIMARY_VER" "$HAS_BACKUP" "$BACKUP_VER"
  `);
  const out = res.content || '';
  return {
    hasPrimary: /^HAS_PRIMARY=1$/m.test(out),
    primaryVersion: (out.match(/^PRIMARY_VER=(.*)$/m) || [])[1]?.trim() || '',
    hasBackup: /^HAS_BACKUP=1$/m.test(out),
    backupVersion: (out.match(/^BACKUP_VER=(.*)$/m) || [])[1]?.trim() || '',
  };
};

const joinToken = (...parts: string[]): string => parts.join('');
const KANO_START_TOKEN = joinToken('[', 'KANO_PLUGIN_START', ']');
const KANO_END_TOKEN = joinToken('[', 'KANO_PLUGIN_END', ']');
const KANO_DISABLED_TOKEN = joinToken('[', 'kano_disabled', ']');
const HTML_COMMENT_OPEN = joinToken('<!', '--');
const HTML_COMMENT_CLOSE = joinToken('--', '>');
const MIHOMO_IDENTITY_TOKEN = joinToken('// [', 'UFI-MIHOMO-PLUGIN', ']');
const LEGACY_LOADER_TOKEN = joinToken('__MIHOMO_', 'LOADER_ACTIVE__');

const extractVersionFromSource = (source: string): string => {
  const m = String(source || '').match(/^\/\/\s*Version:\s*([^\s]+)/m);
  return m ? m[1].trim() : '';
};

const isMihomoPluginContent = (content: string): boolean => (
  content.includes(MIHOMO_IDENTITY_TOKEN)
  || content.includes('id="KANO_MIHOMO"')
  || content.includes('#KANO_MIHOMO')
  || content.includes('Unofficial Mihomo (Clash Meta) plugin')
  || content.includes(LEGACY_LOADER_TOKEN)
);

export interface ReplaceCustomHeadResult {
  ok: boolean;
  nextCustomHead?: string;
  previousContent?: string;
  pluginName?: string;
  error?: string;
}

export const replaceMihomoPluginInCustomHead = (
  customHead: string,
  nextSource: string,
): ReplaceCustomHeadResult => {
  const raw = String(customHead || '');
  const trimmedNext = String(nextSource || '').trim();
  const blockRe = new RegExp(
    HTML_COMMENT_OPEN
      + '\\s*\\' + joinToken('[', 'KANO_PLUGIN_START', '\\]') + '\\s*(.*?)\\s*'
      + HTML_COMMENT_CLOSE
      + '([\\s\\S]*?)'
      + HTML_COMMENT_OPEN
      + '\\s*\\' + joinToken('[', 'KANO_PLUGIN_END', '\\]') + '\\s*\\1\\s*'
      + HTML_COMMENT_CLOSE,
    'g',
  );

  interface ParsedBlock {
    name: string;
    content: string;
    start: number;
    end: number;
    disabled: boolean;
  }

  const blocks: ParsedBlock[] = [];
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(raw)) !== null) {
    blocks.push({
      name: match[1].trim(),
      content: match[2].trim(),
      start: match.index,
      end: match.index + match[0].length,
      disabled: match[2].includes(KANO_DISABLED_TOKEN),
    });
  }

  if (blocks.length > 0) {
    const matched = blocks.filter((b) => !b.disabled && isMihomoPluginContent(b.content));
    if (matched.length === 0) {
      return {
        ok: false,
        error: '未在 UFI Tools 插件配置中找到已启用的 mihomo 插件，为避免影响其他插件已取消写入',
      };
    }
    if (matched.length > 1) {
      return {
        ok: false,
        error: '检测到 UFI Tools 中存在多个已启用的 mihomo 插件，请先在「插件设置」中删除重复项后再更新',
      };
    }
    const target = matched[0];
    const nextName = (target.name === 'mihomo-plugin-auto-update.js' || target.name === 'mihomo-plugin-no-update.js')
      ? 'mihomo-plugin.js'
      : target.name;
    const replacement = `${HTML_COMMENT_OPEN} ${KANO_START_TOKEN} ${nextName} ${HTML_COMMENT_CLOSE}\n${trimmedNext}\n${HTML_COMMENT_OPEN} ${KANO_END_TOKEN} ${nextName} ${HTML_COMMENT_CLOSE}`;
    return {
      ok: true,
      nextCustomHead: raw.slice(0, target.start) + replacement + raw.slice(target.end),
      previousContent: target.content,
      pluginName: nextName,
    };
  }

  const scriptOpenCount = (raw.match(/<[s]cript>/g) || []).length;
  if (isMihomoPluginContent(raw) && scriptOpenCount === 1) {
    return {
      ok: true,
      nextCustomHead: `${trimmedNext}\n`,
      previousContent: raw.trim(),
      pluginName: 'mihomo-plugin.js',
    };
  }

  return {
    ok: false,
    error: '未在 UFI Tools 插件配置中识别到独立的 mihomo 插件块，为避免影响其他插件已取消写入',
  };
};

const readUfiCustomHead = async (): Promise<string> => {
  const response = await fetch(`${KANO_baseURL}/get_custom_head`, {
    headers: { ...common_headers },
  });
  if (!response.ok) throw new Error(`读取 UFI Tools 插件配置失败（HTTP ${response.status}）`);
  const data = (await response.json()) as { text?: string };
  return typeof data?.text === 'string' ? data.text : '';
};

const writeUfiCustomHead = async (text: string): Promise<void> => {
  const response = await fetch(`${KANO_baseURL}/set_custom_head`, {
    method: 'POST',
    headers: { ...common_headers },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error(`保存 UFI Tools 插件配置失败（HTTP ${response.status}）`);
  const data = (await response.json()) as { result?: string; error?: string };
  if (data?.result !== 'success') {
    throw new Error(data?.error || 'UFI Tools 插件保存接口未返回 success');
  }
};

const decodeB64Utf8 = (b64: string): string => {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
};

const readDevicePluginFile = async (filePath: string): Promise<string | null> => {
  const marker = '__MH_B64__';
  const end = '__MH_END__';
  const res = await shell(
    `if test -s ${shQuote(filePath)}; then printf '${marker}'; base64 < ${shQuote(filePath)}; printf '${end}'; fi`,
    30000,
  );
  if (!res.success || !res.content) return null;
  const raw = String(res.content);
  const s = raw.indexOf(marker);
  const e = s >= 0 ? raw.indexOf(end, s + marker.length) : -1;
  if (s < 0 || e < 0) return null;
  const b64 = raw.slice(s + marker.length, e).trim();
  return b64 ? decodeB64Utf8(b64) : null;
};

const backupPluginSourceToDevice = async (content: string): Promise<void> => {
  const file = new File([content], 'mihomo-plugin.js.bak', { type: 'text/javascript' });
  const uploadedPath = await uploadFileToDevice(file);
  const tmpBackup = `${PLUGIN_BACKUP_FILE}.tmp`;
  const res = await shell(`
    ${INIT_DIRS_SH}
    rm -f ${shQuote(tmpBackup)}
    mv ${shQuote(uploadedPath)} ${shQuote(tmpBackup)} || exit 1
    chmod 644 ${shQuote(tmpBackup)}
    mv ${shQuote(tmpBackup)} ${shQuote(PLUGIN_BACKUP_FILE)}
  `, 60000);
  if (!res.success) {
    throw new Error(res.content || '备份旧版插件到设备失败');
  }
};

const applyPluginToUfiTools = async (
  nextSource: string,
  options: { saveBackup?: boolean } = {},
): Promise<string> => {
  if (!extractPluginScript(nextSource)) {
    throw new Error('无效的插件文件：必须包含语法正确的 script 标签');
  }
  const currentHead = await readUfiCustomHead();
  const replaced = replaceMihomoPluginInCustomHead(currentHead, nextSource);
  if (!replaced.ok || replaced.nextCustomHead === undefined) {
    throw new Error(replaced.error || '替换 UFI Tools 插件配置失败');
  }
  if (options.saveBackup !== false && replaced.previousContent) {
    await backupPluginSourceToDevice(replaced.previousContent);
  }
  await writeUfiCustomHead(replaced.nextCustomHead);
  return extractVersionFromSource(nextSource);
};

const promptReload = async (title: string, versionLabel: string): Promise<void> => {
  const shouldReload = await confirmDialog(
    'mihomo_plugin_reload',
    title,
    `插件已写入 UFI Tools 配置${versionLabel ? `（${escapeHtml(versionLabel)}）` : ''}。<br>刷新页面即可立即生效。`,
    '立即刷新',
    '稍后刷新',
  );
  if (shouldReload && typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload();
  }
};

export interface PluginCheckResult {
  ok: boolean;
  manifest?: PluginManifest;
  comparison?: number;
  error?: string;
}

export const checkPluginUpdate = async (
  settings: InstallSettings,
  customVersion = '',
): Promise<PluginCheckResult> => {
  const mirrorCandidates = buildMirrorCandidates(resolveActiveMirror(settings));
  const mirrorListEnv = mirrorCandidates.map((m) => m || '__DIRECT__').join(' ');
  const scriptPath = `${ROOT}/tmp/update-plugin.sh`;

  const res = await shell(`
    ${INIT_DIRS_SH}
    echo ${shQuote(UPDATE_PLUGIN_SCRIPT_B64)} | base64 -d > ${shQuote(scriptPath)}
    chmod 755 ${shQuote(scriptPath)}
    export ROOT=${shQuote(ROOT)}
    export PLUGIN_DIR=${shQuote(PLUGIN_DIR)}
    export PLUGIN_FILE=${shQuote(PLUGIN_FILE)}
    export PLUGIN_BACKUP_FILE=${shQuote(PLUGIN_BACKUP_FILE)}
    export CURL=${shQuote(CURL)}
    export MIXED_PORT=${shQuote(MIXED_PORT)}
    export PLUGIN_RELEASE_BASE=${shQuote(PLUGIN_RELEASE_BASE)}
    export PLUGIN_API_LATEST=${shQuote(PLUGIN_API_LATEST)}
    export MIRROR_LIST=${shQuote(mirrorListEnv)}
    export CUSTOM_VERSION=${shQuote(customVersion.trim())}
    sh ${shQuote(scriptPath)} check
  `, 60000);

  if (!res.success) {
    return { ok: false, error: (res.content || '检查更新失败').trim() };
  }

  try {
    const parsed = JSON.parse((res.content || '').trim()) as PluginManifest;
    if (!parsed || typeof parsed.version !== 'string' || !parsed.sha256) {
      return { ok: false, error: 'manifest.json 格式不完整' };
    }
    return {
      ok: true,
      manifest: parsed,
      comparison: compareSemver(parsed.version, PLUGIN_VERSION),
    };
  } catch {
    return { ok: false, error: '无法解析 manifest.json' };
  }
};

export const updatePluginOnline = async (
  settings: InstallSettings,
  options: { customVersion?: string; directUrl?: string } = {},
): Promise<boolean> => {
  if (!(await requireRoot())) return false;
  const mirrorCandidates = buildMirrorCandidates(resolveActiveMirror(settings));
  const mirrorListEnv = mirrorCandidates.map((m) => m || '__DIRECT__').join(' ');
  const customVersion = String(options.customVersion || '').trim();
  const directUrl = String(options.directUrl || '').trim();
  const scriptPath = `${ROOT}/tmp/update-plugin.sh`;
  const runScriptPath = `${ROOT}/tmp/plugin-update-run.sh`;
  const pidPath = `${ROOT}/run/plugin-update.pid`;
  const rcPath = `${ROOT}/run/plugin-update.rc`;

  const wrapperScript = `#!/system/bin/sh
set -e
trap 'RC=$?; echo "$RC" > ${shQuote(rcPath)}; rm -f ${shQuote(pidPath)}' EXIT
echo ${shQuote(UPDATE_PLUGIN_SCRIPT_B64)} | base64 -d > ${shQuote(scriptPath)}
chmod 755 ${shQuote(scriptPath)}
export ROOT=${shQuote(ROOT)}
export PLUGIN_DIR=${shQuote(PLUGIN_DIR)}
export PLUGIN_FILE=${shQuote(PLUGIN_FILE)}
export PLUGIN_BACKUP_FILE=${shQuote(PLUGIN_BACKUP_FILE)}
export CURL=${shQuote(CURL)}
export MIXED_PORT=${shQuote(MIXED_PORT)}
export PLUGIN_RELEASE_BASE=${shQuote(PLUGIN_RELEASE_BASE)}
export PLUGIN_API_LATEST=${shQuote(PLUGIN_API_LATEST)}
export MIRROR_LIST=${shQuote(mirrorListEnv)}
export CUSTOM_VERSION=${shQuote(customVersion)}
export DIRECT_URL=${shQuote(directUrl)}
export UPDATE_RC_PATH=${shQuote(rcPath)}
export UPDATE_PID_PATH=${shQuote(pidPath)}
exec sh ${shQuote(scriptPath)} update
`;

  let applyOk = false;
  const result = await runBackgroundTask({
    modalId: 'mihomo_plugin_update_progress',
    lockKey: 'plugin-update',
    title: '更新 mihomo 插件',
    initialStatus: '正在检查并下载新版插件…',
    initialLog: '正在初始化插件更新日志…',
    initialBarWidth: '10%',
    detailHtml: `更新日志：${escapeHtml(PLUGIN_LOG)}`,
    maxWidth: '680px',
    logHeight: '220px',
    logMaxHeight: '42vh',
    logPath: PLUGIN_LOG,
    pidPath,
    rcPath,
    scriptPath: runScriptPath,
    scriptBody: wrapperScript,
    pollIntervalMs: 400,
    timeoutMs: 180000,
    launchTimeoutMs: 15000,
    pollTimeoutMs: 10000,
    successStatusText: '[5/5] 插件更新完成',
    onFailure: (rc) => {
      createToast(`插件更新失败（退出码 ${rc}），请查看弹窗日志`, 'red');
    },
    onSuccess: async ({ close, statusEl }) => {
      try {
        statusEl.textContent = '正在备份旧版并写入 UFI Tools 插件配置…';
        const downloaded = await readDevicePluginFile(PLUGIN_FILE);
        if (!downloaded) throw new Error('下载完成但无法读取设备端新版插件文件');
        const versionLabel = await applyPluginToUfiTools(downloaded, { saveBackup: true });
        applyOk = true;
        close();
        createToast('mihomo 插件更新成功', 'green');
        await promptReload('插件更新完成', versionLabel || customVersion);
      } catch (error) {
        close();
        const message = error instanceof Error ? error.message : String(error);
        createToast(`写入 UFI Tools 插件配置失败：<br>${escapeHtml(message)}`, 'red');
      }
    },
  });

  return result.ok && applyOk;
};

export const installUploadedPlugin = async (file: File): Promise<boolean> => {
  if (!(await requireRoot())) return false;
  if (file.size > 5 * 1024 * 1024) {
    createToast('插件文件不能超过 5MB', 'red');
    return false;
  }
  const text = await file.text();
  if (!extractPluginScript(text)) {
    createToast('无效的插件文件：必须包含语法正确的 script 标签', 'red');
    return false;
  }
  try {
    createToast('正在备份旧版并写入 UFI Tools 插件配置…');
    const versionLabel = await applyPluginToUfiTools(text, { saveBackup: true });
    createToast('离线插件已写入 UFI Tools', 'green');
    await promptReload('离线插件更新完成', versionLabel);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    createToast(`插件上传失败：<br>${escapeHtml(message)}`, 'red');
    return false;
  }
};

export const rollbackPlugin = async (): Promise<boolean> => {
  if (!(await requireRoot())) return false;
  try {
    const backupText = await readDevicePluginFile(PLUGIN_BACKUP_FILE);
    if (!backupText) {
      createToast('回滚失败：未找到可用的插件备份（.bak）', 'red');
      return false;
    }
    if (!extractPluginScript(backupText)) {
      createToast('回滚失败：备份文件结构异常，已取消回滚', 'red');
      return false;
    }
    const versionLabel = await applyPluginToUfiTools(backupText, { saveBackup: false });
    createToast('已回滚至上一版本插件', 'green');
    await promptReload('插件已回滚', versionLabel);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    createToast(`回滚失败：${escapeHtml(message)}`, 'red');
    return false;
  }
};

export const openPluginUpdateDialog = async (triggerPluginUpload: () => void): Promise<void> => {
  if (!(await requireRoot())) return;
  ensurePluginStyles();
  const [settings, info] = await Promise.all([readInstallSettings(), readDevicePluginInfo()]);
  const backupText = info.hasBackup ? (info.backupVersion || '存在备份') : '无';

  const { el, close } = createFixedToast(
    'mihomo_plugin_update_dialog',
    `<div class="mh-modal mh-modal-md">
      <div class="title mh-title">检查 / 更新 mihomo 插件</div>
      <div class="mh-card">
        <div class="mh-meta-grid">
          <div class="mh-meta-row"><span class="mh-inline-label">当前运行版本：</span><span class="mh-badge">v${escapeHtml(PLUGIN_VERSION)}</span></div>
          <div class="mh-meta-row"><span class="mh-inline-label">更新方式：</span><span>单文件原地自更新（写入 UFI Tools 插件配置，刷新即生效）</span></div>
          <div class="mh-meta-row"><span class="mh-inline-label">可回滚备份：</span><span>${escapeHtml(backupText)}</span></div>
        </div>
      </div>
      <label class="mh-label">GitHub 镜像源（与内核更新共用，失败自动回退）</label>
      <select class="mirror_preset mh-select">
        ${MIRROR_PRESETS.map((p) => `<option value="${escapeHtml(p.value)}">${escapeHtml(p.label)}</option>`).join('')}
      </select>
      <input class="custom_mirror mh-input mh-input-spaced" type="url" style="display:none" placeholder="自定义镜像前缀，例如 https://gh-proxy.org/">
      <label class="mh-label">指定插件版本（可选，留空自动获取最新版）</label>
      <input class="plugin_version_input mh-input" type="text" placeholder="例如 v1.1.0">
      <div class="plugin_check_status mh-status-hint">点击“检查更新”查看最新发布版本与 SHA-256 校验信息。</div>
      <div class="mh-note">备份路径：<code>${escapeHtml(PLUGIN_BACKUP_FILE)}</code></div>
      <div class="mh-footer-split">
        <div class="mh-btn-group">
          <button class="upload_plugin">手动上传插件</button>
          ${info.hasBackup ? '<button class="rollback_plugin">回滚旧版</button>' : ''}
        </div>
        <div class="mh-btn-group">
          <button class="check_plugin_update">检查更新</button>
          <button class="start_plugin_update">立即更新插件</button>
          <button class="cancel">取消</button>
        </div>
      </div>
    </div>`,
  );

  const mirrorSelect = el.querySelector('.mirror_preset') as HTMLSelectElement;
  const customMirrorInput = el.querySelector('.custom_mirror') as HTMLInputElement;
  const versionInput = el.querySelector('.plugin_version_input') as HTMLInputElement;
  const statusEl = el.querySelector('.plugin_check_status') as HTMLElement;

  const hasPreset = MIRROR_PRESETS.some((p) => p.value === settings.mirrorPreset);
  mirrorSelect.value = hasPreset ? settings.mirrorPreset : 'custom';
  customMirrorInput.value = settings.customMirror || (!hasPreset ? settings.mirrorPreset : '');
  customMirrorInput.style.display = mirrorSelect.value === 'custom' ? 'block' : 'none';
  mirrorSelect.onchange = () => {
    customMirrorInput.style.display = mirrorSelect.value === 'custom' ? 'block' : 'none';
  };

  const collectSettings = async (): Promise<InstallSettings | null> => {
    const next: InstallSettings = {
      mirrorPreset: mirrorSelect.value,
      customMirror: customMirrorInput.value.trim(),
      version: settings.version || '',
      directUrl: settings.directUrl || '',
    };
    if (next.mirrorPreset === 'custom' && next.customMirror) {
      try {
        new URL(next.customMirror);
      } catch {
        createToast('自定义镜像源 URL 格式无效', 'red');
        return null;
      }
    }
    await saveInstallSettings(next);
    return next;
  };

  (el.querySelector('.cancel') as HTMLElement).onclick = close;
  (el.querySelector('.upload_plugin') as HTMLElement).onclick = () => {
    close();
    triggerPluginUpload();
  };
  const rollbackBtn = el.querySelector('.rollback_plugin') as HTMLElement | null;
  if (rollbackBtn) {
    rollbackBtn.onclick = async () => {
      close();
      await rollbackPlugin();
    };
  }
  (el.querySelector('.check_plugin_update') as HTMLElement).onclick = async () => {
    const next = await collectSettings();
    if (!next) return;
    statusEl.textContent = '正在通过镜像源检查最新版本…';
    const result = await checkPluginUpdate(next, versionInput.value.trim());
    if (!result.ok || !result.manifest) {
      statusEl.textContent = `检查失败：${result.error || '未知错误'}`;
      return;
    }
    const { manifest, comparison = 0 } = result;
    const sizeText = manifest.size ? ` · ${formatBytes(manifest.size)}` : '';
    const shaShort = manifest.sha256.slice(0, 12);
    if (comparison > 0) {
      statusEl.textContent = `发现新版本 ${manifest.tag}${sizeText}（sha256: ${shaShort}...），点击“立即更新插件”开始更新。`;
    } else if (comparison === 0) {
      statusEl.textContent = `当前已是最新版本 ${manifest.tag}${sizeText}（sha256: ${shaShort}...）。`;
    } else {
      statusEl.textContent = `远端版本 ${manifest.tag}${sizeText} 低于当前运行版本 v${PLUGIN_VERSION}（sha256: ${shaShort}...）。`;
    }
  };
  (el.querySelector('.start_plugin_update') as HTMLElement).onclick = async () => {
    const next = await collectSettings();
    if (!next) return;
    const targetVersion = versionInput.value.trim();
    close();
    await updatePluginOnline(next, { customVersion: targetVersion });
  };
};
