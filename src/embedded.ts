import {
  BIN,
  BOOT,
  CONFIG,
  CONFIG_DIR,
  DASHBOARD_DIR,
  LOG_DIR,
  PLUGIN_DIR,
  ROOT,
  SERVICE,
  SUB_DIR,
  UPDATE_SUB_SCRIPT_PATH,
  shQuote,
} from './config';

// Embedded device-side scripts (injected at build time from device/mihomo.service, device/update-sub.sh, device/install-core.sh, device/update-plugin.sh)
export const SERVICE_SCRIPT_B64: string = __SERVICE_SCRIPT_B64__;
export const UPDATE_SUB_SCRIPT_B64: string = __UPDATE_SUB_SCRIPT_B64__;
export const INSTALL_CORE_SCRIPT_B64: string = __INSTALL_CORE_SCRIPT_B64__;
export const UPDATE_PLUGIN_SCRIPT_B64: string = __UPDATE_PLUGIN_SCRIPT_B64__;

export const INIT_DIRS_SH = `mkdir -p ${ROOT}/bin ${CONFIG_DIR} ${ROOT}/scripts ${ROOT}/run ${ROOT}/tmp ${SUB_DIR} ${DASHBOARD_DIR} ${LOG_DIR} ${PLUGIN_DIR}`;

export const WRITE_SCRIPTS_SH = `
    echo ${shQuote(SERVICE_SCRIPT_B64)} | base64 -d > ${SERVICE}
    chmod 755 ${SERVICE}
    echo ${shQuote(UPDATE_SUB_SCRIPT_B64)} | base64 -d > ${UPDATE_SUB_SCRIPT_PATH}
    chmod 755 ${UPDATE_SUB_SCRIPT_PATH}`;

export const DECOMPRESS_FN_SH = `
    decompress_gz() {
      SRC="$1"; DST="$2"; rm -f "$DST"
      for CMD in "gzip -dc" "gunzip -c" "zcat" "toybox gzip -dc" "toybox gunzip -c" "busybox gzip -dc"; do
        if $CMD "$SRC" > "$DST" 2>/dev/null && test -s "$DST"; then return 0; fi
      done
      rm -f "$DST"; return 1
    }`;

export const SWAP_AND_START_SH = `
    if test -x ${SERVICE}; then sh ${SERVICE} stop || true; fi
    rm -f ${BIN}.bak
    if test -x ${BIN}; then mv ${BIN} ${BIN}.bak; fi
    mv ${BIN}.new ${BIN}
    if ${BIN} -t -d ${CONFIG_DIR} -f ${CONFIG} && sh ${SERVICE} start; then
      rm -f ${BIN}.bak
    else
      if test -x ${BIN}.bak; then
        mv ${BIN}.bak ${BIN}
        sh ${SERVICE} start || true
      fi
      echo '新内核启动失败，已回滚旧内核'
      exit 4
    fi`;

export const REMOVE_BOOT_SH = `if test -f ${BOOT}; then (grep -vF '${SERVICE} start' ${BOOT} || true) > ${BOOT}.tmp && mv ${BOOT}.tmp ${BOOT}; fi`;
