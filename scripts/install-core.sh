#!/system/bin/sh
# Unofficial Mihomo online core installer for compatible ZTE UFI Tools environments.
set -e

ROOT=${ROOT:-/data/mihomo}
BIN=${BIN:-$ROOT/bin/mihomo}
CONFIG_DIR=${CONFIG_DIR:-$ROOT/config}
CONFIG=${CONFIG:-$CONFIG_DIR/config.yaml}
SUB_CONFIG=${SUB_CONFIG:-$CONFIG_DIR/subscriptions.json}
DASHBOARD_DIR=${DASHBOARD_DIR:-$CONFIG_DIR/ui}
SERVICE=${SERVICE:-$ROOT/scripts/mihomo.service}
UPDATE_SUB_SCRIPT_PATH=${UPDATE_SUB_SCRIPT_PATH:-$ROOT/scripts/update-sub.sh}
CURL=${CURL:-/data/data/com.minikano.f50_sms/files/curl}
MIXED_PORT=${MIXED_PORT:-7890}
GITHUB_RELEASE_BASE=${GITHUB_RELEASE_BASE:-https://github.com/MetaCubeX/mihomo/releases}
GITHUB_API_LATEST=${GITHUB_API_LATEST:-https://api.github.com/repos/MetaCubeX/mihomo/releases/latest}
MIRROR_LIST=${MIRROR_LIST:-https://gh-proxy.org/ __DIRECT__}
CUSTOM_VERSION=${CUSTOM_VERSION:-}
DIRECT_URL=${DIRECT_URL:-}
DEFAULT_CONFIG_FILE=${DEFAULT_CONFIG_FILE:-$ROOT/tmp/default.config.yaml}
SERVICE_SRC_FILE=${SERVICE_SRC_FILE:-$ROOT/tmp/mihomo.service.new}
UPDATE_SUB_SRC_FILE=${UPDATE_SUB_SRC_FILE:-$ROOT/tmp/update-sub.sh.new}
INSTALL_RC_PATH=${INSTALL_RC_PATH:-$ROOT/run/install.rc}
INSTALL_PID_PATH=${INSTALL_PID_PATH:-$ROOT/run/install.pid}

trap 'RC=$?; echo "$RC" > "$INSTALL_RC_PATH"; rm -f "$INSTALL_PID_PATH"' EXIT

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
  "$CURL_BIN" -fsSL --connect-timeout 15 --max-time 90 "$URL" -o "$OUT" 2>&1 \
    || "$CURL_BIN" -fsSL --connect-timeout 15 --max-time 90 -x "http://127.0.0.1:$MIXED_PORT" "$URL" -o "$OUT" 2>&1
}

fetch_download() {
  URL="$1"
  OUT="$2"
  HDR="$3"
  rm -f "$OUT" "$HDR"
  "$CURL_BIN" -fsSL -D "$HDR" --connect-timeout 15 --max-time 300 "$URL" -o "$OUT" 2>&1 \
    || {
      rm -f "$OUT" "$HDR"
      "$CURL_BIN" -fsSL -D "$HDR" --connect-timeout 15 --max-time 300 -x "http://127.0.0.1:$MIXED_PORT" "$URL" -o "$OUT" 2>&1
    }
}

decompress_gz() {
  SRC="$1"
  DST="$2"
  rm -f "$DST"
  for CMD in "gzip -dc" "gunzip -c" "zcat" "toybox gzip -dc" "toybox gunzip -c" "busybox gzip -dc"; do
    if $CMD "$SRC" > "$DST" 2>/dev/null && test -s "$DST"; then
      return 0
    fi
  done
  rm -f "$DST"
  return 1
}

stage '[1/7] 检测设备架构与版本'
MACHINE=$(uname -m 2>/dev/null || echo unknown)
ABI=$(getprop ro.product.cpu.abi 2>/dev/null || true)
ABI2=$(getprop ro.product.cpu.abilist 2>/dev/null || true)
case "$ABI" in
  arm64-v8a|aarch64|arm64) ARCH=arm64-v8 ;;
  armeabi-v7a|armeabi|armv7*|armhf) ARCH=armv7 ;;
  x86_64|amd64) ARCH=amd64 ;;
  x86|i386|i486|i586|i686) ARCH=386 ;;
  *)
    case "$MACHINE $ABI2" in
      *arm64-v8a*|*aarch64*|*arm64*) ARCH=arm64-v8 ;;
      *armeabi-v7a*|*armeabi*|*armv8l*|*armv7*|*armhf*) ARCH=armv7 ;;
      *x86_64*|*amd64*) ARCH=amd64 ;;
      *x86*|*i386*|*i486*|*i586*|*i686*) ARCH=386 ;;
      *) echo "不支持的架构: uname=$MACHINE, abi=$ABI, abilist=$ABI2"; exit 3 ;;
    esac
    ;;
