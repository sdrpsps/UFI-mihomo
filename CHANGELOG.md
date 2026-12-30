# Changelog

## [Unreleased]

- 新增 **自带更新版架构**：构建产物拆分发布 `mihomo-plugin-auto-update.js`（自带更新版）、`mihomo-plugin-no-update.js`（不带更新版）与 `manifest.json`（版本号与 SHA-256 校验清单）；编译产物统一输出至 `dist/`（已 `.gitignore`），仅在 GitHub Releases 中发布。
- `mihomo-plugin-auto-update.js` 通过 `runShellWithRoot` 读取设备端 `/data/mihomo/plugin/mihomo-plugin.js`（Base64 + UTF-8 解码），新版加载或启动异常时自动清理半挂载 DOM 并回退至 `.bak` 备份；首次无本体时自动通过 GitHub 镜像源拉取并校验 SHA-256。
- 插件新增「更新插件」面板：显示当前版本与运行模式（自带更新版 / 不带更新版），共用 GitHub 镜像源检查更新、一键下载校验 SHA-256 与 `<script>` 结构、备份旧版并原子替换、支持回滚旧版与离线手动上传。
- 日志查看器新增「插件日志」标签页（`/data/mihomo/logs/plugin-update.log`）。
- 新增版本发布与 CI/CD 流程：`scripts/release.ts`（`pnpm run release`）以及 GitHub Actions CI / Release 工作流。

## [v1.0.0] - 2026-12-30

- 初始发布：支持 GitHub 镜像源回退在线安装/离线上传内核、订阅导入与定时自动更新守护进程、IPv4/IPv6 双栈 TProxy 透明代理、Zashboard Web 面板与三标签日志查看器。
