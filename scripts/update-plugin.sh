#!/system/bin/sh
# Unofficial Mihomo plugin self-updater for compatible ZTE UFI Tools environments.
set -e

ROOT=${ROOT:-/data/mihomo}
PLUGIN_DIR=${PLUGIN_DIR:-$ROOT/plugin}
PLUGIN_FILE=${PLUGIN_FILE:-$PLUGIN_DIR/mihomo-plugin.js}
PLUGIN_BACKUP_FILE=${PLUGIN_BACKUP_FILE:-$PLUGIN_FILE.bak}
CURL=${CURL:-/data/data/com.minikano.f50_sms/files/curl}
MIXED_PORT=${MIXED_PORT:-7890}
PLUGIN_RELEASE_BASE=${PLUGIN_RELEASE_BASE:-https://github.com/sdrpsps/UFI-mihomo/releases}
PLUGIN_API_LATEST=${PLUGIN_API_LATEST:-https://api.github.com/repos/sdrpsps/UFI-mihomo/releases/latest}
MIRROR_LIST=${MIRROR_LIST:-https://gh-proxy.org/ __DIRECT__}
CUSTOM_VERSION=${CUSTOM_VERSION:-}
DIRECT_URL=${DIRECT_URL:-}
MODE=${1:-${MODE:-update}}
UPDATE_RC_PATH=${UPDATE_RC_PATH:-}
UPDATE_PID_PATH=${UPDATE_PID_PATH:-}

if test -n "$UPDATE_RC_PATH"; then
  trap 'RC=$?; echo "$RC" > "$UPDATE_RC_PATH"; rm -f "$UPDATE_PID_PATH"' EXIT
fi

stage() {
  TS=$(date '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo '')
  if test -n "$TS"; then
    printf '[%s] %s\n' "$TS" "$1"
  else
    printf '%s\n' "$1"
  fi
}

CURL_BIN="$CURL"
if ! test -x "$CURL_BIN"; then
  CURL_BIN=$(command -v curl 2>/dev/null || echo "$CURL_BIN")
fi

fetch_file() {
  URL="$1"
  OUT="$2"
  rm -f "$OUT"
  "$CURL_BIN" -fsSL --connect-timeout 15 --max-time 60 "$URL" -o "$OUT" 2>&1 \
    || {
      rm -f "$OUT"
      "$CURL_BIN" -fsSL --connect-timeout 15 --max-time 60 -x "http://127.0.0.1:$MIXED_PORT" "$URL" -o "$OUT" 2>&1
    }
}

calc_sha256() {
  FILE="$1"
  OUT=""
  if command -v sha256sum >/dev/null 2>&1; then
    OUT=$(sha256sum "$FILE" 2>/dev/null | awk '{print $1}')
  elif command -v toybox >/dev/null 2>&1 && toybox sha256sum "$FILE" >/dev/null 2>&1; then
    OUT=$(toybox sha256sum "$FILE" 2>/dev/null | awk '{print $1}')
  elif command -v busybox >/dev/null 2>&1 && busybox sha256sum "$FILE" >/dev/null 2>&1; then
    OUT=$(busybox sha256sum "$FILE" 2>/dev/null | awk '{print $1}')
  elif command -v shasum >/dev/null 2>&1; then
    OUT=$(shasum -a 256 "$FILE" 2>/dev/null | awk '{print $1}')
  elif command -v openssl >/dev/null 2>&1; then
    OUT=$(openssl dgst -sha256 "$FILE" 2>/dev/null | sed 's/.*= //')
  fi
  printf '%s' "$OUT" | tr 'A-F' 'a-f' | tr -d ' \r\n'
}

json_str() {
  FILE="$1"
  KEY="$2"
  sed -n "s/.*\"$KEY\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$FILE" | head -n 1
}

MANIFEST_VERSION=""
MANIFEST_TAG=""
MANIFEST_FILE=""
MANIFEST_SHA256=""

parse_manifest() {
  MFILE="$1"
  test -s "$MFILE" || return 1
  MANIFEST_VERSION=$(json_str "$MFILE" "version")
  MANIFEST_TAG=$(json_str "$MFILE" "tag")
  MANIFEST_FILE=$(json_str "$MFILE" "file")
  MANIFEST_SHA256=$(json_str "$MFILE" "sha256" | tr 'A-F' 'a-f')
  if test -z "$MANIFEST_FILE"; then MANIFEST_FILE="mihomo-plugin-no-update.js"; fi
  if test -z "$MANIFEST_TAG" && test -n "$MANIFEST_VERSION"; then
    case "$MANIFEST_VERSION" in
      v*) MANIFEST_TAG="$MANIFEST_VERSION" ;;
      *) MANIFEST_TAG="v$MANIFEST_VERSION" ;;
    esac
  fi
  test -n "$MANIFEST_VERSION" || return 1
  test -n "$MANIFEST_TAG" || return 1
  case "$MANIFEST_FILE" in
    *[!A-Za-z0-9._-]*|'') return 1 ;;
  esac
  if test -n "$MANIFEST_SHA256"; then
    LEN=$(printf '%s' "$MANIFEST_SHA256" | wc -c | tr -d ' \r\n')
    case "$MANIFEST_SHA256" in
      *[!0-9a-f]*) return 1 ;;
    esac
    test "$LEN" = "64" || return 1
  else
    return 1
  fi
  return 0
}

