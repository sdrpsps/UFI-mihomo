# Changelog

## [Unreleased]

## [v1.1.1] - 2026-12-30

### 架构优化与修复

- **单文件原地自更新（消除主页菜单加载延迟）**：移除 `mihomo-plugin-auto-update.js` / `mihomo-plugin-no-update.js` 双产物外壳架构，统一为单文件产物 `mihomo-plugin.js`；主页启动不再经过设备端 Base64 读取，菜单零额外延迟立即出现。
- **UFI Tools 配置安全原地替换与回滚**：在线更新、离线上传与回滚旧版直接对接 UFI Tools 插件配置接口（`GET /api/get_custom_head` / `POST /api/set_custom_head`），写入前执行 SHA-256 与 JS 语法校验、通过 `/upload_img` 备份旧版至 `/data/mihomo/plugin/mihomo-plugin.js.bak`，并仅精准替换唯一的已启用 mihomo 插件块（字节级保留其他已安装插件）。
- **更快的状态初始化**：缩短首页 `UFI_DATA` 轮询间隔至 `50ms`，并行执行运行状态与开机自启状态检测。

## [v1.1.0] - 2026-12-30

### 新增

- **自带更新版与不带更新版双产物架构**：构建产物拆分发布 `mihomo-plugin-auto-update.js`（自带更新版，推荐）、`mihomo-plugin-no-update.js`（不带更新版）与 `manifest.json`（版本号与 SHA-256 校验清单）。
- **`mihomo-plugin-auto-update.js` 加载与自举回退**：通过 `runShellWithRoot` 读取设备端 `/data/mihomo/plugin/mihomo-plugin.js`（Base64 + UTF-8 解码）；首次无本体时自动通过 GitHub 镜像源拉取并校验 SHA-256；新版加载或启动异常时自动清理半挂载 `#KANO_MIHOMO` DOM 并回退至 `.bak` 备份。
- **「更新插件」弹窗与面板版本徽章**：显示当前版本与运行模式（自带更新版 / 不带更新版）、设备端本体与备份状态；共用 GitHub 镜像源自动回退 + 本地 `7890` 代理检查更新，下载后校验 SHA-256 与 `<script>` 结构、备份旧版为 `.bak` 并原子替换，支持手动回滚旧版与离线上传 `.js` 插件。
- **日志查看器重设计与四标签支持**：新增「插件日志」标签页（`/data/mihomo/logs/plugin-update.log`），支持按级别筛选（全部 / 错误 / 警告 / 信息）、关键词搜索、行数统计、语法高亮与一键复制。

### 优化与修复

- **统一 UI 样式体系**：抽象 `.mh-*` 深色石板灰设计 Token，统一弹窗、表单、进度条与自定义滚动条视觉表现。
- **脚本结构与兼容性修复**：修复 `update-sub.sh` 对 4 空格缩进 `dns:` 配置块的合并缩进问题；去重优化 `mihomo.service` IPv4/IPv6 TProxy 规则逻辑；将 4 个设备端 POSIX 脚本统一收口至 `device/`（`mihomo.service`、`update-sub.sh`、`install-core.sh`、`update-plugin.sh`），与构建/发版工具目录 `scripts/` 分离。
- **代码精简与文档重写**：清理不可达兼容分支与冗余选项；重写 `README.md`，补充「第一次安装」与「后续更新 / 切换自带更新版 / 回滚」完整教程及面板默认免密说明。

### 工程与发布流程

- **TypeScript 模块化与构建迁移**：源码迁移并模块化至 TypeScript（`src/`），构建工具链切换为 `pnpm` + `esbuild`，测试迁移并拆分至 `tests/`（基于 `node:test` 原生执行）；编译产物统一输出至已 `.gitignore` 的 `dist/` 并仅通过 GitHub Releases 分发。
- **自动化发布与 CI/CD**：新增 `scripts/release.ts`（`pnpm run release`）及 GitHub Actions 工作流（`ci.yml` / `release.yml`），推送 `v*.*.*` tag 后自动完成校验、生成 `SHA256SUMS.txt` 并发布 GitHub Release。

## [v1.0.0] - 2026-11-20

- 初始发布：支持 GitHub 镜像源回退在线安装/离线上传内核、订阅导入与定时自动更新守护进程、IPv4/IPv6 双栈 TProxy 透明代理、Zashboard Web 面板与三标签日志查看器。
