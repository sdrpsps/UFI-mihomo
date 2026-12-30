import { CONFIG, escapeHtml, randomString } from '../config';
import { getActualSecret, saveUploadedConfig } from '../service';
import { requireReady, shell } from '../shell';
import { ensurePluginStyles } from './styles';

export const confirmDialog = (
  id: string,
  title: string,
  body: string,
  ok = '确认',
  cancel = '取消',
): Promise<boolean> => new Promise((resolve) => {
  ensurePluginStyles();
  const { el, close } = createFixedToast(
    id,
    `<div class="mh-modal mh-modal-sm">
      <div class="title mh-title">${escapeHtml(title)}</div>
      <div class="mh-body">${body}</div>
      <div class="mh-footer">
        <button class="ok">${escapeHtml(ok)}</button><button class="cancel">${escapeHtml(cancel)}</button>
      </div>
    </div>`,
  );
  const done = (answer: boolean) => {
    close();
    resolve(answer);
  };
  (el.querySelector('.ok') as HTMLElement).onclick = () => done(true);
  (el.querySelector('.cancel') as HTMLElement).onclick = () => done(false);
});

export const openConfigEditor = async (): Promise<void> => {
  if (!(await requireReady())) return;
  const res = await shell(`cat ${CONFIG}`);
  if (!res.success) {
    createToast('读取配置失败', 'red');
    return;
  }
  ensurePluginStyles();
  const { el, close } = createFixedToast(
    'mihomo_editor',
    `<div class="mh-modal mh-modal-xl">
      <div class="title mh-title">编辑 mihomo YAML</div>
      <div class="inner mh-editor-wrap"></div>
      <div class="mh-footer">
        <button class="save">校验并保存</button><button class="cancel">关闭</button>
      </div>
    </div>`,
  );
  const textarea = document.createElement('textarea');
  textarea.className = 'mh-log-box mh-editor mh-editor-box';
  textarea.value = res.content || '';
  (el.querySelector('.inner') as HTMLElement).appendChild(textarea);
  (el.querySelector('.cancel') as HTMLElement).onclick = close;
  (el.querySelector('.save') as HTMLElement).onclick = async () => {
    if (!textarea.value.trim()) {
      createToast('配置不能为空', 'red');
      return;
    }
    if (await saveUploadedConfig(new File([textarea.value], 'config.yaml', { type: 'text/yaml' }))) close();
  };
};

export const openSecretDialog = async (): Promise<void> => {
  if (!(await requireReady())) return;
  ensurePluginStyles();
  const curSecret = await getActualSecret();
  const { el, close } = createFixedToast(
    'mihomo_secret_dialog',
    `<div class="mh-modal mh-modal-sm">
      <div class="title mh-title">修改 Dashboard 面板密码</div>
      <div class="mh-note">当前状态：${curSecret ? '已设置密码' : '未设置密码（免密登录）'}</div>
      <label class="mh-label">新密码（留空表示取消密码、免密登录）</label>
      <input class="secret_input mh-input" type="text" placeholder="留空表示不设置密码">
      <div class="mh-footer-split">
        <div class="mh-btn-group">
          <button class="gen_btn">随机生成</button>
          <button class="clear_btn">清空密码</button>
        </div>
        <div class="mh-btn-group">
          <button class="save">保存并生效</button>
          <button class="cancel">取消</button>
        </div>
      </div>
    </div>`,
  );
  const input = el.querySelector('.secret_input') as HTMLInputElement;
  input.value = curSecret;
  (el.querySelector('.gen_btn') as HTMLElement).onclick = () => {
    input.value = randomString(16);
  };
  (el.querySelector('.clear_btn') as HTMLElement).onclick = () => {
    input.value = '';
  };
  (el.querySelector('.cancel') as HTMLElement).onclick = close;
  (el.querySelector('.save') as HTMLElement).onclick = async () => {
    const nextSecret = input.value.trim();
    if (/\s/.test(nextSecret)) {
      createToast('密码不能包含空格或换行', 'red');
      return;
    }
    const readRes = await shell(`cat ${CONFIG}`);
    if (!readRes.success) {
      createToast('读取配置失败', 'red');
      return;
    }
    const yamlContent = readRes.content || '';
    const yamlSafe = nextSecret.replaceAll("'", "''");
    const secretLine = `secret: '${yamlSafe}'`;
    const updatedYaml = /^secret\s*:/m.test(yamlContent)
      ? yamlContent.replace(/^secret\s*:.*$/m, secretLine)
      : `${secretLine}\n${yamlContent}`;
    if (await saveUploadedConfig(new File([updatedYaml], 'config.yaml', { type: 'text/yaml' }))) {
      close();
      createToast(nextSecret ? '面板密码已更新并生效' : '已清空面板密码（免密登录）', 'green');
    }
  };
};

export const makeButton = (text: string, handler: () => unknown, className = 'btn'): HTMLButtonElement => {
  const button = document.createElement('button');
  button.classList.add(className);
  button.textContent = text;
  button.onclick = handler;
  return button;
};
