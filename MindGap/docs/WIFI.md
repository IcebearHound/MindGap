# Wi-Fi 直连：同网互传课件、照片和录音

手机连 Wi-Fi、电脑插网线也可以，关键是**两台设备在同一局域网内能互访**。网页、Android 和 Windows 客户端都从「设备互联 → Wi-Fi」开始。无需账号，文件每份最多 512 MiB，照片通道每张最多 50 MiB。

## 两种配对方式，资料都走直连

- **能上网，扫一次**：一端点「发起配对」，另一端点「扫码或输码加入」，扫二维码或输入四组共 16 个字符，再点「加入连接」。两端通过 Cloudflare [信令信箱](CLOUD-SERVER.md)交换加密的邀请和回应，信箱自首次写入起 5 分钟过期，文件不经过信箱。
- **没外网，互扫两次**：一端点「无外网，离线配对」。另一端点「扫码或输码加入」，扫邀请并点「加入连接」。再由发起端扫回应，点「核对回应」。也可复制完整的 `MGW1.` 长码，不用信令服务。[扫码步骤](SCAN.md)

请在发起配对后 3 分钟内完成邀请和回应。**先核对两屏六位数，相同才各点「数字一致，确认连接」。** 看到「Wi-Fi 已直连」后再发送，接收端同意后才开始传文件。传输中保持两端在前台。

## 看失败发生在哪一步

