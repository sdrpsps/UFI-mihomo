import {
  LOG_DIR,
  ROOT,
  SERVICE,
  SUB_CONFIG,
  SUB_STATUS_FILE,
  UPDATE_SUB_SCRIPT_PATH,
  escapeHtml,
  shQuote,
  wait,
} from './config';
import { isRunning } from './service';
import {
  ensureScriptsInstalled,
  isInstalled,
  readJsonFile,
  requireReady,
  requireRoot,
  shell,
  writeJsonFile,
} from './shell';
import { runBackgroundTask } from './task-runner';
import { ensurePluginStyles } from './ui/styles';

export const readSubscriptions = async (): Promise<SubscriptionConfig> =>
  readJsonFile<SubscriptionConfig>(SUB_CONFIG, {});

export const saveSubscriptions = async (subscriptions: SubscriptionConfig): Promise<void> => {
  await writeJsonFile(SUB_CONFIG, subscriptions);
};

export const syncSubScheduler = async (autoUpdate: boolean): Promise<void> => {
  if (!(await isInstalled())) return;
  await ensureScriptsInstalled();
  const cmd = autoUpdate ? `sh ${SERVICE} sub-start` : `sh ${SERVICE} sub-stop`;
  await shell(cmd, 30000);
  await isRunning();
};

export const updateSubscriptions = async (): Promise<boolean> => {
  if (!(await requireReady())) return false;
  let subscriptions: SubscriptionConfig;
  try {
    subscriptions = await readSubscriptions();
    if (!subscriptions.url) {
      throw new Error('请先打开“导入/订阅设置”填写 Clash / Mihomo 订阅地址');
    }
    await ensureScriptsInstalled();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    createToast(`订阅更新失败：<br>${escapeHtml(message)}`, 'red');
    return false;
  }

  const subActionLog = `${LOG_DIR}/sub-action.log`;
  const subRunPid = `${ROOT}/run/sub-run.pid`;
  const subRunRc = `${ROOT}/run/sub-run.rc`;
  const subRunScript = `${ROOT}/tmp/sub-run.sh`;
  const scriptBody = `#!/system/bin/sh\ntrap 'RC=$?; echo "$RC" > ${shQuote(subRunRc)}; rm -f ${shQuote(subRunPid)}' EXIT\nsh ${UPDATE_SUB_SCRIPT_PATH} run\n`;

  const result = await runBackgroundTask({
    modalId: 'mihomo_subscription_update',
    lockKey: 'subscription',
    title: '更新 mihomo 订阅',
    initialStatus: '正在下载、合并配置并校验…',
    initialLog: '正在准备订阅更新脚本…',
    initialBarWidth: '25%',
    detailHtml: '更新前会自动备份，mihomo -t 校验失败不会覆盖旧配置',
    maxWidth: '640px',
    logHeight: '200px',
    logMaxHeight: '40vh',
    logPath: subActionLog,
    pidPath: subRunPid,
    rcPath: subRunRc,
    scriptPath: subRunScript,
    scriptBody,
    pollIntervalMs: 400,
    timeoutMs: 120000,
    launchTimeoutMs: 15000,
    pollTimeoutMs: 10000,
    successStatusText: '订阅更新成功',
    onSuccess: async ({ close }) => {
      const st = await readJsonFile<SubscriptionStatus>(SUB_STATUS_FILE, {});
      await wait(300);
      close();
      await isRunning();
      const extra = st.proxies ? `（约 ${st.proxies} 条节点/策略项）` : '';
      createToast(`mihomo 订阅更新并生效成功${extra}`, 'green');
    },
    onFailure: () => {
      void (async () => {
        const st = await readJsonFile<SubscriptionStatus>(SUB_STATUS_FILE, {});
        createToast(`订阅更新失败：<br>${escapeHtml(st.message || '请查看弹窗日志')}`, 'red');
      })();
    },
  });
  return result.ok;
};

