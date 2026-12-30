import {
  BIN,
  CONFIG,
  CONFIG_DIR,
  CURL,
  DASHBOARD_DIR,
  GITHUB_API_LATEST,
  GITHUB_RELEASE_BASE,
  INSTALL_CONFIG,
  INSTALL_LOG,
  MIRROR_PRESETS,
  MIXED_PORT,
  ROOT,
  SERVICE,
  SUB_CONFIG,
  UPDATE_SUB_SCRIPT_PATH,
  escapeHtml,
  formatBytes,
  lsGet,
  lsSet,
  normalizeMirrorPrefix,
  shQuote,
  utf8ToBase64,
} from './config';
import {
  DECOMPRESS_FN_SH,
  INIT_DIRS_SH,
  INSTALL_CORE_SCRIPT_B64,
  SERVICE_SCRIPT_B64,
  SWAP_AND_START_SH,
  UPDATE_SUB_SCRIPT_B64,
  WRITE_SCRIPTS_SH,
} from './embedded';
import { buildDefaultConfig, isRunning, refreshBootButton, showInstalledDialog } from './service';
import { isInstalled, readJsonFile, requireRoot, shell, uploadFileToDevice, writeJsonFile } from './shell';
import { runBackgroundTask } from './task-runner';
import { ensurePluginStyles } from './ui/styles';

export const readInstallSettings = async (): Promise<InstallSettings> => {
  const fileData = await readJsonFile<Partial<InstallSettings>>(INSTALL_CONFIG, {});
  const defaultMirror = MIRROR_PRESETS[0]?.value || 'https://gh-proxy.org/';
  return {
    mirrorPreset: fileData.mirrorPreset ?? lsGet('mihomo_mirror_preset', defaultMirror),
    customMirror: fileData.customMirror ?? lsGet('mihomo_custom_mirror', ''),
    version: fileData.version ?? '',
    directUrl: fileData.directUrl ?? '',
  };
};

export const saveInstallSettings = async (settings: InstallSettings): Promise<void> => {
  lsSet('mihomo_mirror_preset', settings.mirrorPreset || '');
  lsSet('mihomo_custom_mirror', settings.customMirror || '');
  try {
    await writeJsonFile(INSTALL_CONFIG, settings);
  } catch {
    /* may not exist before install */
  }
};

export const resolveActiveMirror = (settings: InstallSettings): string => {
  if (settings.mirrorPreset === 'custom') return normalizeMirrorPrefix(settings.customMirror);
  return normalizeMirrorPrefix(settings.mirrorPreset);
};

export const buildMirrorCandidates = (activeMirror: string): string[] => {
  const list: string[] = [];
  const add = (m: string) => {
    const norm = normalizeMirrorPrefix(m);
    if (!list.includes(norm)) list.push(norm);
  };
  add(activeMirror);
  for (const preset of MIRROR_PRESETS) {
    if (preset.value && preset.value !== 'custom') add(preset.value);
  }
  add(''); // direct GitHub fallback
  return list;
};

