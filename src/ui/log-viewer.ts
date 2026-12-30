import { INSTALL_LOG, LOG, PLUGIN_LOG, SUB_LOG, randomString, shQuote } from '../config';
import { shell } from '../shell';
import { type LogFilterLevel, renderLog } from './log-format';
import { ensurePluginStyles } from './styles';

export type LogMode = 'core' | 'sub' | 'install' | 'plugin';

const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback below */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
};

export const showLog = (initial = '', initialMode: LogMode = 'core'): void => {
  ensurePluginStyles();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  let autoScroll = true;
  let mode: LogMode = initialMode;
  let filterLevel: LogFilterLevel = 'all';
  let searchQuery = '';
  let rawText = initial;
  const currentPath = (): string => (
    mode === 'sub'
      ? SUB_LOG
      : mode === 'install'
        ? INSTALL_LOG
        : mode === 'plugin'
          ? PLUGIN_LOG
          : LOG
  );
  const id = `mihomo_log_${randomString(5)}`;

  const { el, close } = createFixedToast(
    id,
    `<div class="mh-modal mh-modal-xl">
      <div class="mh-modal-header">
        <div class="title log_title mh-title">mihomo 内核日志（最后 200 行）</div>
        <div class="mh-btn-group mh-btn-group-sm">
          <button class="tab_core">内核日志</button>
          <button class="tab_sub">订阅日志</button>
          <button class="tab_install">安装日志</button>
          <button class="tab_plugin">插件日志</button>
        </div>
      </div>
      <div class="mh-log-toolbar">
        <div class="mh-filter-group">
          <button type="button" class="mh-filter-btn filter_all active">全部</button>
          <button type="button" class="mh-filter-btn mh-filter-error filter_error">错误</button>
          <button type="button" class="mh-filter-btn mh-filter-warn filter_warn">警告</button>
          <button type="button" class="mh-filter-btn filter_info">信息</button>
        </div>
        <div class="mh-search-wrap">
          <input class="mh-search-input log_search" type="search" placeholder="搜索关键词…">
          <span class="mh-log-stats log_stats"></span>
        </div>
      </div>
      <div class="log mh-log-box mh-log-viewer-box"></div>
      <div class="mh-footer">
        <button class="copy">复制</button><button class="download">下载</button><button class="scroll">暂停滚动</button>
        <button class="refresh">刷新</button><button class="clear">清空</button><button class="close">关闭</button>
      </div>
    </div>`,
  );

  const logEl = el.querySelector('.log') as HTMLElement;
  const titleEl = el.querySelector('.log_title') as HTMLElement;
  const statsEl = el.querySelector('.log_stats') as HTMLElement;
  const searchInput = el.querySelector('.log_search') as HTMLInputElement;
  const tabCore = el.querySelector('.tab_core') as HTMLElement;
  const tabSub = el.querySelector('.tab_sub') as HTMLElement;
  const tabInstall = el.querySelector('.tab_install') as HTMLElement;
  const tabPlugin = el.querySelector('.tab_plugin') as HTMLElement;
  const filterAll = el.querySelector('.filter_all') as HTMLElement;
  const filterError = el.querySelector('.filter_error') as HTMLElement;
  const filterWarn = el.querySelector('.filter_warn') as HTMLElement;
  const filterInfo = el.querySelector('.filter_info') as HTMLElement;

  const setFilterBtnState = (btn: HTMLElement, active: boolean) => {
    btn.classList.toggle('active', active);
  };

  const updateFilterUI = (counts: { error: number; warn: number; info: number }) => {
    filterError.textContent = counts.error > 0 ? `错误 ${counts.error}` : '错误';
    filterWarn.textContent = counts.warn > 0 ? `警告 ${counts.warn}` : '警告';
    setFilterBtnState(filterAll, filterLevel === 'all');
    setFilterBtnState(filterError, filterLevel === 'error');
    setFilterBtnState(filterWarn, filterLevel === 'warn');
    setFilterBtnState(filterInfo, filterLevel === 'info');
  };

  const renderCurrent = (forceScroll = false) => {
    const rendered = renderLog(rawText, { level: filterLevel, query: searchQuery });
    logEl.innerHTML = rendered.html;
    updateFilterUI(rendered.counts);
    statsEl.textContent = rendered.total === 0
      ? '0 行'
      : rendered.shown === rendered.total
        ? `共 ${rendered.total} 行`
        : `显示 ${rendered.shown} / ${rendered.total} 行`;
    if (forceScroll || autoScroll) {
      logEl.scrollTop = logEl.scrollHeight;
    }
  };

  const updateTabUI = () => {
    const titles: Record<LogMode, string> = {
      core: 'mihomo 内核日志（最后 200 行）',
      sub: 'mihomo 订阅日志（最后 200 行）',
      install: 'mihomo 安装日志（最后 200 行）',
      plugin: 'mihomo 插件更新日志（最后 200 行）',
    };
    titleEl.textContent = titles[mode];
    tabCore.style.background = mode === 'core' ? 'var(--dark-btn-color-active)' : '';
    tabSub.style.background = mode === 'sub' ? 'var(--dark-btn-color-active)' : '';
    tabInstall.style.background = mode === 'install' ? 'var(--dark-btn-color-active)' : '';
    tabPlugin.style.background = mode === 'plugin' ? 'var(--dark-btn-color-active)' : '';
  };

  const refresh = async (notify = false): Promise<void> => {
    const res = await shell(`tail -n 200 ${shQuote(currentPath())} 2>/dev/null`);
    if (closed) return;
    const nextText = res.content || '';
    const changed = nextText !== rawText;
    rawText = nextText;
    if (changed || notify) {
      renderCurrent();
    }
    if (notify) createToast('日志已刷新', 'green');
  };

  const scheduleNext = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      await refresh();
      scheduleNext();
    }, 1500);
  };

  const setFilter = (next: LogFilterLevel) => {
    filterLevel = next;
    renderCurrent();
  };

  filterAll.onclick = () => setFilter('all');
  filterError.onclick = () => setFilter('error');
  filterWarn.onclick = () => setFilter('warn');
  filterInfo.onclick = () => setFilter('info');
  searchInput.oninput = () => {
    searchQuery = searchInput.value;
    renderCurrent();
  };

  tabCore.onclick = () => {
    mode = 'core';
    updateTabUI();
    void refresh(false);
  };
  tabSub.onclick = () => {
    mode = 'sub';
    updateTabUI();
    void refresh(false);
  };
  tabInstall.onclick = () => {
    mode = 'install';
    updateTabUI();
    void refresh(false);
  };
  tabPlugin.onclick = () => {
    mode = 'plugin';
    updateTabUI();
    void refresh(false);
  };
  (el.querySelector('.copy') as HTMLElement).onclick = async () => {
    const ok = await copyToClipboard(rawText || '');
    createToast(ok ? '原始日志已复制' : '复制失败，请使用下载按钮', ok ? 'green' : 'red');
  };
  (el.querySelector('.refresh') as HTMLElement).onclick = () => {
    void refresh(true);
  };
  (el.querySelector('.clear') as HTMLElement).onclick = async () => {
    const res = await shell(`: > ${shQuote(currentPath())}`);
    if (res.success && !closed) {
      rawText = '';
      renderCurrent();
      createToast('日志已清空', 'green');
    }
  };
  (el.querySelector('.scroll') as HTMLElement).onclick = (event) => {
    autoScroll = !autoScroll;
    const target = event.target as HTMLElement | null;
    if (target) target.textContent = autoScroll ? '暂停滚动' : '自动滚动';
    if (autoScroll) logEl.scrollTop = logEl.scrollHeight;
  };
  (el.querySelector('.download') as HTMLElement).onclick = () => {
    const blob = new Blob([rawText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = `mihomo-${mode}-log-${Date.now()}.txt`;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);
  };
  (el.querySelector('.close') as HTMLElement).onclick = () => {
    closed = true;
    if (timer) clearTimeout(timer);
    close();
  };

  updateTabUI();
  renderCurrent(true);
  void (async () => {
    await refresh();
    scheduleNext();
  })();
};