normalize_tag() {
  RAW="$1"
  case "$RAW" in
    v*) printf '%s' "$RAW" ;;
    *) printf 'v%s' "$RAW" ;;
  esac
}

fetch_manifest() {
  OUT="$1"
  rm -f "$OUT" "$ROOT/tmp/plugin-latest.html" "$ROOT/tmp/plugin-latest.json"

  if test -n "$CUSTOM_VERSION"; then
    TAG=$(normalize_tag "$CUSTOM_VERSION")
    for RAW_M in $MIRROR_LIST; do
      if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
      TRY_URL="${M}${PLUGIN_RELEASE_BASE}/download/${TAG}/manifest.json"
      if test "$MODE" != "check"; then stage "拉取指定版本清单: $TRY_URL"; fi
      if fetch_file "$TRY_URL" "$OUT" >/dev/null 2>&1 && parse_manifest "$OUT"; then
        return 0
      fi
    done
    return 1
  fi

  for RAW_M in $MIRROR_LIST; do
    if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
    TRY_URL="${M}${PLUGIN_RELEASE_BASE}/latest/download/manifest.json"
    if test "$MODE" != "check"; then stage "探测最新插件清单: $TRY_URL"; fi
    if fetch_file "$TRY_URL" "$OUT" >/dev/null 2>&1 && parse_manifest "$OUT"; then
      return 0
    fi
  done

  TAG=""
  for RAW_M in $MIRROR_LIST; do
    if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
    LATEST_URL="${M}${PLUGIN_RELEASE_BASE}/latest"
    EFF_URL=$("$CURL_BIN" -fsSLI --connect-timeout 10 --max-time 20 -o /dev/null -w '%{url_effective}' "$LATEST_URL" 2>/dev/null || true)
    TAG=$(printf '%s' "$EFF_URL" | sed -n 's|.*/releases/tag/\(v[0-9A-Za-z._-]*\).*|\1|p' | head -n 1)
    if test -n "$TAG"; then break; fi
    if fetch_file "$LATEST_URL" "$ROOT/tmp/plugin-latest.html" >/dev/null 2>&1; then
      TAG=$(sed -n 's|.*/releases/tag/\(v[0-9A-Za-z._-]*\).*|\1|p' "$ROOT/tmp/plugin-latest.html" | head -n 1)
      if test -n "$TAG"; then break; fi
    fi
  done

  if test -z "$TAG"; then
    for RAW_M in $MIRROR_LIST; do
      if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
      API_URL="${M}${PLUGIN_API_LATEST}"
      if fetch_file "$API_URL" "$ROOT/tmp/plugin-latest.json" >/dev/null 2>&1; then
        TAG=$(sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/tmp/plugin-latest.json" | head -n 1)
        if test -n "$TAG"; then break; fi
      fi
    done
  fi

  if test -n "$TAG"; then
    for RAW_M in $MIRROR_LIST; do
      if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
      TRY_URL="${M}${PLUGIN_RELEASE_BASE}/download/${TAG}/manifest.json"
      if test "$MODE" != "check"; then stage "拉取版本清单: $TRY_URL"; fi
      if fetch_file "$TRY_URL" "$OUT" >/dev/null 2>&1 && parse_manifest "$OUT"; then
        return 0
      fi
    done
  fi

  return 1
}

validate_plugin_structure() {
  FILE="$1"
  test -s "$FILE" || return 1
  SZ=$(wc -c < "$FILE" 2>/dev/null | tr -d ' \r\n' || echo 0)
  case "$SZ" in ''|*[!0-9]*) SZ=0 ;; esac
  if test "$SZ" -lt 64; then
    stage "错误：插件文件体积异常 (${SZ} 字节)"
    return 1
  fi
  HEAD_LOWER=$(head -c 64 "$FILE" 2>/dev/null | tr 'A-Z' 'a-z')
  case "$HEAD_LOWER" in
    *'<html'*|*'<!doctype'*)
      stage "错误：下载内容似乎是 HTML 错误页面"
      return 1
      ;;
  esac
  if ! grep -q '<script>' "$FILE" 2>/dev/null || ! grep -q '</script>' "$FILE" 2>/dev/null; then
    stage "错误：插件缺少 <script>...</script> 标签结构"
    return 1
  fi
  INNER_LEN=$(awk '
    /<script>/ { in_s=1; sub(/.*<script>/, ""); }
    in_s {
      if (/<\/script>/) { sub(/<\/script>.*/, ""); total += length($0); in_s=0; exit; }
      total += length($0);
    }
    END { print total + 0; }
  ' "$FILE" 2>/dev/null || echo 0)
  case "$INNER_LEN" in ''|*[!0-9]*) INNER_LEN=0 ;; esac
  if test "$INNER_LEN" -lt 16; then
    stage "错误：插件 <script> 正文为空或过短"
    return 1
  fi
  return 0
}

