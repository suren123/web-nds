# Web NDS 0.0.1

可离线使用的 NDS 网页模拟器，针对 iPhone 横屏操作设计，带可调触控布局。

## 开发

本目录是独立项目及独立 Git 仓库。`dist/` 为直接运行的 HTML、CSS 和 JavaScript 源码，不需要框架构建。

- `npm install`：安装测试用依赖（应用运行不依赖 npm）。
- `npm test`：运行布局、UI 输入桥接、Canvas 渲染和离线缓存检查。
- `npm run dev`：本地开发服务器，访问 http://localhost:4173。
- `npm run package`：更新开源网页源码下载包。

首次需联网缓存；离线运行依赖 HTTPS 或 localhost 下的 Service Worker。游戏和存档保存在用户浏览器，不上传。仓库不包含商业 ROM、用户存档或访问令牌。

## 目录

- `dist/layout.mjs`：布局、命中判定、输入组合与配置迁移。
- `dist/app.mjs`：触控、编辑器与 Canvas 渲染。
- `dist/emulator.mjs`、`nds-worker.js`：NDS 内核适配。
- `dist/storage.mjs`、`sw.js`：本地游戏、存档及离线缓存。
- `dist/core/`：开源内核、对应源码和许可。
- `.github/workflows/pages.yml`：GitHub Pages 自动测试与部署。

## 版本与发布

当前正式版本为 **0.0.1**，GitHub 仓库：https://github.com/suren123/web-nds 。此前的 0.1.x、0.2.x 及网页 v6–v11 为内部开发编号，历史记录保留。

`v0.1.0` 保存已运行的网页 v6 基线。`v0.2.0` 对应网页 v7，新增四个自定义圆键、分组尺寸、网格吸附与多选排列。`v0.2.1` 对应网页 v8。`v0.2.2` 对应网页 v9，项目更名为 Web NDS 并修正 Safari 旋转布局。可用 Git 对比和回退。

主开发目录为 `/workspace/web-nds`。唯一部署目标为 GitHub Pages，推送 `main` 后由 GitHub Actions 自动发布。

当前网址：https://suren123.github.io/web-nds/

## 许可与验证范围

项目采用 GPL v2；DeSmuME-wasm 来源与源码链接见 `dist/core/NOTICE.html`。已有内核运行、输入和离线逻辑检查；iPhone 真机手感仍需设备验证。

## 触控编辑器

- 右侧圆键可新增、删除、改名和设置输入组合，全部圆键共享直径，各自保留位置和触控外扩。
- 自定义组合支持 A/B/X/Y/L/R/START/SELECT 的同时按住；不是宏或连发。初始四个自定义键分别为 L+R+A、L+R+B、L+R、L+R+X。
- MENU/SELECT/START/SWAP 共享宽高，L/R 共享另一组宽高；全部控制器共享不透明度。
- 「拖动位置」使用网格吸附和中心/边缘对齐线。「画面多选」或复选框选择要对齐的按键。
- 「对齐成一行/列」至少两个按键；等间距至少三个，空间不足时拒绝排列并提示。
- 「排列所有圆键」是可撤销预设；升级不会自动应用。
- 布局 schema v4 支持动态圆键数量，可读取 v1/v2/v3；保留旧布局，增删和修改支持撤销与 JSON 导入导出。

开发编辑器逻辑位于 `dist/editor.mjs`。更新脚本、样式和缓存时，同步 HTML 查询版本与 `sw.js` 文件清单；`update.html` 应与 `index.html` 完全一致。不要删除浏览器的存档数据库来刷新页面。

## Safari 视口与本地配置

`dist/viewport.mjs` 合并旋转与浏览器工具栏引起的 resize 事件，在尺寸稳定后更新高度；全屏游玩固定在视口，旋转结束后校正页面滚动位置。输入框编辑和缩放期间不强制滚动。画布使用固定逻辑分辨率（最高 2 倍），避免旋转时反复重新分配画布与按键图层。横屏全屏不额外扣除安全区边距；竖屏灵动岛安全区域保留，62px 后备留白仅用于主屏幕独立应用模式。

布局自动保存在当前站点的 localStorage（兼容键 `court-touch-layout-v1`）；游戏和存档在 IndexedDB（兼容库名 `court-nds-v1`）。改名不迁移存储标识或网址。不同浏览器、站点或独立应用环境不保证共享数据；可导出布局 JSON 和 .dsv 存档备份。

帧率浮层仅显示 FPS，统计画布收到并重绘的新帧数。当前内核使用软件光栅器（RENDERID_SOFTRASTERIZER），没有 WebGPU 后端。

自动化检查覆盖旋转事件合并、滚动校正、键盘及缩放处理、固定画布尺寸与配置保存；不能代替 iPhone Safari 真机验证。

## GitHub Pages

推送 main 后自动测试并将 dist/ 发布到 https://suren123.github.io/web-nds/ 。部署工作流为 `.github/workflows/pages.yml`，无需额外构建。

## 实验版 melonDS

游戏菜单的内核选择器可在 DeSmuME 和 melonDS 0.9.2 实验版之间切换。切换前保存并停止旧游戏，重新选择保留的 ROM 后启动；原触控布局、组合键、双屏调整继续使用。默认仍为 DeSmuME。

实验版使用 44670/melonDS-wasm 固定提交 a3dfaa8a8a2e36ceb9bfdaa8f23f89497a4119cf，经 Emscripten 4.0.22 编译，软件渲染、无 JIT、单线程，不承诺更快。最大 ROM 128 MB。内置 BSD 许可的开源 FreeBIOS 和程序生成的基础固件设置，无需导入任天堂 BIOS 即可尝试未加密 ROM。可选导入自己的 bios7.bin（16 KB）、bios9.bin（4 KB）及 firmware.bin（256 KB）提高兼容性，仅存本机 IndexedDB。加密安全区 ROM 可能需要真实 BIOS。网站不分发任天堂系统文件。音频从内核 32823.6328125 Hz 重采样到 44100 Hz。

DeSmuME 的 .dsv 与 melonDS 的原始 .sav 分开保存（后者键名前缀 melon-save:），不自动互转。原始存档须与当前游戏匹配。

内核为独立 Worker/WASM 模块，GPL v3 或更新版；完整对应源码在 dist/core/melonds/source.tar.gz，适配层和构建说明在 core-src/melonds/。默认离线缓存也包含实验内核。