export const editSubscriptions = async (): Promise<void> => {
  if (!(await requireRoot())) return;
  ensurePluginStyles();
  const current = await readSubscriptions();
  const status = await readJsonFile<SubscriptionStatus>(SUB_STATUS_FILE, {});
  const statusText = status.updatedAt
    ? `上次更新：${escapeHtml(status.updatedAt)}（${status.status === 'ok' ? '成功' : '失败'} - ${escapeHtml(status.message || '')}）`
    : '尚未执行过订阅更新';
  const intervalOptions = [
    { label: '每 6 小时', value: 6 },
    { label: '每 12 小时', value: 12 },
    { label: '每 24 小时（每天）', value: 24 },
    { label: '每 72 小时（每3天）', value: 72 },
    { label: '每 168 小时（每周）', value: 168 },
  ];
  const currentInterval = Number(current.intervalHours) || 24;
  const isPresetInterval = intervalOptions.some((o) => o.value === currentInterval);

  const { el, close } = createFixedToast(
    'mihomo_subscriptions',
    `<div class="mh-modal mh-modal-lg">
      <div class="title mh-title">导入订阅与定时更新设置</div>
      <label class="mh-label">Clash / Mihomo 订阅地址（YAML）</label>
      <input class="sub_url mh-input" type="url" placeholder="https://...">
      <label class="mh-label">User-Agent（可选，默认 clash-verge/v1.7.7）</label>
      <input class="sub_ua mh-input" type="text" placeholder="clash-verge/v1.7.7">
      <label class="mh-check">
        <input class="auto_patch" type="checkbox">
        自动注入/保留 UFI TProxy(7893)、DNS(1053) 与面板(9090) 配置（推荐）
      </label>
      <div class="mh-card">
        <label class="mh-check mh-check-strong">
          <input class="auto_update" type="checkbox">
          启用定时自动更新订阅（后台守护进程，随服务/开机自启）
        </label>
        <div class="mh-inline-row">
          <span class="mh-inline-label">更新间隔：</span>
          <select class="interval_select mh-select mh-select-inline">
            ${intervalOptions.map((o) => `<option value="${o.value}">${o.label}</option>`).join('')}
            <option value="custom">自定义小时数…</option>
          </select>
          <input class="interval_custom mh-input mh-input-sm" type="number" min="1" max="720" style="display:none" placeholder="小时">
        </div>
        <div class="mh-status-hint">${statusText}</div>
      </div>
      <div class="mh-note">配置保存在设备 ${SUB_CONFIG}</div>
      <div class="mh-footer">
        <button class="save_and_import">保存并立即导入</button>
        <button class="save">仅保存设置</button>
        <button class="cancel">取消</button>
      </div>
    </div>`,
  );

  const urlInput = el.querySelector('.sub_url') as HTMLInputElement;
  const uaInput = el.querySelector('.sub_ua') as HTMLInputElement;
  const autoPatchInput = el.querySelector('.auto_patch') as HTMLInputElement;
  const autoUpdateInput = el.querySelector('.auto_update') as HTMLInputElement;
  const intervalSelect = el.querySelector('.interval_select') as HTMLSelectElement;
  const intervalCustom = el.querySelector('.interval_custom') as HTMLInputElement;

  urlInput.value = current.url || '';
  uaInput.value = current.ua || 'clash-verge/v1.7.7';
  autoPatchInput.checked = current.autoPatch !== false;
  autoUpdateInput.checked = !!current.autoUpdate;
  intervalSelect.value = isPresetInterval ? String(currentInterval) : 'custom';
  intervalCustom.value = String(currentInterval);
  intervalCustom.style.display = isPresetInterval ? 'none' : 'inline-block';

  intervalSelect.onchange = () => {
    intervalCustom.style.display = intervalSelect.value === 'custom' ? 'inline-block' : 'none';
  };

  const collectAndSave = async (): Promise<{ autoUpdate: boolean; intervalHours: number }> => {
    const urlText = urlInput.value.trim();
    const ua = uaInput.value.trim() || 'clash-verge/v1.7.7';
    const autoPatch = autoPatchInput.checked;
    const autoUpdate = autoUpdateInput.checked;
    const rawHours = intervalSelect.value === 'custom' ? Number(intervalCustom.value) : Number(intervalSelect.value);
    const intervalHours = Number.isFinite(rawHours) && rawHours >= 1 ? Math.floor(rawHours) : 24;
    const parsed = new URL(urlText);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('订阅地址必须使用 HTTP 或 HTTPS');
    await saveSubscriptions({ url: urlText, ua, autoPatch, autoUpdate, intervalHours });
    await syncSubScheduler(autoUpdate);
    return { autoUpdate, intervalHours };
  };

  (el.querySelector('.cancel') as HTMLElement).onclick = close;
  (el.querySelector('.save') as HTMLElement).onclick = async () => {
    try {
      const { autoUpdate, intervalHours } = await collectAndSave();
      close();
      createToast(autoUpdate ? `订阅设置已保存，已开启每 ${intervalHours} 小时定时更新` : '订阅设置已保存', 'green');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      createToast(escapeHtml(message), 'red');
    }
  };
  (el.querySelector('.save_and_import') as HTMLElement).onclick = async () => {
    try {
      await collectAndSave();
      close();
      await updateSubscriptions();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      createToast(escapeHtml(message), 'red');
    }
  };
};