esac

TAG="$CUSTOM_VERSION"
if test -z "$DIRECT_URL" && test -z "$TAG"; then
  rm -f "$ROOT/tmp/latest.json" "$ROOT/tmp/latest.html"
  for RAW_M in $MIRROR_LIST; do
    if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
    LATEST_URL="${M}${GITHUB_RELEASE_BASE}/latest"
    stage "探测最新版本: $LATEST_URL"
    EFF_URL=$("$CURL_BIN" -fsSLI --connect-timeout 10 --max-time 20 -o /dev/null -w '%{url_effective}' "$LATEST_URL" 2>/dev/null || true)
    TAG=$(printf '%s' "$EFF_URL" | sed -n 's|.*/releases/tag/\(v[0-9A-Za-z._-]*\).*|\1|p' | head -n 1)
    if test -n "$TAG"; then stage "通过镜像重定向获取到版本: $TAG ($M)"; break; fi
    if fetch_file "$LATEST_URL" "$ROOT/tmp/latest.html"; then
      TAG=$(sed -n 's|.*/releases/tag/\(v[0-9A-Za-z._-]*\).*|\1|p' "$ROOT/tmp/latest.html" | head -n 1)
      if test -n "$TAG"; then stage "通过镜像页面获取到版本: $TAG ($M)"; break; fi
    fi
  done
  if test -z "$TAG"; then
    for RAW_M in $MIRROR_LIST; do
      if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
      API_URL="${M}${GITHUB_API_LATEST}"
      stage "尝试 GitHub API: $API_URL"
      if fetch_file "$API_URL" "$ROOT/tmp/latest.json"; then
        TAG=$(sed -n 's/.*"tag_name"[ ]*:[ ]*"\([^"]*\)".*/\1/p' "$ROOT/tmp/latest.json" | head -n 1)
        if test -n "$TAG"; then stage "通过 GitHub API 获取到版本: $TAG ($M)"; break; fi
      fi
    done
  fi
  if test -z "$TAG"; then
    stage '无法自动获取最新版本号，请更换 GitHub 镜像源、填写版本号或手动上传内核'
    exit 2
  fi
fi
stage "架构=android-$ARCH, 版本=${TAG:-自定义直链}"

stage '[2/7] 通过镜像源下载 Android 内核'
rm -f "$ROOT/tmp/mihomo.download" "$ROOT/tmp/mihomo.headers" "$BIN.new"
DOWNLOADED=0
if test -n "$DIRECT_URL"; then
  stage "尝试直链下载: $DIRECT_URL"
  if fetch_download "$DIRECT_URL" "$ROOT/tmp/mihomo.download" "$ROOT/tmp/mihomo.headers" && test -s "$ROOT/tmp/mihomo.download"; then
    DOWNLOADED=1
  fi
