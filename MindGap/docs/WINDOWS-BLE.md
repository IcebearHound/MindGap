# Windows 通过蓝牙连接安卓手机

在安卓知隙中开启蓝牙配对，保持手机在前台。再在 Windows 知隙中查找手机。电脑只列出正在广播知隙服务的设备，**即使只有一台，也必须点选**。若出现多台，可将自己的手机拿近电脑观察信号变化。信号强弱仅供辨认，手机编号只在本次查找有效。连接后逐位比对两端的六位核对码，不一致就断开。

找不到手机时先核对两端蓝牙开关、系统的附近设备权限、安卓手机是否支持低功耗蓝牙广播、电脑是否支持 BLE 中心角色。重新开启手机配对，再从电脑查找。网课视频、整段录音等大文件优先用 [Wi-Fi 直连](WIFI.md)。

## 接入边界

- `studio/src/link/windows/index.ts` 暴露 `windowsBleSupported(): Promise<boolean>` 和 `connectWindowsBle(signal, status): Promise<Wire>`。探测只查询适配器能力，不打开无线电、不开始查找。连接方法仅从用户点击调用。`AbortSignal` 在建立连接后仍有用，直到断开前应保持有效。
- Windows 使用原生 [WinRT GATT 客户端](https://learn.microsoft.com/en-us/windows/apps/develop/devices-sensors/gatt-client)，不依赖 WebView2 提供 Web Bluetooth。`Program.cs` 只允许应用自身的入口页发起这些桥接指令；每次一条会话，异步事件、写入和停止都按会话标识隔离。页面重载、渲染进程退出或窗口关闭时释放扫描器、特征值事件、服务及设备句柄。
- `native/windows/BleCentral.cs` 的 `ble.scan` 使用被动[广播过滤](https://learn.microsoft.com/en-us/uwp/api/windows.devices.bluetooth.advertisement.bluetoothleadvertisementfilter)，仅匹配知隙服务 `8dd5a100-93ed-4d50-b475-18095f2e4d47`。最长查找 45 秒，最多登记 24 个匿名候选。网页层只收到随机候选标识、信号值和会话标识，不能传入蓝牙地址、设备名、UUID 或通用 GATT 指令。6 秒未见会禁用选项，原生端拒绝 8 秒不更新的候选。
- 用户选择后 `ble.connect` 停止查找，在 30 秒时限内重新发现服务和特征值。检查 RX（首段 `8dd5a101`）可带响应写入，TX（首段 `8dd5a102`）可指示；写入 CCCD 的 `Indicate` 成功后才启动握手。`ble.write` 只在系统返回 `WriteWithResponse` 成功后完成。每次原生写入或指示只传递一条 1–512 字节的 ATT 值。`ble.accept` 确认 WebView 收到该指示，最多保留 128 条未确认回调，超限关闭。`ble.stop` 只停止对应会话。
- 与 Web 共用 `studio/src/link/bluetooth/transport.ts` 的 `openTransport('central', …)`。手机在握手中告知 20–512 字节帧长。包分片、顺序检查、接收确认和超时由共用层负责。连接不等于授信：设备身份核对、内容加密、文件确认仍由上层完成。

## 构建和验证

.NET 10 Windows 客户端使用 `net10.0-windows10.0.19041.0`，`SupportedOSPlatformVersion` 保持安装器的 `10.0.17763.0`。仅在 Windows 10 2004 起使用[广播地址类型](https://learn.microsoft.com/en-us/uwp/api/windows.devices.bluetooth.advertisement.bluetoothleadvertisementreceivedeventargs.bluetoothaddresstype)区分公开与随机地址；早期版本使用系统缓存解析本次广播地址。变更目标框架后第一次构建不要跳过还原。正式打包沿用 `tools/windows.ps1`，保留 `Microsoft.Windows.SDK.NET.dll` 和 `WinRT.Runtime.dll`。

- 真实目标的 Release 构建、严格 TypeScript 检查通过。模拟 WinRT 验证过滤、未选拒绝、随机地址、订阅、写入确认、512 字节边界、回调溢出、超时和断开清理。
- 独立网页模拟 WebView 桥，搭配真实共用传输层，在 20 和 512 字节帧长下各同时双向传输 16,384 / 16,212 字节并逐字节核对。验证多台选择、键盘、取消、旧会话事件、已离开候选和错误恢复。
- 尚未用真实蓝牙适配器或手机测试。实机验收应在用户同意后，检查 Windows 权限和驱动、安卓手机广播可见性、选机与核对码、拍照发送、反向发送、传输中断与重连。若需支持旧版 Windows，请另测旧系统对随机蓝牙地址的解析。