- **短码服务连不上**：若两端能互访，改用离线配对。若提示过期、时间异常或重复使用，先校准两端时间，再生成新邀请。
- **提示没有可用的局域网地址**：检查浏览器的本地网络权限、系统或学校的 [WebRTC 地址策略](https://chromium.googlesource.com/chromium/src/%2B/main/components/policy/resources/templates/policy_definitions/WebRtc/WebRtcIPHandling.yaml)和 UDP 限制。网页、Windows WebView2 和 Android WebView 都要能使用 `RTCPeerConnection`；有这个接口不代表网络能通。
- **能扫码，却一直等不到六位数**：相同的 Wi-Fi 名称不代表能互访。访客网络、校园网的客户端隔离、防火墙限制 UDP 或阻断多播，都可能拦住连接。离线互扫也走同一条局域网路径。可换到允许互访的个人热点重新发起。
- **网络确实隔离**：两端都能上网且愿意让 Cloudflare 临时转发加密资料时，取消配对，双方改选「跨网」，重新生成 `MGR1.` 接力码。**直连失败不会自动中转。** 跨网每份最多 16 MiB。无外网时，支持 BLE 广播的 Android 客户端与兼容电脑可改用[蓝牙](BLUETOOTH.md)，每份最多 6 MiB。更多选择见[互传与同步](CONNECT.md)。

## IPv4、IPv6 和 mDNS 表示什么

这些是浏览器给出的可尝试地址，不能证明实际选中的路径或设备身份。知隙只交换本机的 UDP 候选，不使用普通域名、回环、明文公网地址、TCP 或中继候选。

- **IPv4**：接受 `10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16` 和 `169.254.0.0/16` 的标准十进制地址，保守排除末段 255。
- **IPv6**：接受唯一本地地址 `fc00::/7` 和链路本地地址 `fe80::/10`，仍需浏览器允许、对应接口可达。不接受带区域标识、嵌入 IPv4 或公网 IPv6 的明文候选。只有公网 IPv6 且不能使用 mDNS 时无法直连。
- **mDNS**：浏览器用临时的 `.local` 名称隐藏实际地址。仅凭这个名称不能判断底层是 IPv4 还是 IPv6，网络需允许设备解析彼此的名称。

## 接入约定

[Wi-Fi 模块](../studio/src/link/wifi/index.ts)提供 `wifiSupported()`、`createOffer(signal,status)`、`joinOffer(invitation,signal,status)`。发起端将第一条返回的 `code` 交给加入端，加入端拿到第二条 `code` **先展示或交回，再等待** `connected`；发起端执行 `accept(reply)`。本地 [ICE 收集完成](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/icegatheringstatechange_event) 即可出码，无需等到双方取得 `Wire`。取消或结束连接才 abort，关掉扫码界面本身不要 abort。

- 本地收集最多 15 秒。邀请有效期为 180 秒，从发起配对时计时。发起端提交有效回应后最多等 30 秒且不越过有效期。连接成功后不再按码过期；短时网络中断宽限 8 秒。用户取消、主动关闭、超时及断线均清理资源。重连须重新生成两条码。
- 只建立一个双方[预协商的有序可靠数据通道](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/createDataChannel)，无音视频。`send` 串行调用，1–16,384 字节对应一个完整消息。成功仅表示进入本地通道，不等于对方已保存。超过 256 KiB 水位后用 [bufferedamountlow](https://developer.mozilla.org/en-US/docs/Web/API/RTCDataChannel/bufferedamountlow_event) 唤醒，20 秒不排空则失败。订阅前最多缓存 16 个消息，超限关闭。上层负责文件确认、内容验证及身份核对。
- `MGW1.` 后为严格校验的定长字段列表，用无填充 Base64URL 表示，最多 1,600 ASCII 字符。仅提取 ICE、DTLS 指纹和 SCTP 必需参数，接收端重建一条数据媒体行，不接收任意 SDP、网址或服务器配置。`iceServers: []`；只交换合规 host/UDP 候选，浏览器仍会在两端之间执行 ICE 连通性检查。地址类别不等于同一子网或可信身份，尤其是多网卡、VPN 及 mDNS；只应接受已确认来源的码。
- 码含临时连接凭据和局域网候选，请勿记录或公开。回应绑定同一 128 位随机会话、时限及媒体标识，发起端只接受一次；当前页面拒绝同一邀请重复加入。内存去重不跨页面重载，信箱和上层仍需控制重复投递并确认对端，不能把信令视为身份证明。

## 复测与实测范围

在 `MindGap` 目录运行以下命令。后两项需项目依赖、Chrome 和 Python Playwright，使用两个独立 Chrome 进程中的内存页面，不需启动网站。短码、离线配对和跨网接力的界面测试见[本地联调](CONNECT.md#本地联调)。

```powershell
node --test tests/wifi.test.mts
py -B -X utf8 tests/wifi_smoke.py
# Windows + PowerShell 7；也可追加 --only IPv6、--only IPv4 或 --only default
py -B -X utf8 tests/wifi_families.py
```

### 同机真实 WebRTC 路径

Windows 双栈主机上，两个 Chrome 进程都给出 mDNS 候选。默认交换完整邀请与回应；另两轮只在[测试脚本](../tests/wifi_families.py)中筛选浏览器原有的候选，不替换名称、重排优先级或改动产品设置。三轮都用实际的 WebRTC 数据通道双向传输，逐字节核对通过。

| 交换的候选 | 两端实选路径 | 正向 / 反向 |
| --- | --- | --- |
| 全部，保持默认 | IPv4 host/UDP | 4 MiB / 2 MiB |
| 只保留 IPv6 端口对应的候选 | IPv6 host/UDP | 4 MiB / 2 MiB |
| 只保留 IPv4 端口对应的候选 | IPv4 host/UDP | 4 MiB / 2 MiB |

判定依据是两端 `getStats()` 实选候选对的端口与测试进程 UDP 套接字的地址族相符，传输期间候选对没有切换，且收发字节数相应增长。IPv6 套接字也可能承载 IPv4，脚本额外检查系统 UDP 发送计数：每个方向至少有一批数据，即使按每个数据报 65,535 字节高估，同期全部 IPv4 数据报也装不下，而 IPv6 计数足够。若背景流量太多、候选缺失或端口无法唯一对应，脚本不判通过。

这证明同机 mDNS 配对能实际走 IPv6，**不表示默认优先 IPv6**。本机有链路本地和全局范围 IPv6 地址，没有 ULA；测试不解析 mDNS 名称来确定具体地址。明文数值 IPv4、IPv6 的信令往返和拒绝规则另有单测。尚未验证两台物理设备间的直连、纯 IPv6 网络或真实蓝牙硬件。

### 其他验证

- 0.11.0 候选版在 Windows 客户端与同机 Android 36 模拟器间完成了 Wi-Fi 直连。两端核对六位数后，电脑在第 2 页 00:13 邀请拍照。手机从相册选择 [1440 × 960 的自制示例](../assets/queue-chalk.jpg)，用「只发板面」回图，电脑在邀请位置收到 1142 × 668 的 `板面.jpg`。这次测试使用同一主机的网络，不代表校园网一定允许设备互访。
- `tests/peer_board_smoke.py` 区分两种断开：传图中止时保留未送达的板面副本，完成后主动断开时双方回到待配对页，已收到的普通照片仍在收件箱。
- `wifi_smoke.py` 中双方各收集到 2 条 mDNS 候选，邀请码和回应码各 412 字符，实选 host/UDP。大批量正向 25,166,057 字节、反向 984,003 字节逐字节核对通过，并检查了消息边界、重复提交、关闭、重配和取消。另用临时 Chrome 配置禁用非代理 UDP 时，客户端提示无可用地址并关闭。
- 已发布的 Pages 网页和同一台电脑上的 Windows WebView2 客户端曾通过 Wi-Fi 模式双向实传。Android 模拟器（AVD）与主机网络隔离时未能直连。两端手动选择「跨网」后，线上接力已在 Android 模拟器和 Windows 客户端实测。双方核对后，电脑发出邀请，手机用模拟系统相机拍照，电脑在 P3 的 00:26 收到照片笔记；手机随后打开电脑回传的文字便笺。该项使用 WSS 接力，并非 Wi-Fi 直连。
