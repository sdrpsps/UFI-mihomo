(() => {
  const env = (typeof window !== 'undefined' && window.__MIHOMO_PLUGIN_CONFIG__) || {};
  const ROOT = env.ROOT || '/data/mihomo';
  const PLUGIN_FILE = `${ROOT}/plugin/mihomo-plugin.js`;
  const BACKUP_FILE = `${PLUGIN_FILE}.bak`;
  const CURL = env.CURL || '/data/data/com.minikano.f50_sms/files/curl';
  const MIXED_PORT = env.MIXED_PORT || 7890;
  const PLUGIN_REPO = env.PLUGIN_REPO || 'sdrpsps/UFI-mihomo';
  const RELEASE_BASE = env.PLUGIN_RELEASE_BASE || `https://github.com/${PLUGIN_REPO}/releases`;
  const API_LATEST = env.PLUGIN_API_LATEST || `https://api.github.com/repos/${PLUGIN_REPO}/releases/latest`;
  const MIRRORS = (() => {
    const out: string[] = [];
    const add = (raw = '') => {
      const t = String(raw || '').trim();
      if (t === 'custom') return;
      const n = t ? (t.endsWith('/') ? t : `${t}/`) : '';
      if (!out.includes(n)) out.push(n);
    };
    if (env.MIRROR_PRESETS) {
      for (const p of env.MIRROR_PRESETS) add(p.value);
    } else {
      add('https://gh-proxy.org/');
      add('https://ghfast.top/');
      add('https://ghproxy.net/');
      add('https://mirror.ghproxy.com/');
    }
    add('');
    return out;
  })();

  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const shQuote = (v: unknown): string => `'${String(v).replaceAll("'", `'"'"'`)}'`;
  const toast = (msg: string, color?: string): void => {
    if (typeof createToast === 'function') createToast(msg, color);
  };

  const decodeB64Utf8 = (b64: string): string => {
    const bin = atob(b64.replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  };

  const readDeviceFile = async (path: string): Promise<string | null> => {
    const marker = '__MH_B64__';
    const end = '__MH_END__';
    const res = await runShellWithRoot(
      `if test -s ${shQuote(path)}; then printf '${marker}'; base64 < ${shQuote(path)}; printf '${end}'; fi`,
      30000,
    );
    if (!res || !res.success || !res.content) return null;
    const raw = String(res.content);
    const s = raw.indexOf(marker);
    const e = raw.indexOf(end, s + marker.length);
    if (s < 0 || e < 0) return null;
    const b64 = raw.slice(s + marker.length, e).trim();
    return b64 ? decodeB64Utf8(b64) : null;
  };

  const cleanupPartialMount = (): void => {
    if (typeof document === 'undefined') return;
    const stale = document.querySelector('#KANO_MIHOMO') as (Element & { remove?: () => void }) | null;
    if (stale && typeof stale.remove === 'function') stale.remove();
  };

  const execPluginSource = async (source: string): Promise<void> => {
    const match = source.match(/<[s]cript>([\s\S]*?)<\/[s]cript>/);
    if (!match || !match[1].trim()) {
      throw new Error('Missing or empty script tag');
    }
    const fn = new Function(match[1]) as () => unknown;
    window.__MIHOMO_PLUGIN_BOOT__ = undefined;
    window.__MIHOMO_PLUGIN_BOOT_ERROR__ = undefined;
    fn();
    const boot = (window as { __MIHOMO_PLUGIN_BOOT__?: Promise<void> }).__MIHOMO_PLUGIN_BOOT__;
    if (boot && typeof boot.then === 'function') await boot;
    if (window.__MIHOMO_PLUGIN_BOOT_ERROR__ !== undefined) {
      throw window.__MIHOMO_PLUGIN_BOOT_ERROR__;
    }
  };

  const bootstrapFirstInstall = async (): Promise<boolean> => {
    const mirrorArgs = MIRRORS.map((m) => shQuote(m || '__DIRECT__')).join(' ');
    const cmd = `
set -e
PLUGIN_DIR=${shQuote(`${ROOT}/plugin`)}
PLUGIN_FILE=${shQuote(PLUGIN_FILE)}
TMP_DIR=${shQuote(`${ROOT}/tmp`)}
CURL_BIN=${shQuote(CURL)}
if ! test -x "$CURL_BIN"; then CURL_BIN=$(command -v curl 2>/dev/null || echo "$CURL_BIN"); fi
mkdir -p "$PLUGIN_DIR" "$TMP_DIR"
MFILE="$TMP_DIR/loader-manifest.json"
PFILE="$TMP_DIR/loader-plugin.js.new"
rm -f "$MFILE" "$PFILE"
fetch_url() {
  rm -f "$2"
  "$CURL_BIN" -fsSL --connect-timeout 15 --max-time 60 "$1" -o "$2" 2>/dev/null \
    || { rm -f "$2"; "$CURL_BIN" -fsSL --connect-timeout 15 --max-time 60 -x "http://127.0.0.1:${MIXED_PORT}" "$1" -o "$2" 2>/dev/null; }
}
calc_sha() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  elif command -v toybox >/dev/null 2>&1 && toybox sha256sum "$1" >/dev/null 2>&1; then toybox sha256sum "$1" | awk '{print $1}'
  elif command -v busybox >/dev/null 2>&1 && busybox sha256sum "$1" >/dev/null 2>&1; then busybox sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then openssl dgst -sha256 "$1" | sed 's/.*= //'
  fi | tr 'A-F' 'a-f' | tr -d ' \\r\\n'
}
OK=0
for RAW_M in ${mirrorArgs}; do
  if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
  if fetch_url "\${M}${RELEASE_BASE}/latest/download/manifest.json" "$MFILE" && test -s "$MFILE"; then OK=1; break; fi
done
if test "$OK" != "1"; then
  TAG=""
  for RAW_M in ${mirrorArgs}; do
    if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
    EFF=$("$CURL_BIN" -fsSLI --connect-timeout 10 --max-time 20 -o /dev/null -w '%{url_effective}' "\${M}${RELEASE_BASE}/latest" 2>/dev/null || true)
    TAG=$(printf '%s' "$EFF" | sed -n 's|.*/releases/tag/\\(v[0-9A-Za-z._-]*\\).*|\\1|p' | head -n 1)
    if test -n "$TAG"; then break; fi
    if fetch_url "\${M}${API_LATEST}" "$MFILE" && test -s "$MFILE"; then
      TAG=$(sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$MFILE" | head -n 1)
      if test -n "$TAG"; then break; fi
    fi
  done
  test -n "$TAG" || { echo 'NO_TAG'; exit 2; }
  for RAW_M in ${mirrorArgs}; do
    if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
    if fetch_url "\${M}${RELEASE_BASE}/download/\${TAG}/manifest.json" "$MFILE" && test -s "$MFILE"; then OK=1; break; fi
  done
fi
test "$OK" = "1" || { echo 'NO_MANIFEST'; exit 2; }
TAG=$(sed -n 's/.*"tag"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$MFILE" | head -n 1)
FILE=$(sed -n 's/.*"file"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$MFILE" | head -n 1)
SHA=$(sed -n 's/.*"sha256"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$MFILE" | head -n 1 | tr 'A-F' 'a-f')
if test -z "$FILE"; then FILE="mihomo-plugin-no-update.js"; fi
test -n "$TAG" && test -n "$SHA" || { echo 'BAD_MANIFEST'; exit 2; }
case "$FILE" in *[!A-Za-z0-9._-]*|'') echo 'BAD_FILE'; exit 2 ;; esac
DL=0
for RAW_M in ${mirrorArgs}; do
  if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
  if fetch_url "\${M}${RELEASE_BASE}/download/\${TAG}/\${FILE}" "$PFILE" && test -s "$PFILE"; then DL=1; break; fi
done
test "$DL" = "1" || { echo 'NO_DOWNLOAD'; exit 2; }
ACTUAL=$(calc_sha "$PFILE")
test -n "$ACTUAL" && test "$ACTUAL" = "$SHA" || { rm -f "$PFILE" "$MFILE"; echo 'SHA_MISMATCH'; exit 3; }
OPEN_TAG='<''script>'
CLOSE_TAG='</''script>'
grep -q "$OPEN_TAG" "$PFILE" && grep -q "$CLOSE_TAG" "$PFILE" || { rm -f "$PFILE" "$MFILE"; echo 'BAD_SCRIPT'; exit 3; }
chmod 644 "$PFILE"
mv "$PFILE" "$PLUGIN_FILE"
rm -f "$MFILE"
echo '__MH_BOOT_OK__'
`;
    const res = await runShellWithRoot(cmd, 120000);
    return !!(res && res.success && String(res.content || '').includes('__MH_BOOT_OK__'));
  };

  void (async () => {
    while (typeof runShellWithRoot !== 'function' || !window.UFI_DATA || !UFI_DATA.lan_ipaddr) {
      await wait(100);
    }

    window.__MIHOMO_LOADER_ACTIVE__ = true;
    window.__MIHOMO_LOADER_VERSION__ = __PLUGIN_VERSION__;
    window.__MIHOMO_LOADER_FALLBACK__ = false;

    const tryBackup = async (): Promise<boolean> => {
      const backup = await readDeviceFile(BACKUP_FILE);
      if (!backup) return false;
      try {
        window.__MIHOMO_LOADER_FALLBACK__ = true;
        await execPluginSource(backup);
        return true;
      } catch {
        cleanupPartialMount();
        window.__MIHOMO_LOADER_FALLBACK__ = false;
        return false;
      }
    };

    const primary = await readDeviceFile(PLUGIN_FILE);
    if (primary) {
      try {
        await execPluginSource(primary);
        return;
      } catch {
        cleanupPartialMount();
        if (await tryBackup()) return;
        toast('mihomo 插件加载失败，且无可用备份', 'red');
        return;
      }
    }

    if (await tryBackup()) return;

    toast('首次使用自带更新版，正在拉取 mihomo 插件本体…');
    const ok = await bootstrapFirstInstall();
    if (!ok) {
      toast('首次拉取 mihomo 插件失败，请检查网络/镜像源或改用不带更新版（mihomo-plugin-no-update.js）', 'red');
      return;
    }

    const fresh = await readDeviceFile(PLUGIN_FILE);
    if (!fresh) {
      toast('已下载插件本体，但读取失败', 'red');
      return;
    }
    try {
      await execPluginSource(fresh);
    } catch {
      cleanupPartialMount();
      toast('首次下载的 mihomo 插件执行失败', 'red');
    }
  })();
})();
