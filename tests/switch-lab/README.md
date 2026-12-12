# Switch 自制程序测试

`pad.c` 是一段独立的 libnx 测试程序。脚本把它编译为临时的 `.nro`，用项目的 Switch 适配器运行，检查隐藏容器启动、WebGPU 画面、A 键、左摇杆、暂停恢复和退出清理。

安装 devkitPro 的 switch-dev、Python Playwright 和 Chromium 后，在项目根目录运行

```sh
DEVKITPRO=/opt/devkitpro python3 tests/switch-lab/probe.py
```

通过 `CHROMIUM` 可指定 Chromium 的路径。默认按需读取 [Eden 网页版](https://github.com/Shubin123/eden_web) 发布的运行文件。设置 `EDEN_ASSET_DIR` 指向含 `eden.js` 和 `eden.wasm` 的目录，可在浏览器中预填缓存并断网测试。两种路径都会校验文件哈希。测试使用 [Eden d358e857c4](https://github.com/Shubin123/eden_emscripten/tree/d358e857c49d26b078acfb6c4273d732d77904d3) 的公开接口。

此版本只允许主动连接 2 至 8 号手柄。实测 1 号手柄在自制程序中未连接，适配器使用 2 号 Pro 手柄。仅接受 1 号手柄的程序可能无法操作。

Linux 测试使用 Chromium 156 和 SwiftShader。启动需要跨源隔离、共享 WebAssembly Memory64、OffscreenCanvas 和 WebGPU。此测试不覆盖 iPhone 实机、商业游戏、存档和音频。