export const installOrUpdate = async (options: InstallSettings | null = null): Promise<boolean> => {
  if (!(await requireRoot())) return false;
  const settings = options || (await readInstallSettings());
  const activeMirror = resolveActiveMirror(settings);
  const mirrorCandidates = buildMirrorCandidates(activeMirror);
  const installed = await isInstalled();
  const secret = '';
  const defaultConfig = buildDefaultConfig(secret, activeMirror);

  const mirrorListEnv = mirrorCandidates.map((m) => m || '__DIRECT__').join(' ');
  const customVersion = String(settings.version || '').trim();
  const directUrl = String(settings.directUrl || '').trim();
  const installScriptPath = `${ROOT}/tmp/install.sh`;
  const coreScriptPath = `${ROOT}/tmp/install-core.sh`;
  const defaultConfigFile = `${ROOT}/tmp/default.config.yaml`;
  const serviceSrcFile = `${ROOT}/tmp/mihomo.service.new`;
  const updateSubSrcFile = `${ROOT}/tmp/update-sub.sh.new`;
  const installPidPath = `${ROOT}/run/install.pid`;
  const installRcPath = `${ROOT}/run/install.rc`;

  const wrapperScript = `#!/system/bin/sh
set -e
trap 'RC=$?; echo "$RC" > ${shQuote(installRcPath)}; rm -f ${shQuote(installPidPath)}' EXIT
echo ${shQuote(utf8ToBase64(defaultConfig))} | base64 -d > ${shQuote(defaultConfigFile)}
chmod 600 ${shQuote(defaultConfigFile)}
echo ${shQuote(SERVICE_SCRIPT_B64)} | base64 -d > ${shQuote(serviceSrcFile)}
chmod 755 ${shQuote(serviceSrcFile)}
echo ${shQuote(UPDATE_SUB_SCRIPT_B64)} | base64 -d > ${shQuote(updateSubSrcFile)}
chmod 755 ${shQuote(updateSubSrcFile)}
echo ${shQuote(INSTALL_CORE_SCRIPT_B64)} | base64 -d > ${shQuote(coreScriptPath)}
chmod 755 ${shQuote(coreScriptPath)}
export ROOT=${shQuote(ROOT)}
export BIN=${shQuote(BIN)}
export CONFIG_DIR=${shQuote(CONFIG_DIR)}
export CONFIG=${shQuote(CONFIG)}
export SUB_CONFIG=${shQuote(SUB_CONFIG)}
export DASHBOARD_DIR=${shQuote(DASHBOARD_DIR)}
export SERVICE=${shQuote(SERVICE)}
export UPDATE_SUB_SCRIPT_PATH=${shQuote(UPDATE_SUB_SCRIPT_PATH)}
export CURL=${shQuote(CURL)}
export MIXED_PORT=${shQuote(MIXED_PORT)}
export GITHUB_RELEASE_BASE=${shQuote(GITHUB_RELEASE_BASE)}
export GITHUB_API_LATEST=${shQuote(GITHUB_API_LATEST)}
export MIRROR_LIST=${shQuote(mirrorListEnv)}
export CUSTOM_VERSION=${shQuote(customVersion)}
export DIRECT_URL=${shQuote(directUrl)}
export DEFAULT_CONFIG_FILE=${shQuote(defaultConfigFile)}
export SERVICE_SRC_FILE=${shQuote(serviceSrcFile)}
export UPDATE_SUB_SRC_FILE=${shQuote(updateSubSrcFile)}
export INSTALL_RC_PATH=${shQuote(installRcPath)}
export INSTALL_PID_PATH=${shQuote(installPidPath)}
exec sh ${shQuote(coreScriptPath)}
`;

  let prevDlCur = 0;
  let prevDlTime = Date.now();

  const result = await runBackgroundTask({
    modalId: 'mihomo_install_progress',
    lockKey: 'install',
    title: 'mihomo 安装器',
    initialStatus: '正在启动安装任务…',
    initialLog: '正在初始化安装日志…',
    initialBarWidth: '5%',
    detailHtml: `安装日志：${escapeHtml(INSTALL_LOG)}`,
    maxWidth: '760px',
    logHeight: '260px',
    logMaxHeight: '48vh',
    logPath: INSTALL_LOG,
    pidPath: installPidPath,
    rcPath: installRcPath,
    scriptPath: installScriptPath,
    scriptBody: wrapperScript,
    pollIntervalMs: 700,
    timeoutMs: 420000,
    launchTimeoutMs: 20000,
    pollTimeoutMs: 15000,
    successStatusText: '[7/7] 安装完成',
    extraPollShell: `
      DL_CUR=0
      DL_TOT=0
      if test -f ${ROOT}/tmp/mihomo.download; then
        DL_CUR=$(wc -c < ${ROOT}/tmp/mihomo.download 2>/dev/null | tr -d ' \\n' || echo 0)
      fi
      if test -f ${ROOT}/tmp/mihomo.headers; then
        DL_TOT=$(grep -i '^content-length:' ${ROOT}/tmp/mihomo.headers 2>/dev/null | tail -n 1 | sed 's/[^0-9]//g' || echo 0)
      fi
      echo "DL_CUR=\${DL_CUR:-0}"
      echo "DL_TOT=\${DL_TOT:-0}"
    `,
    onPoll: ({ meta, lastLog, elapsedSec, barEl, statusEl, detailEl }) => {
      const now = Date.now();
      const dlCur = Number((meta.match(/^DL_CUR=(\d+)/m) || [])[1] || 0);
      const dlTot = Number((meta.match(/^DL_TOT=(\d+)/m) || [])[1] || 0);
      const dtSec = Math.max(0.2, (now - prevDlTime) / 1000);
      const speedBps = dlCur >= prevDlCur ? (dlCur - prevDlCur) / dtSec : 0;
      prevDlCur = dlCur;
      prevDlTime = now;

      if (detailEl) {
        detailEl.textContent = `已耗时 ${elapsedSec} 秒；日志：${INSTALL_LOG}`;
      }

      const stageMatches = [...lastLog.matchAll(/\[(\d)\/7\]\s*([^\n]+)/g)];
      if (stageMatches.length) {
        const lastStage = stageMatches[stageMatches.length - 1];
        const step = Number(lastStage[1]);
        if (step === 2 && dlCur > 0) {
          if (dlTot > 0) {
            const dlPct = Math.min(100, Math.round((dlCur / dlTot) * 100));
            const barPct = Math.min(72, 20 + Math.round((dlPct / 100) * 52));
            barEl.style.width = `${barPct}%`;
            statusEl.textContent = `[2/7] 下载内核：${formatBytes(dlCur)} / ${formatBytes(dlTot)} (${dlPct}%) · ${formatBytes(speedBps)}/s`;
          } else {
            barEl.style.width = '45%';
            statusEl.textContent = `[2/7] 下载内核：已下载 ${formatBytes(dlCur)} · ${formatBytes(speedBps)}/s`;
          }
          return true;
        }
      }
      return false;
    },
    onFailure: (rc) => {
      createToast(`安装/更新失败（退出码 ${rc}），请查看弹窗日志`, 'red');
    },
    onSuccess: async ({ close }) => {
      await isRunning();
      await refreshBootButton();
      close();
      createToast('mihomo 已安装/更新成功', 'green');
      if (!installed) {
        await showInstalledDialog(
          'mihomo_installed',
          '安装完成',
          '默认配置为直连，请点击“导入/订阅设置”填入订阅链接或上传 YAML 配置。',
        );
      }
    },
  });

  return result.ok;
};

