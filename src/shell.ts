import { BIN, SERVICE, UPLOAD_ROOT, shQuote, utf8ToBase64 } from './config';
import { INIT_DIRS_SH, WRITE_SCRIPTS_SH } from './embedded';

export const shell = async (command: string, timeout = 100000): Promise<ShellResult> => {
  const marker = '__MIHOMO_RC__=';
  const wrapped = `(\n${command}\n)\nprintf '\\n${marker}%s\\n' $?`;
  const res = await runShellWithRoot(wrapped, timeout);
  if (!res || !res.success) return res || { success: false, content: 'root_shell 调用失败' };
  const raw = String(res.content ?? '');
  const match = raw.match(/\n?__MIHOMO_RC__=(\d+)\s*$/);
  if (!match) return { success: true, content: raw };
  const rc = Number(match[1]);
  const content = raw.slice(0, match.index).replace(/\n$/, '');
  return { success: rc === 0, content, exitCode: rc };
};

export const requireRoot = async (): Promise<boolean> => {
  const res = await shell('whoami');
  if (res.success && /^root$/m.test((res.content || '').trim())) return true;
  createToast('没有开启高级功能或未取得 root 权限。', 'red');
  return false;
};

export const isInstalled = async (): Promise<boolean> => {
  const res = await shell(`test -x ${BIN} && test -x ${SERVICE} && echo installed`);
  return !!(res.success && (res.content || '').includes('installed'));
};

export const requireInstalled = async (): Promise<boolean> => {
  if (await isInstalled()) return true;
  createToast('尚未安装 mihomo，请先点击“安装/在线更新内核”', 'red');
  return false;
};

export const requireReady = async (): Promise<boolean> => (await requireRoot()) && (await requireInstalled());

export const readJsonFile = async <T extends object = Record<string, unknown>>(
  path: string,
  fallback: T = {} as T,
): Promise<T> => {
  const res = await shell(`test -f ${shQuote(path)} && cat ${shQuote(path)} || echo '{}'`);
  try {
    const parsed = JSON.parse((res.content || '{}').trim() || '{}') as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
};

export const writeJsonFile = async (path: string, obj: object): Promise<void> => {
  const encoded = utf8ToBase64(JSON.stringify(obj, null, 2));
  const dir = path.slice(0, path.lastIndexOf('/'));
  const res = await shell(
    `mkdir -p ${shQuote(dir)} && echo ${shQuote(encoded)} | base64 -d > ${shQuote(path)} && chmod 600 ${shQuote(path)}`,
  );
  if (!res.success) throw new Error(res.content || `写入 ${path} 失败`);
};

export const ensureScriptsInstalled = async (): Promise<void> => {
  const res = await shell(`${INIT_DIRS_SH}\n${WRITE_SCRIPTS_SH}`);
  if (!res.success) throw new Error(res.content || '写入服务与订阅脚本失败');
};

export const uploadFileToDevice = async (file: File): Promise<string> => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await fetch(`${KANO_baseURL}/upload_img`, {
    method: 'POST',
    headers: common_headers,
    body: formData,
  });
  const data = (await response.json()) as { url?: string; error?: string };
  if (!data.url || !/^[A-Za-z0-9_./-]+$/.test(data.url)) {
    throw new Error(data.error || '上传接口未返回有效路径');
  }
  return `${UPLOAD_ROOT}/${data.url.replace(/^\/+/, '')}`;
};
