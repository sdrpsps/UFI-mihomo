import { BIN, BOOT, CONFIG, CONFIG_DIR, LOG, PLUGIN_VERSION, ROOT, SERVICE, escapeHtml, shQuote, wait } from './config';
import { REMOVE_BOOT_SH } from './embedded';
import { installUploadedCore, openInstallDialog } from './install';
import { installUploadedPlugin, openPluginUpdateDialog } from './plugin-update';
import {
  buildPanelUrl,
  isBootEnabled,
  isRunning,
  refreshBootButton,
  runServiceWithLog,
  saveUploadedConfig,
} from './service';
import { requireReady, requireRoot, shell } from './shell';
import { editSubscriptions, updateSubscriptions } from './subscription';
import { makeButton, openConfigEditor, openSecretDialog } from './ui/dialogs';
import { showLog } from './ui/log-viewer';
import { ensurePluginStyles } from './ui/styles';

window.__MIHOMO_PLUGIN_BOOT__ = (async () => {
  try {
    while (!window.UFI_DATA || !UFI_DATA.lan_ipaddr) await wait(100);
    const anchor = document.querySelector('.functions-container');
    if (!anchor || document.querySelector('#KANO_MIHOMO')) return;

    ensurePluginStyles();
    anchor.insertAdjacentHTML(
      'afterend',
      `<div id="KANO_MIHOMO" class="mh-panel">
        <div class="title mh-panel-title"><strong id="running_mihomo">mihomo</strong><span id="mihomo_plugin_ver" class="mh-ver-badge">v${escapeHtml(PLUGIN_VERSION)}</span><div style="display:inline-block" id="collapse_mihomo_btn"></div></div>
        <div class="collapse" id="collapse_mihomo" data-name="close" style="height:0;overflow:hidden">
          <div class="collapse_box">
            <div id="mihomo_actions" class="mh-actions"></div>
          </div>
        </div>
      </div>`,
    );

    if (window.__MIHOMO_LOADER_FALLBACK__) {
      createToast('新版插件加载失败，已自动回退到上一版本（.bak）', 'red');
    }

    const box = document.querySelector('#mihomo_actions');
    if (!box) return;

    const configInput = document.createElement('input');
    configInput.type = 'file';
    configInput.accept = '.yaml,.yml,text/yaml,application/x-yaml,text/plain';
    configInput.style.display = 'none';
    configInput.onchange = async (event) => {
      const target = event.target as HTMLInputElement | null;
      const file = target?.files?.[0];
      if (!file) return;
      try {
        if (!(await requireReady())) return;
        if (file.size > 4 * 1024 * 1024) {
          createToast('配置文件不能超过 4MB', 'red');
          return;
        }
        await saveUploadedConfig(file);
      } finally {
        configInput.value = '';
      }
    };

    const coreInput = document.createElement('input');
    coreInput.type = 'file';
    coreInput.accept = '.gz,*/*';
    coreInput.style.display = 'none';
    coreInput.onchange = async (event) => {
      const target = event.target as HTMLInputElement | null;
      const file = target?.files?.[0];
      if (!file) return;
      try {
        await installUploadedCore(file);
      } finally {
        coreInput.value = '';
      }
    };

    const pluginInput = document.createElement('input');
    pluginInput.type = 'file';
    pluginInput.accept = '.js,text/javascript,application/javascript';
    pluginInput.style.display = 'none';
    pluginInput.onchange = async (event) => {
      const target = event.target as HTMLInputElement | null;
      const file = target?.files?.[0];
      if (!file) return;
      try {
        await installUploadedPlugin(file);
      } finally {
        pluginInput.value = '';
      }
    };

    const start = () => runServiceWithLog('start', '启动 mihomo', 'mihomo 已启动');
    const stop = () => runServiceWithLog('stop', '停止 mihomo', 'mihomo 已停止');

    let uninstallClicks = 0;
    let uninstallTimer: ReturnType<typeof setTimeout> | null = null;
    const uninstall = async () => {
      uninstallClicks++;
      if (uninstallTimer) clearTimeout(uninstallTimer);
      uninstallTimer = setTimeout(() => {
        uninstallClicks = 0;
      }, 3000);
      if (uninstallClicks < 3) {
        createToast(`再点击 ${3 - uninstallClicks} 次确认卸载`, 'red');
        return;
      }
      uninstallClicks = 0;
      if (!(await requireRoot())) return;
      const res = await shell(`sh ${SERVICE} stop 2>/dev/null || true; rm -rf ${ROOT}; ${REMOVE_BOOT_SH}`);
      createToast(res.success ? 'mihomo 已卸载' : `卸载失败：${escapeHtml(res.content)}`, res.success ? 'green' : 'red');
      await isRunning();
      await refreshBootButton();
    };

    const toggleBoot = async () => {
      if (!(await requireReady())) return;
      if (await isBootEnabled()) {
        await shell(REMOVE_BOOT_SH);
        createToast('已取消开机自启', 'green');
      } else {
        await shell(`touch ${BOOT}; grep -qxF '${SERVICE} start' ${BOOT} || echo '${SERVICE} start' >> ${BOOT}`);
        createToast('已设置开机自启', 'green');
      }
      await refreshBootButton();
    };

    const openUrl = (url: string) => {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.click();
    };

    const ensurePanelRunning = async (): Promise<boolean> => {
      if (!(await requireReady())) return false;
      if (!(await isRunning())) {
        createToast('mihomo 未运行，正在启动…');
        const res = await shell(`${BIN} -t -d ${CONFIG_DIR} -f ${CONFIG} && sh ${SERVICE} start`, 100000);
        if (!res.success) {
          createToast(`面板启动失败：<br>${escapeHtml(res.content || '请查看日志')}`, 'red');
          return false;
        }
        await wait(800);
      }
      return isRunning();
    };

    const openPanel = async () => {
      if (!(await ensurePanelRunning())) return;
      openUrl(await buildPanelUrl());
    };

    box.append(
      configInput,
      coreInput,
      pluginInput,
      makeButton('打开面板', openPanel),
      makeButton('启动', start),
      makeButton('停止', stop),
      makeButton('重启', () => runServiceWithLog('restart', '重启 mihomo', 'mihomo 已重启')),
      makeButton('开机自启', toggleBoot),
      makeButton('更新订阅', updateSubscriptions),
      makeButton('导入/订阅设置', editSubscriptions),
      makeButton('编辑配置', openConfigEditor),
      makeButton('上传配置', () => configInput.click()),
      makeButton('查看日志', async () => {
        const res = await shell(`tail -n 200 ${shQuote(LOG)} 2>/dev/null`);
        showLog(res.content, 'core');
      }),
      makeButton('面板密码', openSecretDialog),
      makeButton('安装/在线更新内核', () => openInstallDialog(() => coreInput.click())),
      makeButton('更新插件', () => openPluginUpdateDialog(() => pluginInput.click())),
      makeButton('卸载', uninstall),
    );

    const buttons = [...box.querySelectorAll('button')];
    const bootButton = buttons.find((button) => button.textContent === '开机自启');
    if (bootButton) bootButton.id = 'mihomo_boot';

    collapseGen('#collapse_mihomo_btn', '#collapse_mihomo', '#collapse_mihomo', () => {
      void (async () => {
        await isRunning();
        await refreshBootButton();
      })();
    });
    await isRunning();
    await refreshBootButton();
  } catch (error) {
    window.__MIHOMO_PLUGIN_BOOT_ERROR__ = error;
    throw error;
  }
})();