export const openInstallDialog = async (triggerCoreUpload: () => void): Promise<void> => {
  if (!(await requireRoot())) return;
  ensurePluginStyles();
  const settings = await readInstallSettings();
  const { el, close } = createFixedToast(
    'mihomo_install_dialog',
    `<div class="mh-modal mh-modal-md">
      <div class="title mh-title">安装 / 在线更新 mihomo 内核</div>
      <label class="mh-label">GitHub 镜像源（失败时会自动回退其它镜像）</label>
      <select class="mirror_preset mh-select">
        ${MIRROR_PRESETS.map((p) => `<option value="${escapeHtml(p.value)}">${escapeHtml(p.label)}</option>`).join('')}
      </select>
      <input class="custom_mirror mh-input mh-input-spaced" type="url" style="display:none" placeholder="自定义镜像前缀，例如 https://gh-proxy.org/">
      <label class="mh-label">指定版本号（可选，留空自动获取最新版）</label>
      <input class="version_input mh-input" type="text" placeholder="例如 v1.19.34">
      <label class="mh-label">自定义直链下载地址（可选，支持 .gz 或裸二进制）</label>
      <input class="direct_url mh-input" type="url" placeholder="留空则从 GitHub Release + 镜像源自动下载">
      <div class="mh-note">若当前网络无法下载，也可直接点击下方“手动上传内核”进行离线安装或升级（支持 ELF 与官方 .gz 包）。</div>
      <div class="mh-footer">
        <button class="upload_core">手动上传内核</button>
        <button class="start_install">开始下载安装</button>
        <button class="cancel">取消</button>
      </div>
    </div>`,
  );

  const mirrorSelect = el.querySelector('.mirror_preset') as HTMLSelectElement;
  const customMirrorInput = el.querySelector('.custom_mirror') as HTMLInputElement;
  const versionInput = el.querySelector('.version_input') as HTMLInputElement;
  const directUrlInput = el.querySelector('.direct_url') as HTMLInputElement;

  const hasPreset = MIRROR_PRESETS.some((p) => p.value === settings.mirrorPreset);
  mirrorSelect.value = hasPreset ? settings.mirrorPreset : 'custom';
  customMirrorInput.value = settings.customMirror || (!hasPreset ? settings.mirrorPreset : '');
  customMirrorInput.style.display = mirrorSelect.value === 'custom' ? 'block' : 'none';
  versionInput.value = settings.version || '';
  directUrlInput.value = settings.directUrl || '';

  mirrorSelect.onchange = () => {
    customMirrorInput.style.display = mirrorSelect.value === 'custom' ? 'block' : 'none';
  };

  (el.querySelector('.cancel') as HTMLElement).onclick = close;
  (el.querySelector('.upload_core') as HTMLElement).onclick = () => {
    close();
    triggerCoreUpload();
  };
  (el.querySelector('.start_install') as HTMLElement).onclick = async () => {
    const next: InstallSettings = {
      mirrorPreset: mirrorSelect.value,
      customMirror: customMirrorInput.value.trim(),
      version: versionInput.value.trim(),
      directUrl: directUrlInput.value.trim(),
    };
    if (next.mirrorPreset === 'custom' && next.customMirror) {
      try {
        new URL(next.customMirror);
      } catch {
        createToast('自定义镜像源 URL 格式无效', 'red');
        return;
      }
    }
    if (next.directUrl) {
      try {
        new URL(next.directUrl);
      } catch {
        createToast('直链下载地址 URL 格式无效', 'red');
        return;
      }
    }
    await saveInstallSettings(next);
    close();
    await installOrUpdate(next);
  };
};

