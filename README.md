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

改版真机测试：https://suren123.github.io/web-nds/beta/ 。测试版使用独立的离线缓存、ROM、存档和按键配置，可与正式版分别添加到主屏幕。

## 许可与验证范围

项目采用 GPL v2；DeSmuME-wasm 来源与源码链接见 `dist/core/NOTICE.html`。已有内核运行、输入和离线逻辑检查；iPhone 真机手感仍需设备验证。

## 触控编辑器

- 右侧圆键可新增、删除、改名、设置输入组合并单独选择深蓝/浅绿/浅蓝，全部圆键共享直径，各自保留位置和触控外扩。
- 自定义组合支持 A/B/X/Y/L/R/START/SELECT 的同时按住；不是宏或连发。初始四个自定义键分别为 L+R+A、L+R+B、L+R、L+R+X。
- MENU/SELECT/START/SWAP 共享宽高，L/R 共享另一组宽高；全部控制器共享不透明度。
- 「拖动位置」使用网格吸附和中心/边缘对齐线。「画面多选」或复选框选择要对齐的按键。
- 「对齐成一行/列」至少两个按键；等间距至少三个，空间不足时拒绝排列并提示。
- 「排列所有圆键」是可撤销预设；升级不会自动应用。
- 布局 schema v4 支持动态圆键数量，可读取 v1/v2/v3；保留旧布局，增删和修改支持撤销与 JSON 导入导出。

开发编辑器逻辑位于 `dist/editor.mjs`。更新脚本、样式和缓存时，同步 HTML 查询版本与 `sw.js` 文件清单；`update.html` 应与 `index.html` 完全一致。不要删除浏览器的存档数据库来刷新页面。

## Safari 视口与本地配置

`dist/viewport.mjs` 合并旋转与浏览器工具栏引起的 resize 事件，在尺寸稳定后更新高度；全屏游玩固定在视口，旋转结束后校正页面滚动位置。输入框编辑和缩放期间不强制滚动。画布使用固定逻辑分辨率（最高 2 倍），避免旋转时反复重新分配画布与按键图层。iPhone 主屏幕应用的竖屏标题栏以不透明底色贴到视口顶部，标题和工具按钮位于安全区下方。游戏库在上下安全边界之间居中。横屏全屏不额外扣除安全区边距。

布局自动保存在当前站点的 localStorage（兼容键 `court-touch-layout-v1`）；游戏和存档在 IndexedDB（兼容库名 `court-nds-v1`）。改名不迁移存储标识或网址。不同浏览器、站点或独立应用环境不保证共享数据；可导出布局 JSON 和 .dsv 存档备份。

帧率浮层仅显示 FPS，统计画布收到并重绘的新帧数。当前内核使用软件光栅器（RENDERID_SOFTRASTERIZER），没有 WebGPU 后端。

自动化检查覆盖旋转事件合并、滚动校正、键盘及缩放处理、固定画布尺寸与配置保存；不能代替 iPhone Safari 真机验证。

## GitHub Pages

推送 main 后自动测试并将 dist/ 发布到 https://suren123.github.io/web-nds/ 。部署工作流为 `.github/workflows/pages.yml`，无需额外构建。

## iOS PWA 可靠性（pwa12）

- 更新采用全资源版本号与 SHA-256 清单。新版本等待安全保存后激活，保留旧客户端所需缓存；离线检查会识别并修复已损坏文件。每次发布必须统一升级 VERSION 和运行资源查询版本，执行 `npm run package` 生成清单和源码包后再提交。
- 保存仅在 IndexedDB 事务成功后确认；更新、换游戏和导入备份均等待落盘，失败时留在当前页面。可用“导出存档”读取内存快照，不依赖本地写入成功。崩溃后可导出最近取得的快照，再重新载入。
- 游戏完整 SHA-256 在独立 Worker 中分块计算，避免同头部、同长度的修改版覆盖对方存档。首次载入会兼容读取历史存档 ID 并复制，保留原始记录；旧系统曾混用的历史版本无法自动分辨。
- “本机数据”提供不依赖 ROM 的存档导出、全部存档与布局 JSON 备份/导入、容量与持久存储状态。备份不包含 ROM；持久存储是否获准由浏览器决定。
- 视频只有一个在途帧，主线程在 rAF 显示最新帧并确认；音频独立有界传输。后台与加载完成的恢复状态分开管理，回前台需要显式继续。
- 布局尺寸与坐标统一规范化，损坏原始布局会保留恢复备份；新增圆键寻找空位，编辑时优先命中选中键；微调面板处理焦点和右侧安全区。

`npm test` 覆盖失败保存、恢复备份、哈希、旧布局/旧存档兼容、后台加载、内核崩溃、帧/音频背压、损坏缓存及受控激活。

可选真实浏览器检查：安装 Python Playwright 和 Chromium 后执行 `python3 tests/browser-pwa.py`（可用 CHROMIUM_EXECUTABLE 指定浏览器）。它使用自行生成的测试 ROM 验证 WASM 启动、离线重开和双客户端升级，不使用商业游戏。仍需 iPhone 主屏幕模式实测锁屏、来电、蓝牙音频和两个横屏方向。
