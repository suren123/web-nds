# 3DS 浏览器验证

在仓库根目录运行以下命令。单元测试需要 Node.js，浏览器测试需要 Python、Playwright 和本机 Chromium 或 Playwright WebKit。

```sh
node tests/3ds-lab/save.mjs
python3 -B tests/3ds-lab/adapter.py
WEBKIT=1 python3 -B tests/3ds-lab/adapter.py
```

浏览器测试在本机启动临时静态服务器，验证项目的 Service Worker 重新加载后提供 COOP、COEP 头，并使用项目内的 `ThreeEngine`。第一次打开时按需下载 [GAEMBOY 的 Azahar 构建](https://github.com/DomenicoGonnelli/gaemboy-3ds-web/tree/0441d8f3e350160fc8487b6c9205eb61bc64765e)，对应的[源码与补丁](https://github.com/DomenicoGonnelli/gaemboy-3ds-web/tree/4e7b35f99338ca0f5be579e2819ca40c32b8d70b)按 GPL-3.0-or-later 发布。设置 `THREE_ASSET_DIR` 可用本机目录中的 `gaemboy3ds.js`、`gaemboy3ds.wasm` 和 `gaemboy3ds-audio.js`。两种方式都校验长度和 SHA-256。

`probe.py` 在内存中生成一个原创的 ARM11 自制程序，通过 3DS 的 GPU 服务将上屏涂红、下屏涂绿。浏览器测试检查双屏像素、按钮与摇杆输入、下屏触点、暂停、存档、快照，以及移除静态服务器上的临时文件并禁止请求上游文件后从缓存重启并恢复画面。单元测试检查虚拟文件路径、存档格式及缺少跨源隔离时的提示。

Linux Chromium 测试走 WebGL2，Playwright WebKit 在本测试环境使用软件渲染。此测试不能判断 iPhone 实机的持续帧率、实际扬声器输出、特定游戏的兼容性或系统回收后台进程前能否完成快照。当前核心需要共享内存，启动时申请 1 GiB。虚拟 SD 和 NAND 按游戏打包为 `.3dssav`，限 32 MiB。