export const installUploadedCore = async (file: File): Promise<boolean> => {
  if (!(await requireRoot())) return false;
  const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isElf = magic[0] === 0x7f && magic[1] === 0x45 && magic[2] === 0x4c && magic[3] === 0x46;
  const isGzip = magic[0] === 0x1f && magic[1] === 0x8b;
  if (!isElf && !isGzip) {
    createToast('只能上传 ELF 可执行文件或官方 .gz 内核压缩包', 'red');
    return false;
  }
  if (file.size > 100 * 1024 * 1024) {
    createToast('内核文件不能超过 100MB', 'red');
    return false;
  }
  const installed = await isInstalled();
  const secret = '';
  const settings = await readInstallSettings();
  const defaultConfig = buildDefaultConfig(secret, resolveActiveMirror(settings));
  try {
    createToast('正在上传并校验内核文件…');
    const source = await uploadFileToDevice(file);
    const res = await shell(`
        ${INIT_DIRS_SH}
        ${DECOMPRESS_FN_SH}
        if ${isGzip ? 'true' : 'false'}; then
          mv ${shQuote(source)} ${ROOT}/tmp/upload_core.gz || exit 1
          if ! decompress_gz ${ROOT}/tmp/upload_core.gz ${BIN}.new; then
            rm -f ${ROOT}/tmp/upload_core.gz ${BIN}.new; echo 'gzip 解压失败'; exit 1
          fi
          rm -f ${ROOT}/tmp/upload_core.gz
        else
          mv ${shQuote(source)} ${BIN}.new || exit 1
        fi
        chmod 755 ${BIN}.new
        if ! test -f ${CONFIG}; then
          echo ${shQuote(utf8ToBase64(defaultConfig))} | base64 -d > ${CONFIG}
          chmod 600 ${CONFIG}
        fi
        if ! test -f ${SUB_CONFIG}; then echo '{}' > ${SUB_CONFIG}; chmod 600 ${SUB_CONFIG}; fi
        ${BIN}.new -v && ${BIN}.new -t -d ${CONFIG_DIR} -f ${CONFIG} || { rm -f ${BIN}.new; exit 2; }
        ${WRITE_SCRIPTS_SH}
        ${SWAP_AND_START_SH}
      `, 100000);
    if (!res.success) throw new Error(res.content || '内核验证或替换失败');
    createToast(`内核安装/更新成功：<br>${escapeHtml(res.content)}`, 'green');
    await isRunning();
    await refreshBootButton();
    if (!installed) await showInstalledDialog('mihomo_uploaded_installed', '离线安装完成');
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    createToast(`内核上传失败：<br>${escapeHtml(message)}`, 'red');
    return false;
  }
};