else
  RAW_ASSET="${GITHUB_RELEASE_BASE}/download/${TAG}/mihomo-android-${ARCH}-${TAG}.gz"
  for RAW_M in $MIRROR_LIST; do
    if test "$RAW_M" = "__DIRECT__"; then M=""; else M="$RAW_M"; fi
    TRY_URL="${M}${RAW_ASSET}"
    stage "尝试下载: $TRY_URL"
    if fetch_download "$TRY_URL" "$ROOT/tmp/mihomo.download" "$ROOT/tmp/mihomo.headers" && test -s "$ROOT/tmp/mihomo.download"; then
      DOWNLOADED=1
      stage "下载成功: $TRY_URL"
      break
    fi
  done
fi
if test "$DOWNLOADED" != "1"; then
  stage '所有镜像源均下载失败，请更换自定义镜像源或使用手动上传内核'
  exit 2
fi

stage '[3/7] 解压并验证内核'
cp "$ROOT/tmp/mihomo.download" "$ROOT/tmp/mihomo.download.gz"
if decompress_gz "$ROOT/tmp/mihomo.download.gz" "$BIN.new"; then
  stage 'gzip 解压成功'
else
  # 若不是 gzip 包（例如自定义直链下载的是裸 ELF 二进制），再直接拷贝
  MAGIC=$(head -c 2 "$ROOT/tmp/mihomo.download" 2>/dev/null | od -An -tx1 2>/dev/null | tr -d ' \n' || true)
  if test "$MAGIC" = "1f8b"; then
    stage '错误：下载文件是 .gz 压缩包，但设备缺少可用的 gzip/gunzip 解压命令'
    exit 3
  fi
  cp "$ROOT/tmp/mihomo.download" "$BIN.new"
fi
rm -f "$ROOT/tmp/mihomo.download.gz"
chmod 755 "$BIN.new"
"$BIN.new" -v

stage '[4/7] 创建并校验配置'
if ! test -f "$CONFIG"; then
  cp "$DEFAULT_CONFIG_FILE" "$CONFIG"
  chmod 600 "$CONFIG"
elif grep -q "$ROOT/dashboard" "$CONFIG" 2>/dev/null; then
  stage "自动修正旧配置 external-ui 路径 -> $DASHBOARD_DIR"
  sed "s|$ROOT/dashboard|$DASHBOARD_DIR|g" "$CONFIG" > "$CONFIG.fix" && mv "$CONFIG.fix" "$CONFIG"
  chmod 600 "$CONFIG"
fi
if ! test -f "$SUB_CONFIG"; then
  echo '{}' > "$SUB_CONFIG"
  chmod 600 "$SUB_CONFIG"
fi
"$BIN.new" -t -d "$CONFIG_DIR" -f "$CONFIG"

stage '[5/7] 安装服务与订阅脚本'
mkdir -p "$ROOT/scripts"
if test -f "$SERVICE_SRC_FILE"; then
  mv "$SERVICE_SRC_FILE" "$SERVICE"
  chmod 755 "$SERVICE"
fi
if test -f "$UPDATE_SUB_SRC_FILE"; then
  mv "$UPDATE_SUB_SRC_FILE" "$UPDATE_SUB_SCRIPT_PATH"
  chmod 755 "$UPDATE_SUB_SCRIPT_PATH"
fi

stage '[6/7] 启动服务'
if test -x "$SERVICE"; then sh "$SERVICE" stop || true; fi
rm -f "$BIN.bak"
if test -x "$BIN"; then mv "$BIN" "$BIN.bak"; fi
mv "$BIN.new" "$BIN"
if "$BIN" -t -d "$CONFIG_DIR" -f "$CONFIG" && sh "$SERVICE" start; then
  rm -f "$BIN.bak"
else
  if test -x "$BIN.bak"; then
    mv "$BIN.bak" "$BIN"
    sh "$SERVICE" start || true
  fi
  echo '新内核启动失败，已回滚旧内核'
  exit 4
fi

rm -rf "$ROOT/tmp/mihomo.download" "$ROOT/tmp/mihomo.headers" "$ROOT/tmp/latest.json" "$ROOT/tmp/latest.html" "$DEFAULT_CONFIG_FILE"
stage '[7/7] 安装完成'
"$BIN" -v | head -n 1
