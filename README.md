# Web Arcade 0.0.1

[打开 Web Arcade 测试版](https://suren123.github.io/web-nds/beta/) · [正式版 Web NDS](https://suren123.github.io/web-nds/)

针对 iPhone 横屏触控设计的多平台网页模拟器。游戏库和设置支持横竖屏，游戏及按键编辑使用横屏。网页会依据浏览器安全区避开灵动岛、刘海、圆角和底部手势条。应用沿用原有的存储标识，测试版和正式版的游戏、存档、快照及布局分开保存。

[游戏库、详情与设置](docs/Web-Arcade.png) · [横屏游玩与按键设置](docs/Web-Arcade-Play.png)

设计图使用模拟设备边框、示例游戏名和原创的静态赛车画面。主机照片的来源与许可见 [摄影清单](dist/consoles/CREDITS.html)。

## 平台与操作

点击游戏库右上角「＋」导入本地文件。应用会根据扩展名及文件头识别平台，自动区分不同主机的 ISO、PBP 和 ELF，有多个平台时显示筛选栏。使用解压后的游戏文件。

| 主机 | 可导入的文件 | 内核 | 导出存档 |
|---|---|---|---|
| NDS | .nds | DeSmuME-wasm | .dsv |
| GBA | .gba | mGBA | .sav |
| GB、GBC | .gb、.gbc | Gambatte | .sav |
| FC | .nes | FCEUmm | .srm |
| SFC | .sfc、.smc | Snes9x | .srm |
| MD | .md、.gen、.smd | Genesis Plus GX | .srm |
| PS1（实验） | 单碟 .chd、单碟 PSISOIMG .pbp、PS-X EXE | PCSX ReARMed | .srm，128 KiB 记忆卡 |
| PSP（实验） | .iso、.cso、.pbp、.elf | PPSSPP 1.20.4-wasm | 本应用的 .zip 记忆棒备份 |
| PS2（实验） | 带 BOOT2 的 .iso、.elf | Play! | 本应用的 .playcard 记忆卡备份 |
| 3DS（实验） | 未加密 .3ds、.cci、.cxi、.app 或 .3dsx 自制程序 | Azahar / GAEMBOY | .3dssav 虚拟 SD 和 NAND |
| Switch（仅自制程序） | .nro，最大 64 MiB | Eden Web | 暂无 |

PSP、PS2 只能从游戏内存档重新启动，不提供即时快照。3DS 支持本机快照。PSP 的存档 ZIP 仅用于恢复本应用导出的记忆棒数据，导入游戏仍需先解压。Switch 需要 WebGPU、WebAssembly Memory64、共享内存和离屏画布，缺少必要 API 的浏览器会隐藏入口。暂不支持 XCI、NSP、游戏密钥和系统固件。当前 Eden 构建连接 2 号虚拟手柄，只读取 1 号手柄的程序可能无法操作。

实验内核首次启动需要联网，静态托管下首次开启多线程时可能自动重载一次。请在支持跨源隔离的浏览器中直接打开测试网址。只在首次选择相应平台时加载其内核。PSP 会把游戏文件读入内存。PS2 按需读取 ISO 扇区。3DS 按需读取文件块，启动时申请 1 GiB 共享内存。iOS 可能回收内存占用过高的网页，建议先用小文件测试并经常在游戏里保存。

- 在「设置 → 触控 → 游戏平台」选择主机，点下方按钮编辑该平台的默认布局。新导入的游戏复制这份模板。调整模板后，已导入的游戏保留自己的配置。在游戏的按键设置中点「套用默认布局」可主动应用新模板。
- GBA 使用 3:2 单屏，自带 L+R+A 和 L+R+B。PS1 显示 ○、×、△、□ 及 L1、R1、L2、R2。PSP、PS2、3DS 和 Switch 的摇杆可选择方向键、模拟摇杆或同时输出。Play! 通过按键模拟八方向。NDS 和 3DS 可交换两屏、隐藏或触控下屏。可选的 3D 渲染分辨率适用于 NDS。
- GBA、GB、GBC、FC、SFC、MD 和 PS1 初次启动需联网从 [EmulatorJS 发行站](https://cdn.emulatorjs.org/4.2.3/data/) 获取框架、解包器和对应内核。只请求固定的组件地址，游戏文件和存档留在本机。下载成功并写入缓存后可离线重开。清除站点数据会同时删除缓存和游戏数据，建议定期导出备份。
- PS1 采用内置 HLE，部分游戏可能无法运行。暂不支持 BIN/CUE 和多碟切换。镜像需读入内存，大文件可能触发 iOS 的内存限制。建议先用较小的单碟 CHD 试运行。
- 每个平台按内核格式保存游戏内存档。快照仅供同一游戏和兼容内核恢复。本机备份包含游戏内存档、各平台默认布局和逐游戏布局，游戏文件和即时快照需另外保留在原设备。

## 性能与测试

EmulatorJS 使用 GameManager、WebAssembly 内核和独立 WebGL 画布。触控层叠加在画布上，游戏中静止按键不用逐帧重画。WebGL 显示无法证明游戏内部的 3D 已由 GPU 渲染。NDS 继续使用原有的 Worker、双屏显示和软件 3D 渲染。FPS 浮层按各内核上报的新帧计数，PSP 统计完成的主循环回调，可能包含游戏内部的重复画面。

- `python3 tests/browser-systems.py` 用自行生成的各平台程序验证画面、按键、静音恢复、存档、快照、离线启动及跨平台切换。需安装 Playwright、Pillow 和 Chromium。设置 `WEBKIT=1` 可使用 Playwright WebKit。测试使用临时持久化浏览器配置，WebKit 私密浏览模式可能拒绝存储游戏文件。
- 设置 `EJS_ASSET_DIR` 指向 4.2.3 的 data 目录，可用预先下载的真实组件运行集成测试。默认从发行站获取。设置 `BENCHMARK_SECONDS=20` 会额外采集 GBA 和 PS1 自制程序的帧间隔，涵盖周期快照。
- `python3 tests/browser-safe-area.py` 通过模拟不同的 CSS 安全区与工具栏高度检查布局、触控和旋转。可设置 `WEBKIT=1`。
- `python3 -B tests/browser-modern.py` 使用 PS2 ISO 与 3DSX 自制程序检查首次启动隔离、双屏、切后台和离线恢复。PSP、PS2、3DS 和 Switch 适配器的单项测试在 `tests/*-lab/`。Switch 图形输入用例需安装 devkitPro 的 switch-dev。
- 网页版 PPSSPP 使用 WebGL 2，3DS 优先使用工作线程里的 WebGL 2 并提供软件回退。Eden 使用 WebGPU。桌面自制程序的测试结果不能代表商业游戏兼容性、iPhone 内存占用和持续帧率。

## 开发

本目录是独立项目及独立 Git 仓库。`dist/` 为直接运行的 HTML、CSS 和 JavaScript 源码，不需要框架构建。

- `npm install`：安装测试用依赖（应用运行不依赖 npm）。
- `npm test`：运行布局、UI 输入桥接、Canvas 渲染和离线缓存检查。
- `python3 scripts/prepare-play.py` 下载 Play! 的官方发布文件和许可，核对固定哈希后放入 `dist/play/`，仅使用 PS2 时需要。
- `npm run dev`：本地开发服务器，访问 http://localhost:4173。
- `npm run package`：更新开源网页源码下载包。

首次需联网缓存；离线运行依赖 HTTPS 或 localhost 下的 Service Worker。游戏和存档保存在用户浏览器，不上传。仓库不包含商业 ROM、用户存档或访问令牌。

## 目录

- `dist/layout.mjs`：布局、命中判定、输入组合与配置迁移。
- `dist/app.mjs`：页面流程、触控编辑器与 Canvas 渲染。
- `dist/emulator.mjs`、`nds-worker.js`：NDS 内核适配。
- `dist/systems.mjs`、`dist/ejs-engine.mjs`、`dist/ejs-assets.mjs` 管理平台识别、按键映射、EmulatorJS 运行和内核缓存。
- `dist/library.mjs`、`dist/storage.mjs`、`sw.js`：本机游戏库、存档及离线缓存。
- `dist/core/`：开源内核、对应源码和许可。
- `.github/workflows/pages.yml`：GitHub Pages 自动测试与部署。

## 版本与发布

当前正式版本为 **0.0.1**，GitHub 仓库：https://github.com/suren123/web-nds 。此前的 0.1.x、0.2.x 及网页 v6–v11 为内部开发编号，历史记录保留。

`v0.1.0` 保存已运行的网页 v6 基线。`v0.2.0` 对应网页 v7，新增四个自定义圆键、分组尺寸、网格吸附与多选排列。`v0.2.1` 对应网页 v8。`v0.2.2` 对应网页 v9，项目更名为 Web NDS 并修正 Safari 旋转布局。可用 Git 对比和回退。

主开发目录为 `/workspace/web-nds`。唯一部署目标为 GitHub Pages，推送 `main` 后由 GitHub Actions 自动发布。

当前网址：https://suren123.github.io/web-nds/

多平台测试入口：https://suren123.github.io/web-nds/beta/ 。该入口保留独立的离线缓存、ROM、存档和按键配置，可与正式版分别添加到主屏幕。

## 许可与验证范围

项目采用 GPL v2。DeSmuME-wasm 和各自独立发布的 EmulatorJS 组件来源及许可见 `dist/core/NOTICE.html`。已有内核运行、输入和离线逻辑检查；iPhone 真机手感仍需设备验证。

## 触控编辑器

- 点游戏卡片打开详情，可继续游戏、读取或查看游戏内存档，以及调整这款游戏的按键。
- 有快照能力的内核在「继续游戏」时优先恢复最近的快照。「读取存档」使用游戏内存档启动。暂停菜单的「保存快照」、返回游戏库和切后台都会尝试保存。系统立即冻结网页时，最近一次写入可能来不及完成。
- NDS 的「渲染分辨率」可在游戏详情和暂停菜单选择原生、1.5× 或 2×，设置按游戏保存。使用 3D 的画面会从内核输出更细的像素，纯 2D 的画面保持原生输出。
- 圆键和自定义组合键可开启「持续按住」。游玩时点一次锁定输入，再点一次释放。切到后台、暂停或离开游戏会释放锁定，按键选项随布局保存。
- 游玩和触控编辑使用横屏。编辑时按住画面上的按键即可拖动，触控范围始终可见。编辑完成后从原入口返回。
- 在每款游戏的按键设置中切换固定摇杆和浮动摇杆。浮动模式下，按住左半屏的空闲位置即可转向，其他手指仍可同时操作按键。
- 右侧圆键可新增、删除、改名、设置输入组合并单独选择深蓝/浅绿/浅蓝，全部圆键共享直径，各自保留位置和触控外扩。
- 按键组合只列出当前主机支持的按键。NDS 初始四个自定义键分别为 L+R+A、L+R+B、L+R、L+R+X。
- 顶部菜单键共享宽高，肩键共享另一组宽高；全部控制器共享不透明度。
- 直接拖动支持网格吸附和中心/边缘对齐线。「画面多选」或复选框选择要对齐的按键。
- 「对齐成一行/列」至少两个按键；等间距至少三个，空间不足时拒绝排列并提示。
- 「排列所有圆键」是可撤销预设；升级不会自动应用。
- 布局 schema v4 支持动态圆键数量，可读取 v1/v2/v3；保留旧布局，增删和修改支持撤销与 JSON 导入导出。

开发编辑器逻辑位于 `dist/editor.mjs`。更新脚本、样式和缓存时，同步 HTML 查询版本与 `sw.js` 文件清单；`update.html` 应与 `index.html` 完全一致。不要删除浏览器的存档数据库来刷新页面。

## Safari 视口与本地配置

`dist/viewport.mjs` 合并旋转与浏览器工具栏引起的 resize 事件，在尺寸稳定后更新高度；全屏游玩固定在视口，旋转结束后校正页面滚动位置。输入框编辑和缩放期间不强制滚动。画布使用固定逻辑分辨率（最高 2 倍），避免旋转时反复重新分配画布与按键图层。iPhone 主屏幕应用的竖屏标题栏以不透明底色贴到视口顶部，标题和工具按钮位于安全区下方。游戏库在上下安全边界之间居中。横屏全屏不额外扣除安全区边距。

游戏、存档和按键布局保存在原 IndexedDB `court-nds-v1`。首次升级会读取旧 `recent` 游戏和 `court-touch-layout-v1` 布局，为旧游戏保存一份布局，也把该布局作为默认模板。每个游戏的布局按平台和 ROM 的完整 SHA-256 独立存储，旧 NDS 记录保留原键名；移除离线 ROM 后保留存档和布局，重新导入相同文件即可找回。不同浏览器和独立应用环境可能有各自的存储。

正式版和测试版各自保存设置。在同一浏览器存储中找到正式版布局时，测试版的「设置 → 触控」提供「导入正式版布局」。为已导入的游戏应用该模板，可在游戏的按键设置中选择「套用默认布局」。

NDS 内核使用软件光栅器（RENDERID_SOFTRASTERIZER），没有 WebGPU 后端。

自动化检查覆盖旋转事件合并、滚动校正、键盘及缩放处理、固定画布尺寸与配置保存；不能代替 iPhone Safari 真机验证。

## GitHub Pages

推送 main 后自动测试并将 dist/ 发布到 https://suren123.github.io/web-nds/ 。部署工作流为 `.github/workflows/pages.yml`，无需额外构建。

## iOS PWA 可靠性

- 更新采用全资源版本号与 SHA-256 清单。新版本等待安全保存后激活，保留旧客户端所需缓存；离线检查会识别并修复已损坏文件。每次发布必须统一升级 VERSION 和运行资源查询版本，执行 `npm run package` 生成清单和源码包后再提交。
- 游戏内存档和即时快照分别保存在 IndexedDB。游玩中定期写入快照，以便系统立即冻结页面时仍可恢复最近完成的快照。快照使用该 ROM 的标识和内核快照格式版本匹配。`.dsv` 导入导出和完整备份继续使用原格式；导入游戏内存档会使该游戏的旧快照失效。
- 游戏完整 SHA-256 在独立 Worker 中分块计算，避免同头部、同长度的修改版覆盖对方存档。首次载入会兼容读取历史存档 ID 并复制，保留原始记录；旧系统曾混用的历史版本无法自动分辨。
- 「应用与数据」提供各平台游戏内存档导出、全部存档与逐游戏布局备份、容量与持久存储状态。备份可导入旧版 JSON，ROM 文件需另外保管。
- 视频只有一个在途帧，主线程在 rAF 显示最新帧并确认；音频独立有界传输。后台与加载完成的恢复状态分开管理，回前台需要显式继续。
- 布局尺寸与坐标统一规范化，损坏原始布局会保留恢复备份；新增圆键寻找空位，编辑时优先命中选中键；微调面板处理焦点和右侧安全区。

`npm test` 覆盖失败保存、恢复备份、哈希、旧布局/旧存档兼容、后台加载、内核崩溃、帧/音频背压、损坏缓存及受控激活。

真实浏览器检查使用 Python Playwright 和 Chromium。执行 `python3 tests/browser-pwa.py` 验证多 ROM、逐游戏配置、离线重开、横屏及双客户端升级；用 `PWA_PREVIOUS_REF=0adef29` 可从真实的 pwa12 文件测试升级。测试使用自行生成的 ROM。发布前在 iPhone 17 Pro 主屏幕模式确认灵动岛、两个横屏方向、边缘手势及后台音频恢复。
