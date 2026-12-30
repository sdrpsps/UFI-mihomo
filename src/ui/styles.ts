const STYLE_ID = 'mihomo_plugin_styles';

const PLUGIN_CSS = `
.mh-modal,
.mh-panel {
  --mh-bg: #0d1520;
  --mh-bg-subtle: rgba(15, 23, 42, 0.55);
  --mh-border: rgba(148, 163, 184, 0.22);
  --mh-border-subtle: rgba(148, 163, 184, 0.12);
  --mh-border-focus: rgba(56, 189, 248, 0.6);
  --mh-text: #dbe6f3;
  --mh-text-strong: #f1f5f9;
  --mh-muted: #94a3b8;
  --mh-ts: #7c93b0;
  --mh-info: #38bdf8;
  --mh-warn: #fbbf24;
  --mh-error: #f87171;
  --mh-success: #34d399;
  --mh-debug: #a78bfa;
  color: var(--mh-text);
  box-sizing: border-box;
}

/* Main plugin panel */
.mh-panel {
  width: 100%;
  margin-top: 10px;
}
.mh-panel-title {
  margin: 6px 0;
}
.mh-ver-badge {
  display: inline-block;
  margin-left: 8px;
  padding: 1px 6px;
  font-size: 0.62rem;
  font-weight: 600;
  color: var(--mh-info);
  background: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.28);
  border-radius: 999px;
  vertical-align: middle;
}
.mh-meta-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mh-meta-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.68rem;
  line-height: 1.4;
  flex-wrap: wrap;
}
.mh-badge {
  display: inline-block;
  padding: 1px 6px;
  font-size: 0.64rem;
  font-weight: 600;
  color: var(--mh-success);
  background: rgba(52, 211, 153, 0.14);
  border-radius: 4px;
}
.mh-actions {
  padding: 10px;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

/* Modal layout */
.mh-modal {
  pointer-events: all;
  width: 88vw;
  max-width: 680px;
}
.mh-modal-sm {
  max-width: 540px;
}
.mh-modal-md {
  max-width: 640px;
}
.mh-modal-lg {
  max-width: 760px;
}
.mh-modal-xl {
  width: 90vw;
  max-width: 920px;
}
.mh-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.mh-title {
  margin: 0;
  color: var(--mh-text-strong);
}
.mh-body {
  margin-top: 10px;
  font-size: 0.72rem;
  line-height: 1.75;
}
.mh-note {
  margin-top: 8px;
  font-size: 0.65rem;
  line-height: 1.5;
  color: var(--mh-muted);
}
.mh-footer {
  margin-top: 14px;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  text-align: right;
}
.mh-footer-split {
  margin-top: 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.mh-btn-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.mh-btn-group-sm {
  gap: 6px;
}

/* Form controls */
.mh-label {
  display: block;
  margin-top: 10px;
  margin-bottom: 4px;
  font-size: 0.7rem;
  color: var(--mh-text);
}
.mh-input,
.mh-select {
  width: 100%;
  box-sizing: border-box;
  background: var(--mh-bg);
  border: 1px solid var(--mh-border);
  border-radius: 6px;
  color: var(--mh-text-strong);
  font-size: 0.72rem;
  padding: 6px 9px;
  outline: none;
  transition: border-color 0.15s ease;
}
.mh-input::placeholder {
  color: #64748b;
}
.mh-input:focus,
.mh-select:focus {
  border-color: var(--mh-border-focus);
}
.mh-input-spaced {
  margin-top: 8px;
}
.mh-input-sm {
  width: 96px;
}
.mh-select-inline {
  width: auto;
  padding: 4px 8px;
}
.mh-check {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 0.7rem;
  color: var(--mh-text);
  cursor: pointer;
}
.mh-check-strong {
  margin-top: 0;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--mh-text-strong);
}
.mh-card {
  margin-top: 12px;
  padding: 10px;
  background: var(--mh-bg-subtle);
  border: 1px solid var(--mh-border-subtle);
  border-radius: 8px;
}
.mh-inline-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  flex-wrap: wrap;
}
.mh-inline-label {
  font-size: 0.68rem;
  color: var(--mh-muted);
}
.mh-status-hint {
  margin-top: 6px;
  font-size: 0.64rem;
  color: var(--mh-muted);
}

/* Progress bar */
.mh-status {
  margin: 10px 0 6px;
  font-size: 0.72rem;
  color: var(--mh-text-strong);
}
.mh-progress-track {
  height: 10px;
  background: rgba(148, 163, 184, 0.16);
  border-radius: 999px;
  overflow: hidden;
}
.mh-progress-bar {
  height: 100%;
  width: 10%;
  background: #35c46a;
  border-radius: 999px;
  transition: width 0.3s ease;
}

/* Log box & custom scrollbar */
.mh-log-box {
  background: var(--mh-bg);
  border: 1px solid var(--mh-border);
  border-radius: 10px;
  box-sizing: border-box;
  color: var(--mh-text);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  font-size: 12px;
  line-height: 1.55;
  overflow: auto;
  padding: 6px 0;
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
}
.mh-log-box::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.mh-log-box::-webkit-scrollbar-track {
  background: transparent;
}
.mh-log-box::-webkit-scrollbar-thumb {
  background: rgba(148, 163, 184, 0.35);
  border-radius: 999px;
}
.mh-log-box::-webkit-scrollbar-thumb:hover {
  background: rgba(148, 163, 184, 0.55);
}
.mh-log-viewer-box {
  margin: 8px 0;
  height: 420px;
  max-height: 56vh;
}
.mh-log-task-box {
  margin: 10px 0;
}
.mh-log-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 3px 10px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.06);
  transition: background-color 0.12s ease;
}
.mh-log-row:last-child {
  border-bottom: 0;
}
.mh-log-row:hover {
  background: rgba(148, 163, 184, 0.07);
}
.mh-row-error {
  background: rgba(239, 68, 68, 0.08);
}
.mh-row-error:hover {
  background: rgba(239, 68, 68, 0.13);
}
.mh-row-warn {
  background: rgba(245, 158, 11, 0.07);
}
.mh-row-warn:hover {
  background: rgba(245, 158, 11, 0.12);
}
.mh-ts {
  flex: 0 0 auto;
  color: var(--mh-ts);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  user-select: none;
}
.mh-lvl {
  flex: 0 0 auto;
  display: inline-block;
  min-width: 42px;
  text-align: center;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.03em;
  padding: 1px 5px;
  border-radius: 4px;
  line-height: 1.4;
  user-select: none;
}
.mh-lvl-info {
  color: var(--mh-info);
  background: rgba(56, 189, 248, 0.14);
}
.mh-lvl-warn {
  color: var(--mh-warn);
  background: rgba(251, 191, 36, 0.16);
}
.mh-lvl-error {
  color: var(--mh-error);
  background: rgba(248, 113, 113, 0.16);
}
.mh-lvl-debug {
  color: var(--mh-debug);
  background: rgba(167, 139, 250, 0.14);
}
.mh-lvl-step {
  color: var(--mh-success);
  background: rgba(52, 211, 153, 0.15);
}
.mh-msg {
  flex: 1 1 auto;
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.mh-row-error .mh-msg {
  color: #fecaca;
}
.mh-tag {
  color: #93c5fd;
  font-weight: 600;
}
.mh-url {
  color: #7dd3fc;
  opacity: 0.88;
}
.mh-empty {
  padding: 24px 12px;
  text-align: center;
  color: #64748b;
  font-size: 12px;
}

/* Log toolbar */
.mh-log-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  flex-wrap: wrap;
}
.mh-filter-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.mh-filter-btn {
  appearance: none;
  background: rgba(30, 41, 59, 0.85);
  border: 1px solid var(--mh-border);
  border-radius: 6px;
  color: #cbd5e1;
  cursor: pointer;
  font-size: 11px;
  line-height: 1.2;
  padding: 4px 9px;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.mh-filter-btn:hover {
  background: rgba(51, 65, 85, 0.9);
  color: #f8fafc;
}
.mh-filter-btn.active {
  background: rgba(56, 189, 248, 0.2);
  border-color: rgba(56, 189, 248, 0.55);
  color: #e0f2fe;
}
.mh-filter-btn.mh-filter-error.active {
  background: rgba(248, 113, 113, 0.22);
  border-color: rgba(248, 113, 113, 0.55);
  color: #fee2e2;
}
.mh-filter-btn.mh-filter-warn.active {
  background: rgba(251, 191, 36, 0.22);
  border-color: rgba(251, 191, 36, 0.55);
  color: #fef3c7;
}
.mh-search-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 180px;
  justify-content: flex-end;
}
.mh-search-input {
  background: var(--mh-bg);
  border: 1px solid var(--mh-border);
  border-radius: 6px;
  color: #e2e8f0;
  font-size: 11px;
  padding: 4px 9px;
  width: 100%;
  max-width: 220px;
  outline: none;
  box-sizing: border-box;
}
.mh-search-input::placeholder {
  color: #64748b;
}
.mh-search-input:focus {
  border-color: var(--mh-border-focus);
}
.mh-log-stats {
  color: var(--mh-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* YAML editor */
.mh-editor-wrap {
  margin: 10px 0;
}
.mh-editor {
  background: var(--mh-bg);
  color: #e2e8f0;
  padding: 10px 12px;
  resize: vertical;
  outline: none;
}
.mh-editor:focus {
  border-color: var(--mh-border-focus);
}
.mh-editor-box {
  width: 100%;
  height: 500px;
  max-height: 62vh;
  display: block;
}
`;

export const ensurePluginStyles = (): void => {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.querySelector(`#${STYLE_ID}`)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = PLUGIN_CSS;
  document.head.appendChild(style);
};
