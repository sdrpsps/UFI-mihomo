# 适配中兴随身 WiFi 的 mihomo 插件（UFI Tools）

面向 **UFI Tools** 的第三方 **mihomo (Clash.Meta)** 管理与 **IPv4 / IPv6 双栈 TProxy 透明代理**插件，目前基于**中兴 V50** 开发与实测，理论上同样兼容中兴 F50 / U30 Air 等支持 UFI Tools 的 Android 随身 WiFi 设备。

## 界面预览

### 主面板（展开状态与操作按钮）

![mihomo 主面板](./docs/images/panel.png)

### 检查 / 更新插件弹窗（自带更新版）

![检查与更新插件弹窗](./docs/images/plugin-update.png)

### 导入订阅与定时更新设置

![导入订阅与定时更新设置](./docs/images/subscriptions.png)

### 四标签日志查看器

![四标签日志查看器](./docs/images/log-viewer.png)

## 版本选择

仓库每次发布都会在 [GitHub Releases](https://github.com/sdrpsps/UFI-mihomo/releases/latest) 提供 [`mihomo-plugin-auto-update.js`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/mihomo-plugin-auto-update.js)、[`mihomo-plugin-no-update.js`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/mihomo-plugin-no-update.js) 与 [`manifest.json`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/manifest.json)（以及 `SHA256SUMS.txt`），编译产物不再提交到仓库目录中：

| 版本 | 文件 | 适用场景 | 后续更新方式 |
| --- | --- | --- | --- |
| **自带更新版（推荐）** | [`mihomo-plugin-auto-update.js`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/mihomo-plugin-auto-update.js) | 大多数用户、联网设备 | 只需首次导入一次，后续在插件内点「更新插件」一键升级，失败自动回退 `.bak` |
| **不带更新版** | [`mihomo-plugin-no-update.js`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/mihomo-plugin-no-update.js) | 纯离线环境、无需在线自更新 | 手动在 UFI Tools「插件设置」重新导入新版，或切换到自带更新版 |

## 环境要求

- 已获取 root 权限并开启 UFI Tools **高级功能**；
- UFI Tools 页面提供 `runShellWithRoot`、`createToast`、`createFixedToast`、`collapseGen` 等全局 API；
- 系统具备 `gzip`、`nohup`、`iptables`、`ip rule`、`pgrep`、`base64`、`awk`、`sed` 等基础命令；
- UFI Tools 内置 `curl` 位于 `/data/data/com.minikano.f50_sms/files/curl`。

> 当前服务脚本默认使用 `br0` 作为热点 LAN 接口，如果目标固件的接口名不同，请修改 `device/mihomo.service` 顶部的 `LAN_IF` 变量。

---

## 第一次安装教程（从零到可用）

### 步骤 1：导入插件到 UFI Tools

#### 方式 A：导入自带更新版（推荐）

1. 从 [GitHub Releases](https://github.com/sdrpsps/UFI-mihomo/releases/latest) 下载 [`mihomo-plugin-auto-update.js`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/mihomo-plugin-auto-update.js)。
2. 打开 UFI Tools 后台 → **插件设置**，导入 `mihomo-plugin-auto-update.js` 并**保存后刷新页面**。
3. 首次打开页面时，会自动通过 GitHub 镜像源（失败自动回退 + 本地 `7890` 代理）拉取最新 `manifest.json` 与 `mihomo-plugin-no-update.js`，校验 **SHA-256** 与 `<script>` 结构后存入 `/data/mihomo/plugin/mihomo-plugin.js` 并自动加载。
4. 页面出现 **mihomo** 折叠面板（标题旁带版本号徽章，如 `v1.0.0`）即表示插件加载成功。

> 如果设备处于**完全离线**环境、首次拉取提示失败，请先改用下方「方式 B」导入不带更新版，后续联网后即可再切换到自带更新版。

#### 方式 B：导入不带更新版（离线直装）

1. 从 [GitHub Releases](https://github.com/sdrpsps/UFI-mihomo/releases/latest) 下载 [`mihomo-plugin-no-update.js`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/mihomo-plugin-no-update.js)。
2. 打开 UFI Tools 后台 → **插件设置**，导入 `mihomo-plugin-no-update.js` 并**保存后刷新页面**。
3. 页面出现 **mihomo** 折叠面板即可继续下一步。

### 步骤 2：安装 mihomo 内核

展开页面中的 **mihomo** 折叠面板，点击 **安装/在线更新内核**，在弹窗中任选一种方式：

- **在线镜像安装（推荐）**：
  1. 选择 GitHub 镜像源（默认 `gh-proxy.org（推荐）`），失败时会自动按序回退 `ghfast.top`、`ghproxy.net`、`mirror.ghproxy.com`、直连 GitHub 与本地 `7890` 代理；也支持填写自定义镜像前缀。
  2. 版本号留空即可自动获取最新版（也可指定如 `v1.19.34` 或填写自定义直链）。
  3. 点击 **开始下载安装**。脚本会自动识别设备 Android ABI（`arm64-v8` / `armv7` / `amd64` / `386`），下载解压并执行 `mihomo -v` 与 `mihomo -t` 校验后启动服务。
- **离线手动上传内核**：
  1. 提前下载对应架构的官方 `mihomo-android-*.gz` 压缩包或裸 ELF 二进制文件。
  2. 点击弹窗内的 **手动上传内核**，选择文件上传（支持首次离线初始化安装，自动校验并启动）。

### 步骤 3：导入订阅或配置

任选以下一种方式写入代理配置：

- **导入订阅链接（推荐）**：
  1. 点击 **导入/订阅设置**，填入标准 Clash / Mihomo YAML 订阅链接，按需修改 `User-Agent`（默认 `clash-verge/v1.7.7`）。
  2. 保持勾选 **自动注入/保留 UFI TProxy(7893)、DNS(1053) 与面板(9090) 配置（推荐）**，插件会自动清理冲突的 `port` / `socks-port` / `redir-port` / `tun` 块并注入低功耗参数。
  3. 如需定期更新，勾选 **启用定时自动更新订阅** 并选择间隔（`6 / 12 / 24 / 72 / 168` 小时或自定义小时数）。
  4. 点击 **保存并立即导入**，通过 `mihomo -t` 校验后会自动生效。
- **手动上传 / 在线编辑**：
  - 直接点击 **上传配置** 上传自己的完整 `config.yaml`（不超过 4MB），或点击 **编辑配置** 在线修改并点 **校验并保存**。

### 步骤 4：打开面板与设置开机自启

1. 点击 **打开面板**，将在新窗口打开 Zashboard Web 面板（默认免密登录，自动携带当前配置的 `secret`）。
   - 如需设置或修改面板密码，点击 **面板密码**，支持手动输入、**随机生成** 或 **清空密码**。
2. 如需随设备重启自动运行，点击 **开机自启**（按钮高亮表示已写入 `/sdcard/ufi_tools_boot.sh`）。
3. 排查运行状态时可点击 **查看日志**，弹窗顶部可一键切换 **内核日志 / 订阅日志 / 安装日志 / 插件日志**，支持按级别筛选、关键词搜索、复制、下载与实时刷新。

---

## 后续更新教程

### 1. 在线一键更新插件（自带更新版）

使用 `mihomo-plugin-auto-update.js` 导入的用户，以后**永远不需要再手动重新导入插件**：

1. 展开 **mihomo** 折叠面板，点击 **更新插件**。
2. 弹窗会显示：
   - **当前运行版本**（如 `v1.0.0`）
   - **运行模式**：`自带更新版（支持一键更新并刷新生效）`
   - **设备端本体** 版本与 **可回滚备份**（`.bak`）状态
3. 点击 **检查更新**，插件会共用 GitHub 镜像源配置（自动回退 + 本地 `7890` 代理）拉取 `manifest.json`，显示远端版本号、体积与 SHA-256 摘要。
4. 若发现新版本（也可在「指定插件版本」框中填写指定 tag，如 `v1.1.0`），点击 **立即更新插件**：
   - 后台自动执行：获取清单 → 镜像回退下载 → **SHA-256 校验** + **`<script>` 结构校验** → 备份旧版为 `.bak` → 原子替换 `/data/mihomo/plugin/mihomo-plugin.js`。
5. 完成后在确认弹窗点击 **立即刷新**，新版本即刻生效。

> 更新日志可在弹窗内实时查看，也可在「查看日志」→ **插件日志**（`/data/mihomo/logs/plugin-update.log`）中回溯。

### 2. 离线上传插件与版本回滚

- **离线手动更新插件**：
  1. 从 [GitHub Releases](https://github.com/sdrpsps/UFI-mihomo/releases/latest) 下载新版 [`mihomo-plugin-no-update.js`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/mihomo-plugin-no-update.js)。
  2. 点击 **更新插件** → **手动上传插件**，选择文件上传（上限 5MB）。
  3. 浏览器端会先校验 `<script>` 标签与 JS 语法，通过后再备份旧版为 `.bak` 并原子替换，随后按提示刷新页面生效。
- **异常自动回退**：
  - 如果新版插件在加载或初始化启动过程中报错，会自动清理半挂载的 `#KANO_MIHOMO` 节点并回退加载 `.bak` 备份，同时弹出红色提示：`新版插件加载失败，已自动回退到上一版本（.bak）`，避免界面白屏。
- **手动回滚旧版**：
  - 只要设备上存在 `.bak` 备份，打开 **更新插件** 弹窗即可看到 **回滚旧版** 按钮；点击后会将当前文件另存为 `mihomo-plugin.js.failed`，用 `.bak` 原子恢复并提示刷新。

### 3. 从不带更新版切换到自带更新版

如果你之前导入的是不带更新版 `mihomo-plugin-no-update.js`（或旧版 `mihomo-plugin.js`），只需 2 步即可无痛切换到自带更新版：

1. 在当前不带更新版插件中点击 **更新插件** → **立即更新插件**（或 **手动上传插件**），先把插件本体写入设备端 `/data/mihomo/plugin/mihomo-plugin.js`。
   - 此时弹窗会提示当前为「不带更新版」，确认文件已写入即可。
2. 打开 UFI Tools 后台 → **插件设置**，用 [`mihomo-plugin-auto-update.js`](https://github.com/sdrpsps/UFI-mihomo/releases/latest/download/mihomo-plugin-auto-update.js) 替换原有的不带更新版插件，保存并刷新页面。
   - 刷新后打开 **更新插件**，运行模式变为「自带更新版」即完成切换。

### 4. 更新 mihomo 内核

1. 点击 **安装/在线更新内核**。
2. 保持版本号留空（自动获取最新版）或填写指定版本/直链，点击 **开始下载安装**；也可点击 **手动上传内核** 上传新的 `.gz` 包或 ELF 二进制。
3. 替换前自动执行 `mihomo -v` 与 `mihomo -t` 校验，启动失败会自动回滚旧内核，不会影响现有配置与订阅。

### 5. 更新订阅

- **手动更新**：点击 **更新订阅**，后台拉取最新 YAML、合并低功耗与 TProxy 参数并执行 `mihomo -t` 校验；校验失败不覆盖旧配置，重启失败自动回滚。
- **自动更新**：在 **导入/订阅设置** 中开启定时更新后，后台守护进程（`update-sub.sh daemon`）会随 `mihomo.service` 和开机自启自动运行。

### 6. 卸载插件与内核

- 在 **3 秒内连续点击 3 次「卸载」** 按钮，会停止服务、删除 `/data/mihomo`（含内核、配置、订阅、设备端插件本体与日志）并移除 `/sdcard/ufi_tools_boot.sh` 中的开机自启项。
- 若使用自带更新版，卸载完成后请再到 UFI Tools 后台 → **插件设置** 中手动移除 `mihomo-plugin-auto-update.js`。

---

## 核心功能与省电优化说明

- **GitHub 镜像源下载与自动回退**：内核与插件更新共用镜像源配置（`gh-proxy.org`、`ghfast.top`、`ghproxy.net`、`mirror.ghproxy.com`、直连 GitHub 及自定义前缀），版本探测与文件下载失败时自动回退备用镜像、直连与本地 `7890` 代理。
- **IPv4 / IPv6 双栈 TProxy 透明代理 + DNS 劫持**：对热点 LAN 口（默认 `br0`）配置 IPv4 `iptables -t mangle` TProxy 与 53 端口 DNS 重定向，并在内核支持时启用 IPv6 TProxy、策略路由与 `MIHOMO_DIVERT` / `MIHOMO6_DIVERT`（`-m socket --transparent`）快速路径；IPv6 TProxy 自动读取 `config.yaml` 中的 `fake-ip-range6`（缺省 `fc00::/18`）。仅代理下游热点客户端，不劫持随身 WiFi 本机流量。
- **禁用 `tun` 防止双重劫持**：合并订阅时强制移除订阅中的 `tun:` 块并写入 `tun.enable: false`，避免与 TProxy 冲突、高 CPU 占用及本机流量回环。
- **自适应能效小核绑定**：`mihomo.service` 默认以 `MIHOMO_CPU_MASK=auto` 启动，读取 `/sys/devices/system/cpu/cpu*/cpufreq/cpuinfo_max_freq` 自动绑定异构小核（同构芯片或无 `taskset` 时自动跳过）。
- **Go 运行时限核限内存**：默认注入 `GOMAXPROCS=2`、`GOMEMLIMIT=128MiB`、`GOGC=50`，配合 `geodata-loader: memconservative` 控制内存与 ZRAM 换页开销。
- **屏蔽 QUIC（UDP 443）回退 TCP**：默认在 `FORWARD` 链对 LAN 发出的 IPv4/IPv6 UDP 443 返回 `REJECT`（`MIHOMO_BLOCK_QUIC=1`），让客户端回退到开销更低的 TCP/HTTP2。
- **降低空闲唤醒与闪存写入**：统一写入 `find-process-mode: off`、`tcp-concurrent: false`、`unified-delay: false`、`keep-alive-idle: 60`、`keep-alive-interval: 60`、`log-level: error`，默认配置关闭 `sniffer` 与 `store-fake-ip`。

### `mihomo.service` 可选环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `LAN_IF` | `br0` | 热点 LAN 接口名 |
| `MIHOMO_CPU_MASK` | `auto` | CPU 亲和性掩码：`auto` 自动绑定异构小核；可指定十六进制掩码（如 `0f`）或 `off` 关闭 |
| `MIHOMO_GOMAXPROCS` | `2` | Go 最大并发逻辑核数 |
| `MIHOMO_GOMEMLIMIT` | `128MiB` | Go 软内存上限 |
| `MIHOMO_GOGC` | `50` | Go GC 触发阈值百分比 |
| `MIHOMO_BLOCK_QUIC` | `1` | 设为 `1` 拦截 LAN 转发的 UDP 443 使 QUIC 回退 TCP；设为 `0` 关闭 |
| `MIHOMO_IPV6` | `1` | 设为 `1` 启用 IPv6 TProxy（内核不支持时自动回退）；设为 `0` 仅启用 IPv4 |

### 常见问题

- **关闭 `tun` 后，随身 WiFi 本机自身还能走代理吗？**
  可以。`127.0.0.1:7890`（HTTP/SOCKS5 Mixed 端口）始终可用，在 SSH / 脚本中通过 `-x http://127.0.0.1:7890` 或 `http_proxy` 即可走代理（插件内核/订阅/插件更新失败回退即采用此方式）。
- **能否访问纯 IPv6 网站？**
  可以。双栈及国内直连纯 IPv6 均可正常访问；若纯 IPv6 网站命中代理规则，则要求所选远程代理节点服务器本身具备 IPv6 出口。
- **订阅源本身如何进一步省电？**
  建议在订阅模板中为 `proxy-providers` / `url-test` 的 `health-check` 增加 `lazy: true` 并将 `interval` 调大至 `1800`~`3600` 秒，避免无人上网时后台高频唤醒测速。

---

## 设备端路径与默认端口

```text
/data/mihomo/bin/mihomo                  # mihomo Android 内核
/data/mihomo/plugin/mihomo-plugin.js     # 设备端托管的插件本体（自带更新版加载）
/data/mihomo/plugin/mihomo-plugin.js.bak # 上一版本插件备份（异常自动回退）
/data/mihomo/config/config.yaml          # 主配置文件
/data/mihomo/config/subscriptions.json   # 订阅与定时更新设置
/data/mihomo/config/install.json         # GitHub 镜像源与安装设置
/data/mihomo/config/ui                   # Web 面板目录（Zashboard，位于配置目录内以满足 SAFE_PATHS）
/data/mihomo/scripts/mihomo.service      # TProxy 与定时任务管理脚本
/data/mihomo/scripts/update-sub.sh       # 订阅更新与后台守护脚本
/data/mihomo/run/mihomo.pid              # mihomo 进程 PID
/data/mihomo/run/mihomo-sub.pid          # 定时订阅守护进程 PID
/data/mihomo/run/sub_status.json         # 最近一次订阅更新状态
/data/mihomo/logs/mihomo.log             # 内核运行日志
/data/mihomo/logs/sub.log                # 订阅更新日志
/data/mihomo/logs/install.log            # 内核在线安装日志
/data/mihomo/logs/plugin-update.log      # 插件在线更新日志
/sdcard/ufi_tools_boot.sh                # UFI Tools 开机自启脚本
```

| 端口 | 用途 |
| --- | --- |
| `7890` | Mixed (HTTP + SOCKS5) 代理端口 |
| `7893` | TProxy 透明代理入站端口 |
| `1053` | Mihomo DNS 监听端口（LAN 53 端口重定向至此） |
| `9090` | External Controller & Web 面板端口 (`/ui/`) |

---

## 开发、测试与版本发布

```text
src/
  types/ufi.d.ts        # UFI Tools 宿主全局类型与构建期宏声明
  config.ts             # 路径/端口/镜像常量与纯工具函数
  embedded.ts           # 内嵌脚本 Base64 常量与通用 Shell 片段
  shell.ts              # shell() 执行封装、权限检查、JSON 读写与文件上传
  task-runner.ts        # 统一后台任务执行器（互斥锁、实时日志轮询、进度条）
  service.ts            # 服务控制、配置校验与回滚、默认配置、面板 URL
  subscription.ts       # 订阅设置、定时守护同步与更新
  install.ts            # 在线镜像安装弹窗与离线内核上传
  plugin-update.ts      # 插件自更新、校验、离线上传与回滚弹窗
  loader.ts             # 自带更新版入口（构建为 mihomo-plugin-auto-update.js）
  ui/styles.ts          # 统一深色石板灰设计 Token 与 .mh-* 命名空间样式
  ui/log-format.ts      # 纯函数日志解析、安全高亮与筛选统计
  ui/dialogs.ts         # 确认弹窗、YAML 编辑器、面板密码弹窗
  ui/log-viewer.ts      # 四标签日志查看器（筛选、搜索、复制、串行轮询）
  main.ts               # 入口挂载与事件绑定
device/
  mihomo.service        # TProxy 服务与定时订阅守护管理脚本（构建时内嵌）
  update-sub.sh         # 订阅拉取、合并校验与后台守护脚本（构建时内嵌）
  install-core.sh       # 独立 POSIX 在线安装脚本（构建时内嵌）
  update-plugin.sh      # 独立 POSIX 插件自更新与校验脚本（构建时内嵌）
scripts/
  build.ts              # esbuild 打包到 dist/（不提交进仓库，仅在 Release 发布）
  release.ts            # 一键版本升级、CHANGELOG 归档、verify 与打 tag 脚本
tests/
  helpers/              # Mock 环境与 DOM Harness（TypeScript）
  *.test.ts             # 基于 node:test 的拆分测试套件（TypeScript）
.github/workflows/
  ci.yml                # push / PR 自动执行 pnpm run verify
  release.yml           # 推送 v*.*.* tag 自动校验并发布 GitHub Release
tsconfig.json           # 浏览器端 src/ 类型配置
tsconfig.node.json      # Node 端 scripts/ 与 tests/ 类型配置
```

### 常用开发命令

```bash
# 安装开发依赖（要求 Node.js >= 22.18，使用 pnpm）
pnpm install

# TypeScript 全量类型检查（覆盖 src/、scripts/ 与 tests/）
pnpm run typecheck

# 构建产物到 dist/（已加入 .gitignore，不会提交进仓库）
pnpm run build

# 运行完整自动化测试套件（node:test 原生执行 .ts 测试）
pnpm test

# 一键执行 typecheck + build + test
pnpm run verify
```

### 维护者发布新版本流程

1. 将本次改动条目补充到 [`CHANGELOG.md`](./CHANGELOG.md) 的 `## [Unreleased]` 下。
2. 预演并执行发版脚本（支持 `patch` / `minor` / `major` / 显式版本号 `x.y.z`）：

   ```bash
   # 预演（不改文件、不提交）
   pnpm run release -- minor --dry-run

   # 正式更新 package.json、归档 CHANGELOG.md、执行 pnpm run verify、提交版本变更并打 tag
   pnpm run release -- minor
   ```

3. 推送分支与 tag，触发 GitHub Actions [`.github/workflows/release.yml`](./.github/workflows/release.yml) 现场编译 `dist/`、校验哈希、生成 `SHA256SUMS.txt` 并上传到 GitHub Release：

   ```bash
   git push origin main && git push origin vX.Y.Z
   ```

   （若发版时加上 `--push` 参数，脚本会自动完成推送。）

---

## 安全提示

- 切勿将包含订阅链接、节点密钥、面板 `secret` 的配置或日志提交到公开仓库。
- `7890` 与 `9090` 默认监听 `0.0.0.0`（仅对 `br0` 局域网放行 `INPUT`），请勿暴露到公网；面板默认免密登录，如需保护请通过「面板密码」按钮设置或随机生成密码。
- TProxy 会修改 `iptables` 与策略路由，首次使用前请确保保留 UFI Tools / ADB 等本地管理通道。
