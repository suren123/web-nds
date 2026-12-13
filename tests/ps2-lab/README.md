# PS2 本地启动实验

在 Linux 的 Chromium 中比较跨源隔离前后，检查 [Play! 网页版](https://playjs.purei.org/) 能否启动自制的 PS2 程序并绘制变色矩形。此实验独立运行，不改动 PWA，也不随 GitHub Pages 发布。

需要 Python 3、Python 包 `playwright` 和 `Pillow`、系统浏览器 `/usr/bin/chromium`。在仓库根目录执行

```sh
python3 tests/ps2-lab/probe.py
```

脚本从 Play! 官方站点下载 `Play.js` 和 `Play.wasm` 到临时目录，核对版本 `0.77-20-gc15873b5` 的 SHA-256 后启动浏览器。上游替换文件时校验会失败，需先审查新版本。测试程序由脚本生成，无需游戏文件或 BIOS。临时服务器只监听 `127.0.0.1`。

首次打开时，普通静态页面应报告 `SharedArrayBuffer` 传输失败。测试专用 Service Worker 为同源响应添加 COOP 和 COEP，重新加载顶层页面后，脚本验证跨源隔离并检查两帧不同的中心像素。

这里使用 SwiftShader 软件渲染。结果只验证该测试程序在此环境中的启动和绘制。iPhone Safari 的隔离策略、实际游戏兼容性、音频、内存和持续帧率仍需另行测试。

## 应用适配器测试

`adapter.py` 使用应用的 `dist/play-engine.mjs`。它把同一份自制 ELF 打包成 ISO 9660 光盘镜像，检查两种启动方式的画面变化，以及 Play! 画布的按键事件、静音、暂停和继续。脚本向内核的两张虚拟记忆卡写入测试文件，验证导出、拒绝越界路径和截断数据，再移除临时服务器上的内核文件，使用已校验的缓存启动 ISO，检查记忆卡还原结果。它不验证商业游戏内的读档行为或实际扬声器输出。

```sh
python3 -B tests/ps2-lab/adapter.py
WEBKIT=1 python3 -B tests/ps2-lab/adapter.py
```

WebKit 测试需安装 Playwright WebKit。设置 `PLAY_ASSET_DIR` 可从本机包含 `Play.js` 和 `Play.wasm` 的目录复制内核至测试临时目录。默认调用 `scripts/prepare-play.py` 从上游下载。浏览器在每次运行前都校验两份文件。

移动版取自 `dist/play-mobile/`。测试也会在移动版恢复原版写入的记忆卡，移除内核文件后离线启动 EE 75% 模式，验证输出尺寸和 WebGL 上下文设置。并行版取自 `dist/play-gs/`。用带裁剪和混合的彩色图案验证画面更新，检查快速暂停、继续、换模式保留记忆卡和离线启动。可用以下命令另测 CPU 与图形负载。

```sh
WEBKIT=1 BENCHMARK_SECONDS=5 python3 -B tests/ps2-lab/adapter.py
WEBKIT=1 BENCHMARK_GRAPHICS=1 BENCHMARK_SECONDS=10 python3 -B tests/ps2-lab/adapter.py
WEBKIT=1 BENCHMARK_IOS=1 BENCHMARK_SECONDS=12 python3 -B tests/ps2-lab/adapter.py
WEBKIT=1 BENCHMARK_WIDE=1 BENCHMARK_SECONDS=12 python3 -B tests/ps2-lab/adapter.py
```

前两条命令先后正序、逆序运行五档模式，预热 1.8 秒后采样。`base` 运行默认绘制循环，`LWL` 在循环的分支延迟槽加入一条读取指令，反复触发 Wasm 辅助函数。`graphics` 每次垂直消隐绘制 128 块图案，共 1,024 个三角形，还会把变色分量经过浮点转换及两处 VU 数据内存读写。`gs` 统计每秒内核 GS 计数增量，`observed` 统计浏览器每秒观察到的更新次数。LWL 是专门的压力测试，其提升比例不适用于一般游戏。EE 75% 每个模拟周期执行的指令数更少，需另行核对实际游戏动作、声音和计时。

`BENCHMARK_IOS=1` 对照正常主频下的并行版和 iOS 版。每帧更新 1,024 个粒子各 112 次，调用浮点运算、分支和子程序，再绘制 288 块图案和背景。单独的功能测试还会核对一个粒子的计算结果，检查指令组已启用、跨模式记忆卡和离线启动。桌面浏览器仅模拟 iPhone 的用户代理来选择内核，不能预测实机游戏帧率、温度或续航。

`BENCHMARK_WIDE=1` 改为展开四个粒子，轮流调用八段子程序，每帧更新每个粒子 118 次，保持相同绘制量。采样超过 3 秒时，检查绘制量和 iOS 的工作时间、超时比例与 EE 合并覆盖率。耗时在限速等待之前记录。覆盖率取约 1/64 的模拟调度片段，统计经过合并路径的 EE 周期占比。

图形回归用例要求在同一个帧缓冲区内复制的色块仍然可见，随后使用两页 PSMT8 索引纹理验证局部变化和单独更改调色板。用例逐个检查输出颜色，兼容渲染和独立渲染共用同一份自制 ISO。

`poll.py` 生成一个通过函数调用轮询普通内存的程序。测试先确认循环被合并，再暂停并修改程序的唤醒标志。恢复后必须绘制多个不同画面，访问硬件的垂直消隐等待不能计入空转合并。图形用例另有两条分离的三角带，在中间改变平面着色，核对颜色接缝和间隙。

验证 iPhone 性能时，用同一台手机、同一运行模式、相同的球场与角色，对比预热后的单打、双打、回放和菜单。记录稳定回合和连续运行后各自的内核耗时、超时帧、图形等待与空转合并。检查音画同步、触控和切后台恢复。桌面 Playwright 的模拟设备标识仅用于选择构建，不代表真实 Apple 芯片和 Safari 性能。

可选的 `PLAY_IOS_PREVIOUS_DIR` 指向 pwa30 的 `dist/play-ios` 目录。脚本会额外模拟离线更新，移除新版内核并仅提供上一版缓存，检查能否载入画面并保留记忆卡。
