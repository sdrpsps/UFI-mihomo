import {
  API_PORT,
  BIN,
  BOOT,
  CONFIG,
  CONFIG_DIR,
  DASHBOARD_DIR,
  DNS_PORT,
  LOG_DIR,
  MIXED_PORT,
  ROOT,
  SERVICE,
  SUB_CONFIG,
  TPROXY_PORT,
  ZASHBOARD_RAW_URL,
  applyMirror,
  escapeHtml,
  shQuote,
  wait,
} from './config';
import { requireReady, shell, uploadFileToDevice } from './shell';
import { runBackgroundTask } from './task-runner';
import { confirmDialog } from './ui/dialogs';

export const isRunning = async (): Promise<boolean> => {
  const res = await shell(`
      RUN=0; SUB=0; HOURS=""
      if test -x ${SERVICE} && sh ${SERVICE} status 2>/dev/null; then RUN=1; fi
      if test -x ${SERVICE} && sh ${SERVICE} sub-status 2>/dev/null; then SUB=1; fi
      if test -f ${SUB_CONFIG}; then
        HOURS=$(sed -n 's/.*"intervalHours"[[:space:]]*:[[:space:]]*\\([0-9]*\\).*/\\1/p' ${SUB_CONFIG} | head -n 1)
      fi
      printf 'RUN=%s SUB=%s HOURS=%s\\n' "$RUN" "$SUB" "$HOURS"
    `);
  const out = res.content || '';
  const running = /RUN=1/.test(out);
  const subRunning = /SUB=1/.test(out);
  const hoursMatch = out.match(/HOURS=(\d+)/);
  const hours = hoursMatch ? hoursMatch[1] : '24';
  const label = document.querySelector('#running_mihomo');
  if (label) {
    const subBadge = subRunning ? ` | 定时订阅: 每${hours}h` : '';
    label.textContent = running
      ? `mihomo 🟢 运行中${subBadge}`
      : `mihomo 🔴 已停止${subBadge}`;
  }
  return running;
};

export const isBootEnabled = async (): Promise<boolean> => {
  const res = await shell(`grep -qF '${SERVICE} start' ${BOOT} 2>/dev/null; echo $?`);
  return (res.content || '').trim().split(/\s+/).pop() === '0';
};

export const refreshBootButton = async (): Promise<void> => {
  const button = document.querySelector('#mihomo_boot') as HTMLElement | null;
  if (button) button.style.background = (await isBootEnabled()) ? 'var(--dark-btn-color-active)' : '';
};

export const runServiceWithLog = async (
  action: 'start' | 'stop' | 'restart',
  title: string,
  successMsg: string,
): Promise<boolean> => {
  if (!(await requireReady())) return false;
  const actionLog = `${LOG_DIR}/action.log`;
  const actionPid = `${ROOT}/run/action.pid`;
  const actionRc = `${ROOT}/run/action.rc`;
  const actionScript = `${ROOT}/tmp/action.sh`;
  const scriptBody = `#!/system/bin/sh\ntrap 'RC=$?; echo "$RC" > ${shQuote(actionRc)}; rm -f ${shQuote(actionPid)}' EXIT\nsh ${SERVICE} ${action}\n`;

  const result = await runBackgroundTask({
    modalId: `mihomo_action_${action}`,
    lockKey: 'service',
    title,
    initialStatus: '正在执行…',
    initialLog: '正在准备执行…',
    initialBarWidth: '10%',
    maxWidth: '680px',
    logHeight: '210px',
    logMaxHeight: '42vh',
    logPath: actionLog,
    pidPath: actionPid,
    rcPath: actionRc,
    scriptPath: actionScript,
    scriptBody,
    pollIntervalMs: 400,
    timeoutMs: 60000,
    launchTimeoutMs: 15000,
    pollTimeoutMs: 10000,
    successStatusText: successMsg,
    onSuccess: async ({ close }) => {
      await isRunning();
      await wait(600);
      close();
      createToast(successMsg, 'green');
    },
    onFailure: (rc) => {
      void isRunning();
      createToast(`${title}失败（退出码 ${rc}），请查看弹窗日志`, 'red');
    },
  });
  return result.ok;
};

export const restart = async (quiet = false): Promise<boolean> => {
  if (quiet) {
    if (!(await requireReady())) return false;
    const res = await shell(`${BIN} -t -d ${CONFIG_DIR} -f ${CONFIG} && sh ${SERVICE} restart`, 100000);
    await wait(1200);
    await isRunning();
    return !!res.success;
  }
  return runServiceWithLog('restart', '重启 mihomo', 'mihomo 已重启');
};

