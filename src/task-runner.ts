import { escapeHtml, shQuote, utf8ToBase64, wait } from './config';
import { INIT_DIRS_SH } from './embedded';
import { shell } from './shell';
import { renderLog } from './ui/log-format';
import { ensurePluginStyles } from './ui/styles';

const activeTasks = new Set<string>();

export const runBackgroundTask = async (opts: BackgroundTaskOptions): Promise<BackgroundTaskResult> => {
  if (activeTasks.has(opts.lockKey)) {
    createToast(opts.busyMessage || '已有同类任务正在执行，请稍候…', 'red');
    return { ok: false, exitCode: -1, lastLog: '', busy: true };
  }
  activeTasks.add(opts.lockKey);
  ensurePluginStyles();

  const maxWidth = opts.maxWidth || '680px';
  const logHeight = opts.logHeight || '210px';
  const logMaxHeight = opts.logMaxHeight || '42vh';
  const initialBarWidth = opts.initialBarWidth || '10%';
  const pollIntervalMs = opts.pollIntervalMs ?? 400;
  const timeoutMs = opts.timeoutMs ?? 60000;
  const autoCloseDelayMs = opts.autoCloseDelayMs ?? 600;
  const launchTimeoutMs = opts.launchTimeoutMs ?? 15000;
  const pollTimeoutMs = opts.pollTimeoutMs ?? 10000;

  const progress = createFixedToast(
    opts.modalId,
    `<div class="mh-modal" style="max-width:${escapeHtml(maxWidth)}">
      <div class="title mh-title">${escapeHtml(opts.title)}</div>
      <div class="status mh-status">${escapeHtml(opts.initialStatus || '正在执行…')}</div>
      <div class="mh-progress-track">
        <div class="bar mh-progress-bar" style="width:${escapeHtml(initialBarWidth)}"></div>
      </div>
      <div class="log mh-log-box mh-log-task-box" style="height:${escapeHtml(logHeight)};max-height:${escapeHtml(logMaxHeight)}"><div class="mh-empty">${escapeHtml(opts.initialLog || '正在准备执行…')}</div></div>
      <div class="mh-footer-split">
        <div class="detail mh-note">${opts.detailHtml || ''}</div>
        <div class="mh-btn-group">
          <button class="close_btn" style="display:none">关闭</button>
        </div>
      </div>
    </div>`,
    '',
  );

  const barEl = progress.el.querySelector('.bar') as HTMLElement;
  const statusEl = progress.el.querySelector('.status') as HTMLElement;
  const detailEl = progress.el.querySelector('.detail') as HTMLElement | null;
  const logEl = progress.el.querySelector('.log') as HTMLElement;
  const closeBtn = progress.el.querySelector('.close_btn') as HTMLElement;

  let cancelled = false;
  closeBtn.onclick = () => {
    cancelled = true;
    progress.close();
  };

  try {
    const launchRes = await shell(`
      ${INIT_DIRS_SH}
      rm -f ${shQuote(opts.rcPath)} ${shQuote(opts.pidPath)}
      : > ${shQuote(opts.logPath)}
      echo ${shQuote(utf8ToBase64(opts.scriptBody))} | base64 -d > ${shQuote(opts.scriptPath)}
      chmod 755 ${shQuote(opts.scriptPath)}
      nohup sh ${shQuote(opts.scriptPath)} >> ${shQuote(opts.logPath)} 2>&1 </dev/null &
      echo $! > ${shQuote(opts.pidPath)}
    `, launchTimeoutMs);

    if (!launchRes.success) {
      barEl.style.width = '100%';
      barEl.style.background = '#e55353';
      statusEl.textContent = `${opts.title}启动失败`;
      logEl.innerHTML = `<div class="mh-empty">${escapeHtml(launchRes.content || '无法启动操作脚本')}</div>`;
      closeBtn.style.display = 'inline-block';
      createToast(`${opts.title}失败`, 'red');
      return { ok: false, exitCode: 1, lastLog: launchRes.content || '' };
    }

    const startTime = Date.now();
    let finalRc: number | null = null;
    let lastLog = '';
    const sepMarker = '===MIHOMO_LOG===\n';

    while (finalRc === null && !cancelled) {
      await wait(pollIntervalMs);
      if (cancelled) break;

      const elapsedSec = Math.floor((Date.now() - startTime) / 1000);
      const poll = await shell(`
        if test -f ${shQuote(opts.rcPath)}; then
          echo "DONE=$(cat ${shQuote(opts.rcPath)} 2>/dev/null | head -n 1)"
        elif test -f ${shQuote(opts.pidPath)} && kill -0 "$(cat ${shQuote(opts.pidPath)} 2>/dev/null)" 2>/dev/null; then
          echo 'RUNNING=1'
        else
          echo 'DONE=1'
        fi
        ${opts.extraPollShell || ''}
        echo '===MIHOMO_LOG==='
        tail -n 120 ${shQuote(opts.logPath)} 2>/dev/null || true
      `, pollTimeoutMs);

      const out = poll.content || '';
      const sepIdx = out.indexOf(sepMarker);
      const meta = sepIdx >= 0 ? out.slice(0, sepIdx) : out;
      const logText = sepIdx >= 0 ? out.slice(sepIdx + sepMarker.length) : '';
      if (logText && logText !== lastLog) {
        lastLog = logText;
        logEl.innerHTML = renderLog(logText).html;
        logEl.scrollTop = logEl.scrollHeight;
      }

      const handled = opts.onPoll
        ? opts.onPoll({ meta, logText, lastLog, elapsedSec, barEl, statusEl, detailEl })
        : false;

      if (!handled) {
        const stageMatches = [...lastLog.matchAll(/\[(\d+)\/(\d+)\]\s*([^\n]+)/g)];
        if (stageMatches.length) {
          const last = stageMatches[stageMatches.length - 1];
          const step = Number(last[1]);
          const total = Math.max(1, Number(last[2]));
          barEl.style.width = `${Math.min(96, Math.max(10, Math.round((step / total) * 95)))}%`;
          statusEl.textContent = `[${step}/${total}] ${last[3].trim()}`;
        }
      }

      const doneMatch = meta.match(/^DONE=(\d+)/m);
      if (doneMatch) {
        finalRc = Number(doneMatch[1]);
        break;
      }
      if (Date.now() - startTime > timeoutMs) {
        finalRc = 124;
        break;
      }
    }

    if (cancelled) {
      return { ok: false, exitCode: 130, lastLog };
    }

    const rc = finalRc ?? 1;
    if (rc !== 0) {
      barEl.style.width = '100%';
      barEl.style.background = '#e55353';
      statusEl.textContent = `${opts.title}失败（退出码 ${rc}）`;
      closeBtn.style.display = 'inline-block';
      if (opts.onFailure) {
        opts.onFailure(rc, lastLog);
      } else {
        const msg = opts.failureToastText
          ? opts.failureToastText(rc)
          : `${opts.title}失败（退出码 ${rc}），请查看弹窗日志`;
        createToast(msg, 'red');
      }
      return { ok: false, exitCode: rc, lastLog };
    }

    barEl.style.width = '100%';
    if (opts.successStatusText) statusEl.textContent = opts.successStatusText;

    if (opts.onSuccess) {
      await opts.onSuccess({ barEl, statusEl, close: progress.close });
    } else {
      if (autoCloseDelayMs > 0) await wait(autoCloseDelayMs);
      progress.close();
    }
    return { ok: true, exitCode: 0, lastLog };
  } finally {
    activeTasks.delete(opts.lockKey);
  }
};
