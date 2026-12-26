# 蓝牙近传：安卓手机 ↔ 电脑

手机在知隙中主动开启配对，电脑在支持 Web Bluetooth 的 HTTPS 页面点连接并选择手机。手机只广播知隙服务 UUID，选择器可能显示未命名设备。**两端都核对配对信息再传资料**；选中设备、收到蓝牙回执都不代表对方身份可信。资料较大时优先用局域网。

## 能力与生命周期

- 网页端的 `webBleSupported()` 只检查安全上下文和选择器 API。把 `connectWebBle(signal, status)` 直接放在用户的点击回调内，调用前不要等待其他异步操作。浏览器控制选择和授权；取消期间即使选择器仍开着，迟到的选择结果也不会继续建立连接。[Chrome Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth) · [适配器可用性检查的限制](https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth/getAvailability)
- 安卓端的 `androidBleSupported()` 不弹权限框。未授权或蓝牙关闭时只能初筛，`advertiseBle(signal, status)` 才尝试开启外设。Android 12 起按需申请附近设备中的连接和广播权限；旧权限只声明到 API 30。不开启系统蓝牙、不扫描、不请求定位、不自动绑定。[Android 蓝牙权限](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions)
- 每次只接受一个订阅方。广播最多 120 秒，订阅后即停。用户关闭、网页离开或安卓应用进入后台时释放连接。唯一例外是已连接时由应用打开系统相机或文件选择器，安卓最多保留会话约 3 分钟，不重新广播；系统回收应用、传输超时等仍会断开。[Android BLE 广播](https://developer.android.com/reference/android/bluetooth/le/BluetoothLeAdvertiser)
- 两个入口都返回 `Promise<Wire>`。连接后立即 `subscribe`，未订阅时最多收 4 个整包。调用方逐包 `await wire.send(bytes)`，每包 1–16,384 字节，最多容纳 16 个待发送包（含在途）。`wire.close()` 或 `AbortController.abort()` 都会停止发送并清理会话，取消订阅本身不关连接。协议错误、断连、队列溢出、握手或单片/回执等待超过 15 秒均终止，不在后台重试。
- 握手和回执只服务于传输。上层负责验证设备、加密、确认后分享、收件预览及入库；不能把 `send` 完成当作对端已保存。原生桥只向受控的本地页面提供蓝牙事件，以会话标记丢弃过期回调。

## GATT 约定

手机是外设、GATT 服务端，电脑是中心、GATT 客户端。主服务 `8dd5a100-93ed-4d50-b475-18095f2e4d47`。两个特征只替换 UUID 首段：

| 特征 | 首段 | 操作 |
| --- | --- | --- |
| RX（电脑 → 手机） | `8dd5a101` | WRITE，有响应，一次写一个完整帧，不用 prepared write |
| TX（手机 → 电脑） | `8dd5a102` | INDICATE，先订阅 CCCD `0x2902`，值 `02 00` |

每次 ATT 值是一个帧，首字节如下（十六进制）；后续数值均为无符号 16 位小端。**不**在空口传 Base64。

| 首字节 | 其后字段 | 说明 |
| --- | --- | --- |
| `01` HELLO | 无 | 电脑订阅成功后发出 |
| `02` READY | `maxFrame` | 手机回应。订阅时取 `min(512, MTU−3)`，未知用 20；固定在 20–512 字节，含帧头 |
| `10` DATA | `seq, offset, total, 原始字节` | 7 字节头，正文长 1 至 `maxFrame−7`。`total` 为整包长度，`offset` 从零连续递增 |
| `03` ACK | `seq` | 接收端收到完整包、交给订阅方或早到队列后回复一次 |
| `04` GOODBYE | 无 | 仅手机 → 电脑，主动关闭前的可选提示。电脑立即终止会话，不发送 ACK，不交付半包 |

两个方向的 `seq` 各从 0 起，每个整包加一，65535 后回到 0。同向必须等末片 ATT 成功**且**收到 ACK 才发送下一包。底层每次只允许一个在途写或指示，ACK 与 DATA 共用帧队列，不排到等待 ACK 的整包之后，以免双向同时发送时死锁。例如首包 2 字节 `CA FE` 编成 `10 00 00 00 00 02 00 CA FE`，对端回 `03 00 00`。

手机注销 GATT 服务后，电脑未必立即收到物理断开事件。手机取消配对、主动断开、退到后台或选择器保留期结束时，若已订阅且无在途指示，尝试发送一次 GOODBYE，再立即释放本地资源。它不含原因，也不确认资料送达。电脑仍须处理断开和超时；旧手机可省略该帧，旧电脑收到未知帧也会终止会话，但可能提示帧异常。

中心端可复用 `studio/src/link/bluetooth/transport.ts` 的 `openTransport('central', signal, attach)`。订阅 TX，将每个值交给 `port.receive`；订阅生效后调用 `port.start(write)`，`write` 须等写响应再完成。用 `port.cleanup` 注册释放逻辑，断开或异常交给 `port.fail(Error)`。网页使用 [writeValueWithResponse](https://developer.mozilla.org/en-US/docs/Web/API/BluetoothRemoteGATTCharacteristic/writeValueWithResponse) 和 [startNotifications](https://webbluetoothcg.github.io/web-bluetooth/)。安卓收到网页写入时等本地 WebView 确认接收分片才回 ATT，发指示则等 [onNotificationSent](https://developer.android.com/reference/android/bluetooth/BluetoothGattServerCallback) 回调再发下一片；[API 33 起直接传值](https://developer.android.com/reference/android/bluetooth/BluetoothGattServer)。

## 验证

在项目目录运行 `node --test tests/bluetooth*.test.mts`。测试通过仿真 GATT、原生事件和真实 TypeScript 适配器覆盖双向同时发送、20/128/244/512 字节帧、16 KiB 整包、回调竞态、权限拒绝、断开、背压及错误帧。仿真不验证物理蓝牙栈、驱动、实际吞吐或相机进程切换。

### Android 虚拟蓝牙栈复验

用 Android Emulator API 36 安装 APK，中心端使用 [Google Bumble](https://google.github.io/bumble/platforms/android.html) 的 [Android NetSim 传输](https://google.github.io/bumble/transports/android_emulator.html)。以下步骤验证 Android GATT 服务、应用 WebView 和中心端协议，不调用主机蓝牙，也不经过浏览器的设备选择器。

1. 确认测试设备的 `ro.kernel.qemu=1`，核对本机项目模拟器的 NetSim 进程与 `netsim.ini` 中的 `grpc.port`。用 `bumble[android]==0.0.236` 的 `open_transport('android-netsim:127.0.0.1:<端口>,name=MG-Lab')` 连接此虚拟控制器。不要回退到物理适配器。
2. 手机拒绝附近设备权限时，虚拟中心端不应发现知隙广播；授权并点击「等待连接」后，被动扫描主服务 UUID。检查广播不含设备名称，连接、发现 RX/TX，确认 WRITE/INDICATE 属性。分别保留默认 MTU 23 或在订阅前调用 `Peer.request_mtu(517)`，检查 READY 对应的帧上限。
3. 用本地管道连接 Python 与 Node 24，原样转发 ATT 帧。将 Bumble 的 `TX.subscribe(callback, prefer_notify=False)` 回调值送入 TypeScript 的 `port.receive`；订阅成功后，令 `port.start` 的写函数等待 `RX.write_value(value, with_response=True)` 返回。接入项目的 `secureLink(wire, false, …)` 和 `mailbox('bluetooth', …)`。一次核对后取消，另一次双方确认后双向发合成便笺，分别比对收件箱内容和中心端收到的字节，最后在手机点「断开」。

在此配置下实测：广播为 21 字节，仅含 Flags 和服务 UUID。修复前的 0.9.0 APK 在两种 MTU 下分别协商出 20 和 512 字节的帧上限，双向传输的 20 和 25 字节便笺均与原文一致；手机取消核对后，中心端曾等到 100 秒核对超时。加入 GOODBYE 的独立构建在 512 字节帧上限下完成 17,000 字节去程及 25 字节回程，内容均与原文一致；取消核对和传完主动断开时，中心端均收到了单字节 `04`。

### 真机验收

使用支持 BLE 广播的安卓手机、带蓝牙的电脑和测试资料：

1. 在手机拒绝附近设备权限，确认无广播；授权后重试，电脑取消选择，确认可停止等待和重新发起。尝试关闭蓝牙和超时，确认不静默重连。
2. 在可信 HTTPS 页面点击连接，选择手机。第一次拒绝应用层核对，确认不发送资料；重新连接后两端确认，再双向传测试文件，逐字节对比。可在 1、16,384、16,385 字节等文件边界检查上层分包。
3. 连接后由手机打开系统相机拍摄测试图，返回、确认发送，在电脑上预览并检查方向与完整性。另测中途关闭蓝牙、刷新网页和让应用真正退到后台，确认半包不会被当成完整资料。
4. 记录手机型号、Android 版本、电脑蓝牙适配器、浏览器版本和故障阶段；不要记录配对信息或真实学习资料。