export const saveUploadedConfig = async (file: File): Promise<boolean> => {
  try {
    const source = await uploadFileToDevice(file);
    const candidate = `${CONFIG_DIR}/config.candidate.yaml`;
    const res = await shell(`
        mv ${shQuote(source)} ${candidate} || exit 1
        chmod 600 ${candidate}
        ${BIN} -t -d ${CONFIG_DIR} -f ${candidate} || { rm -f ${candidate}; exit 2; }
        if test -f ${CONFIG}; then cp ${CONFIG} ${CONFIG}.bak 2>/dev/null || true; fi
        mv ${candidate} ${CONFIG}
        if ! sh ${SERVICE} restart; then
          if test -f ${CONFIG}.bak; then
            cp ${CONFIG}.bak ${CONFIG}
            sh ${SERVICE} start || true
          fi
          echo '重启 mihomo 失败，已回滚旧配置'
          exit 3
        fi
      `, 100000);
    if (!res.success) throw new Error(res.content || '配置校验或重启失败');
    createToast('配置已通过校验并生效', 'green');
    await wait(800);
    await isRunning();
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    createToast(`保存失败，旧配置未被覆盖：<br>${escapeHtml(message)}`, 'red');
    return false;
  }
};

export const extractCurrentSecret = (yamlText = ''): string => {
  const match = String(yamlText).match(/^secret:\s*['"]?([^\s'"#]+)['"]?/m);
  return match ? match[1] : '';
};

export const getActualSecret = async (): Promise<string> => {
  const res = await shell(`grep '^secret:' ${CONFIG} 2>/dev/null | head -n 1`, 10000);
  return extractCurrentSecret(res.content || '');
};

export const buildPanelUrl = async (withTimestamp = true): Promise<string> => {
  const host = UFI_DATA.lan_ipaddr;
  const sec = await getActualSecret();
  const params = new URLSearchParams({ hostname: host, port: String(API_PORT) });
  if (withTimestamp) params.set('t', String(Date.now()));
  if (sec) params.set('secret', sec);
  return `http://${host}:${API_PORT}/ui/?${params.toString()}`;
};

export const showInstalledDialog = async (id: string, title: string, extraNote = ''): Promise<void> => {
  const actualSecret = await getActualSecret();
  const panelHref = await buildPanelUrl(false);
  const secretLine = actualSecret
    ? `面板密码：<code>${escapeHtml(actualSecret)}</code>`
    : '面板密码：无（默认免密，可在“面板密码”按钮中设置）';
  await confirmDialog(
    id,
    title,
    `默认 Mixed 代理：<b>${escapeHtml(UFI_DATA.lan_ipaddr)}:${MIXED_PORT}</b><br>` +
      `面板：<a target="_blank" href="${panelHref}">http://${escapeHtml(UFI_DATA.lan_ipaddr)}:${API_PORT}/ui/</a><br>` +
      `${secretLine}${extraNote ? `<br>${extraNote}` : ''}`,
    '知道了',
  );
};

export const buildDefaultConfig = (secret = '', mirrorPrefix = ''): string => {
  const uiUrl = applyMirror(ZASHBOARD_RAW_URL, mirrorPrefix);
  const yamlSecret = String(secret || '').replaceAll("'", "''");
  return [
    `mixed-port: ${MIXED_PORT}`,
    `tproxy-port: ${TPROXY_PORT}`,
    'allow-lan: true',
    "bind-address: '*'",
    'mode: rule',
    'log-level: error',
    'ipv6: true',
    'find-process-mode: off',
    'tcp-concurrent: false',
    'unified-delay: false',
    'keep-alive-idle: 60',
    'keep-alive-interval: 60',
    'geodata-loader: memconservative',
    'tun:',
    '  enable: false',
    `external-controller: 0.0.0.0:${API_PORT}`,
    `external-ui: ${DASHBOARD_DIR}`,
    `external-ui-url: '${uiUrl}'`,
    `secret: '${yamlSecret}'`,
    'profile:',
    '  store-selected: true',
    '  store-fake-ip: false',
    'sniffer:',
    '  enable: false',
    'dns:',
    '  enable: true',
    `  listen: 0.0.0.0:${DNS_PORT}`,
    '  ipv6: true',
    '  enhanced-mode: fake-ip',
    '  fake-ip-range: 198.18.0.1/16',
    '  fake-ip-range6: fc00::/18',
    '  default-nameserver:',
    '    - 223.5.5.5',
    '    - 119.29.29.29',
    '  nameserver:',
    '    - 223.5.5.5',
    '    - 119.29.29.29',
    'proxies: []',
    'proxy-groups:',
    '  - name: PROXY',
    '    type: select',
    '    proxies:',
    '      - DIRECT',
    'rules:',
    '  - MATCH,DIRECT',
    '',
  ].join('\n');
};
