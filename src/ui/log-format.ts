export type LogLevel = 'info' | 'warn' | 'error' | 'debug' | 'step' | 'plain';
export type LogFilterLevel = 'all' | 'error' | 'warn' | 'info';

export interface ParsedLogLine {
  raw: string;
  time: string;
  fullTime: string;
  level: LogLevel;
  badge: string;
  message: string;
}

export interface LogRenderOptions {
  level?: LogFilterLevel;
  query?: string;
}

export interface LogRenderResult {
  html: string;
  total: number;
  shown: number;
  counts: { error: number; warn: number; info: number };
}

const escapeHtml = (value: unknown = ''): string => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const MIHOMO_LOGFMT_RE = /^time="(\d{4}-(\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})[^"]*)"\s+level=([a-zA-Z]+)\s+msg=(.*)$/;
const SUB_LOG_RE = /^\[(\d{4}-(\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2}))\]\s*(.*)$/;
const STAGE_LOG_RE = /^(\[\d+\/\d+\])\s*(.*)$/;
const TOKEN_RE = /(https?:\/\/[^\s"'<>]+)|(\[(?:[A-Za-z][A-Za-z0-9_./-]{0,20}|\d+\/\d+)\])/g;

const mapMihomoLevel = (rawLevel: string): { level: LogLevel; badge: string } => {
  const lower = rawLevel.toLowerCase();
  if (lower === 'error' || lower === 'fatal' || lower === 'panic') return { level: 'error', badge: 'ERR' };
  if (lower === 'warn' || lower === 'warning') return { level: 'warn', badge: 'WARN' };
  if (lower === 'debug' || lower === 'trace') return { level: 'debug', badge: 'DBG' };
  return { level: 'info', badge: 'INFO' };
};

export const parseLogLine = (rawLine: string): ParsedLogLine => {
  const line = rawLine.replace(/\r$/, '');

  const mihomoMatch = line.match(MIHOMO_LOGFMT_RE);
  if (mihomoMatch) {
    const [, fullTime, mmdd, hhmmss, rawLevel, rawMsg] = mihomoMatch;
    const { level, badge } = mapMihomoLevel(rawLevel);
    const trimmedMsg = rawMsg.trim();
    const message = trimmedMsg.startsWith('"') && trimmedMsg.endsWith('"') && trimmedMsg.length >= 2
      ? trimmedMsg.slice(1, -1).replace(/\\(["\\])/g, '$1')
      : trimmedMsg;
    return { raw: line, time: `${mmdd} ${hhmmss}`, fullTime, level, badge, message };
  }

  const subMatch = line.match(SUB_LOG_RE);
  if (subMatch) {
    const [, fullTime, mmdd, hhmmss, message] = subMatch;
    if (STAGE_LOG_RE.test(message)) {
      return { raw: line, time: `${mmdd} ${hhmmss}`, fullTime, level: 'step', badge: 'STEP', message };
    }
    let level: LogLevel = 'info';
    let badge = 'INFO';
    if (/失败|错误|无效|为空|回滚/.test(message)) {
      level = 'error';
      badge = 'ERR';
    } else if (/尝试|警告/.test(message)) {
      level = 'warn';
      badge = 'WARN';
    }
    return { raw: line, time: `${mmdd} ${hhmmss}`, fullTime, level, badge, message };
  }

  const stageMatch = line.match(STAGE_LOG_RE);
  if (stageMatch) {
    return { raw: line, time: '', fullTime: '', level: 'step', badge: 'STEP', message: line };
  }

  if (/\b(error|failed|fatal)\b|失败|错误/i.test(line)) {
    return { raw: line, time: '', fullTime: '', level: 'error', badge: 'ERR', message: line };
  }

  return { raw: line, time: '', fullTime: '', level: 'info', badge: 'INFO', message: line };
};

export const formatMessageHtml = (message: string): string => {
  let out = '';
  let lastIndex = 0;
  for (const match of message.matchAll(TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) out += escapeHtml(message.slice(lastIndex, idx));
    if (match[1]) {
      out += `<span class="mh-url">${escapeHtml(match[1])}</span>`;
    } else if (match[2]) {
      out += `<span class="mh-tag">${escapeHtml(match[2])}</span>`;
    }
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < message.length) out += escapeHtml(message.slice(lastIndex));
  return out;
};

const matchesFilter = (level: LogLevel, filter: LogFilterLevel): boolean => {
  if (filter === 'all') return true;
  if (filter === 'error') return level === 'error';
  if (filter === 'warn') return level === 'warn';
  return level === 'info' || level === 'step' || level === 'debug' || level === 'plain';
};

export const renderLog = (rawText: string, options: LogRenderOptions = {}): LogRenderResult => {
  const filter: LogFilterLevel = options.level || 'all';
  const query = (options.query || '').trim().toLowerCase();
  const lines = String(rawText || '').split(/\r?\n/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();

  const counts = { error: 0, warn: 0, info: 0 };
  const rows: string[] = [];
  let total = 0;

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    total += 1;
    const parsed = parseLogLine(rawLine);
    if (parsed.level === 'error') counts.error += 1;
    else if (parsed.level === 'warn') counts.warn += 1;
    else counts.info += 1;

    if (!matchesFilter(parsed.level, filter)) continue;
    if (query && !parsed.raw.toLowerCase().includes(query) && !parsed.message.toLowerCase().includes(query)) {
      continue;
    }

    const rowMod = parsed.level === 'error'
      ? ' mh-row-error'
      : parsed.level === 'warn'
        ? ' mh-row-warn'
        : '';
    const tsHtml = parsed.time
      ? `<span class="mh-ts" title="${escapeHtml(parsed.fullTime)}">${escapeHtml(parsed.time)}</span>`
      : '';
    const lvlHtml = parsed.badge
      ? `<span class="mh-lvl mh-lvl-${parsed.level}">${escapeHtml(parsed.badge)}</span>`
      : '';
    rows.push(
      `<div class="mh-log-row${rowMod}">${tsHtml}${lvlHtml}<span class="mh-msg">${formatMessageHtml(parsed.message)}</span></div>`,
    );
  }

  if (total === 0) {
    return { html: '<div class="mh-empty">(暂无日志)</div>', total: 0, shown: 0, counts };
  }
  if (rows.length === 0) {
    return { html: '<div class="mh-empty">没有匹配的日志行</div>', total, shown: 0, counts };
  }
  return { html: rows.join(''), total, shown: rows.length, counts };
};