mkdir -p "$ROOT/tmp"

if test "$MODE" = "check"; then
  CHECK_TMP="$ROOT/tmp/plugin-manifest.check.json"
  if ! fetch_manifest "$CHECK_TMP"; then
    echo "无法获取插件发布清单（manifest.json），请检查镜像源或网络" >&2
    rm -f "$CHECK_TMP"
    exit 2
  fi
  cat "$CHECK_TMP"
  rm -f "$CHECK_TMP"
  exit 0
fi

MANIFEST_TMP="$ROOT/tmp/plugin-manifest.json"
TMP_PLUGIN="$ROOT/tmp/mihomo-plugin.js.new"
rm -f "$MANIFEST_TMP" "$TMP_PLUGIN"

stage '[1/5] 获取插件发布清单'
if test -n "$DIRECT_URL"; then
  stage "使用自定义直链模式: $DIRECT_URL"
else
  if ! fetch_manifest "$MANIFEST_TMP"; then
    stage '无法获取插件 manifest.json，请更换 GitHub 镜像源或稍后重试'
    exit 2
  fi
  SHORT_SHA=$(printf '%s' "$MANIFEST_SHA256" | cut -c1-12)
  stage "目标版本: ${MANIFEST_TAG}（文件: ${MANIFEST_FILE}, sha256: ${SHORT_SHA}...）"
fi

stage '[2/5] 下载新版插件'
DOWNLOADED=0
if test -n "$DIRECT_URL"; then
  if fetch_file "$DIRECT_URL" "$TMP_PLUGIN" && test -s "$TMP_PLUGIN"; then
    DOWNLOADED=1
  fi
else
  RAW_ASSET="${PLUGIN_RELEASE_BASE}/download/${MANIFEST_TAG}/${MANIFEST_FILE}"
  for RAW_M in $MIRROR_LIST; do
    if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
    TRY_URL="${M}${RAW_ASSET}"
    stage "尝试下载: $TRY_URL"
    if fetch_file "$TRY_URL" "$TMP_PLUGIN" && test -s "$TMP_PLUGIN"; then
      DOWNLOADED=1
      stage "下载成功: $TRY_URL"
      break
    fi
  done
fi

if test "$DOWNLOADED" != "1"; then
  rm -f "$TMP_PLUGIN" "$MANIFEST_TMP"
  stage '所有镜像源均下载插件失败，请更换镜像源或使用手动上传'
  exit 2
fi

stage '[3/5] 校验 SHA-256 与脚本结构'
if test -n "$MANIFEST_SHA256"; then
  ACTUAL_SHA=$(calc_sha256 "$TMP_PLUGIN")
  if test -z "$ACTUAL_SHA"; then
    rm -f "$TMP_PLUGIN" "$MANIFEST_TMP"
    stage '错误：设备缺少可用的 SHA-256 校验工具（sha256sum / shasum / openssl）'
    exit 3
  fi
  if test "$ACTUAL_SHA" != "$MANIFEST_SHA256"; then
    rm -f "$TMP_PLUGIN" "$MANIFEST_TMP"
    stage "错误：SHA-256 校验不匹配！期望=$MANIFEST_SHA256 实际=$ACTUAL_SHA"
    exit 3
  fi
  stage "SHA-256 校验通过: $ACTUAL_SHA"
fi

if ! validate_plugin_structure "$TMP_PLUGIN"; then
  rm -f "$TMP_PLUGIN" "$MANIFEST_TMP"
  exit 3
fi
stage '脚本结构校验通过'

stage '[4/5] 备份旧版并原子替换'
mkdir -p "$PLUGIN_DIR"
STAGE_FILE="$PLUGIN_DIR/.mihomo-plugin.js.stage"
rm -f "$STAGE_FILE"
cp "$TMP_PLUGIN" "$STAGE_FILE"
chmod 644 "$STAGE_FILE"

BACKUP_STATUS="无旧版可备份"
if test -s "$PLUGIN_FILE"; then
  cp "$PLUGIN_FILE" "$PLUGIN_BACKUP_FILE.tmp"
  chmod 644 "$PLUGIN_BACKUP_FILE.tmp"
  mv "$PLUGIN_BACKUP_FILE.tmp" "$PLUGIN_BACKUP_FILE"
  BACKUP_STATUS="已备份至 $PLUGIN_BACKUP_FILE"
fi

mv "$STAGE_FILE" "$PLUGIN_FILE"
rm -f "$TMP_PLUGIN" "$MANIFEST_TMP" "$ROOT/tmp/plugin-latest.html" "$ROOT/tmp/plugin-latest.json"

stage '[5/5] 插件更新完成'
stage "已更新至 ${MANIFEST_TAG:-自定义直链} -> $PLUGIN_FILE（$BACKUP_STATUS）"
