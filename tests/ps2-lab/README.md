# PS2 本地启动实验

在 Linux 的 Chromium 中比较跨源隔离前后，检查 [Play! 网页版](https://playjs.purei.org/) 能否启动自制的 PS2 程序并绘制变色矩形。此实验独立运行，不改动 PWA，也不随 GitHub Pages 发布。

需要 Python 3、Python 包 `playwright` 和 `Pillow`、系统浏览器 `/usr/bin/chromium`。在仓库根目录执行

```sh
python3 tests/ps2-lab/probe.py
```

脚本从 Play! 官方站点下载 `Play.js` 和 `Play.wasm` 到临时目录，核对版本 `0.77-20-gc15873b5` 的 SHA-256 后启动浏览器。上游替换文件时校验会失败，需先审查新版本。测试程序由脚本生成，无需游戏文件或 BIOS。临时服务器只监听 `127.0.0.1`。

首次打开时，普通静态页面应报告 `SharedArrayBuffer` 传输失败。测试专用 Service Worker 为同源响应添加 COOP 和 COEP，重新加载顶层页面后，脚本验证跨源隔离并检查两帧不同的中心像素。

这里使用 SwiftShader 软件渲染。结果只验证该测试程序在此环境中的启动和绘制。iPhone Safari 的隔离策略、实际游戏兼容性、音频、内存和持续帧率仍需另行测试。
