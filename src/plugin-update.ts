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

const isLoaderMode = (): boolean => typeof window !== 'undefined' && !!window.__MIHOMO_LOADER_ACTIVE__;

const promptReloadOrStandalone = async (title: string, versionLabel: string): Promise<void> => {
  if (isLoaderMode()) {
    const shouldReload = await confirmDialog(
      'mihomo_plugin_reload',
      title,
      `插件已更新${versionLabel ? `（${escapeHtml(versionLabel)}）` : ''}。<br>刷新页面即可立即生效；若新版加载异常，将自动回退到上一版本（.bak）。`,
      '立即刷新',
      '稍后刷新',
    );
    if (shouldReload && typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
    return;
  }
  await confirmDialog(
    'mihomo_plugin_standalone_done',
    '新版插件已下载到设备',
    `文件已写入：<code>${escapeHtml(PLUGIN_FILE)}</code>${versionLabel ? `<br>版本：<b>${escapeHtml(versionLabel)}</b>` : ''}<br><br>` +
      '当前运行的是<b>不带更新版</b>，刷新页面不会自动切换到设备端新版文件。<br>' +
      '只需在 UFI Tools 插件设置中改用 <code>mihomo-plugin-auto-update.js</code>（自带更新版）导入一次，此后即可在插件内一键更新。',
    '知道了',
  );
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
    onSuccess: async ({ close }) => {
      const info = await readDevicePluginInfo();
      close();
      createToast('mihomo 插件更新成功', 'green');
      await promptReloadOrStandalone('插件更新完成', info.primaryVersion || customVersion);
    },
  });

  return result.ok;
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
    createToast('正在上传并校验插件文件…');
    const source = await uploadFileToDevice(file);
    const stageFile = `${PLUGIN_DIR}/.mihomo-plugin.js.stage`;
    const res = await shell(`
      ${INIT_DIRS_SH}
      rm -f ${shQuote(stageFile)}
      mv ${shQuote(source)} ${shQuote(stageFile)} || exit 1
      chmod 644 ${shQuote(stageFile)}
      if test -s ${shQuote(PLUGIN_FILE)}; then
        cp ${shQuote(PLUGIN_FILE)} ${shQuote(`${PLUGIN_BACKUP_FILE}.tmp`)}
        chmod 644 ${shQuote(`${PLUGIN_BACKUP_FILE}.tmp`)}
        mv ${shQuote(`${PLUGIN_BACKUP_FILE}.tmp`)} ${shQuote(PLUGIN_BACKUP_FILE)}
      fi
      mv ${shQuote(stageFile)} ${shQuote(PLUGIN_FILE)}
    `, 60000);
    if (!res.success) throw new Error(res.content || '替换插件文件失败');
    const info = await readDevicePluginInfo();
    createToast('离线插件已写入设备', 'green');
    await promptReloadOrStandalone('离线插件更新完成', info.primaryVersion);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    createToast(`插件上传失败：<br>${escapeHtml(message)}`, 'red');
    return false;
  }
};

export const rollbackPlugin = async (): Promise<boolean> => {
  if (!(await requireRoot())) return false;
  const failedFile = `${PLUGIN_FILE}.failed`;
  const res = await shell(`
    if ! test -s ${shQuote(PLUGIN_BACKUP_FILE)}; then
      echo '未找到可用的插件备份（.bak）'
      exit 1
    fi
    OPEN_TAG='<''script>'
    CLOSE_TAG='</''script>'
    grep -q "$OPEN_TAG" ${shQuote(PLUGIN_BACKUP_FILE)} && grep -q "$CLOSE_TAG" ${shQuote(PLUGIN_BACKUP_FILE)} || {
      echo '备份文件结构异常，已取消回滚'
      exit 2
    }
    if test -s ${shQuote(PLUGIN_FILE)}; then
      cp ${shQuote(PLUGIN_FILE)} ${shQuote(failedFile)}
      chmod 644 ${shQuote(failedFile)}
    fi
    cp ${shQuote(PLUGIN_BACKUP_FILE)} ${shQuote(`${PLUGIN_FILE}.rollback`)}
    chmod 644 ${shQuote(`${PLUGIN_FILE}.rollback`)}
    mv ${shQuote(`${PLUGIN_FILE}.rollback`)} ${shQuote(PLUGIN_FILE)}
  `, 30000);
  if (!res.success) {
    createToast(`回滚失败：${escapeHtml(res.content || '未知错误')}`, 'red');
    return false;
  }
  const info = await readDevicePluginInfo();
  createToast('已回滚至上一版本插件', 'green');
  await promptReloadOrStandalone('插件已回滚', info.primaryVersion);
  return true;
};

export const openPluginUpdateDialog = async (triggerPluginUpload: () => void): Promise<void> => {
  if (!(await requireRoot())) return;
  ensurePluginStyles();
  const [settings, info] = await Promise.all([readInstallSettings(), readDevicePluginInfo()]);
  const loaderActive = isLoaderMode();
  const modeText = loaderActive ? '自带更新版（支持一键更新并刷新生效）' : '不带更新版（建议换用 mihomo-plugin-auto-update.js 开启自动更新）';
  const deviceText = info.hasPrimary ? (info.primaryVersion || '已安装（未知版本）') : '尚未写入设备';
  const backupText = info.hasBackup ? (info.backupVersion || '存在备份') : '无';

  const { el, close } = createFixedToast(
    'mihomo_plugin_update_dialog',
    `<div class="mh-modal mh-modal-md">
      <div class="title mh-title">检查 / 更新 mihomo 插件</div>
      <div class="mh-card">
        <div class="mh-meta-grid">
          <div class="mh-meta-row"><span class="mh-inline-label">当前运行版本：</span><span class="mh-badge">v${escapeHtml(PLUGIN_VERSION)}</span></div>
          <div class="mh-meta-row"><span class="mh-inline-label">运行模式：</span><span>${escapeHtml(modeText)}</span></div>
          <div class="mh-meta-row"><span class="mh-inline-label">设备端本体：</span><span>${escapeHtml(deviceText)}</span></div>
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
      <div class="mh-note">路径：<code>${escapeHtml(PLUGIN_FILE)}</code></div>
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
