# Wi-Fi 直连：两台设备交换一次邀请和回应

两台设备连到允许互访的同一网络。发起端展示邀请，加入端扫码或粘贴邀请并出示回应，发起端再扫描或粘贴回应。两端都保持页面打开，核对设备和上层核对码后再发送材料。手动交换不需要账号或信令服务器；选择在线配对时，信箱只需转交这两条短期信令，不参与本模块的数据传输。

### 看到什么地址，能否连接

- **mDNS**：浏览器仅给出临时的 `.local` 主机名，不能据此判断底层是 IPv4 还是 IPv6。组播受限、访客网络或 AP 隔离都可能让相邻设备无法找到对方。
- **IPv4**：接受 10/8、172.16/12、192.168/16 和 169.254/16 的标准十进制地址；保守排除末段 255。不使用回环、普通域名、公共 IPv4、TCP 或中继候选。
- **IPv6**：接受本地唯一地址 fc00::/7 和链路本地 fe80::/10，需浏览器允许且能路由到相应接口。不接受带区域标识、嵌入 IPv4 或公网 IPv6 的明文候选。只提供公网 IPv6、又不能使用 mDNS 时会提示原因。
- 网页、Windows WebView2 和 Android WebView 共用 `RTCPeerConnection`；界面检测只能确认 API 存在。若提示无局域网地址，请检查浏览器本地网络权限及 [WebRTC 地址策略](https://chromium.googlesource.com/chromium/src/%2B/main/components/policy/resources/templates/policy_definitions/WebRtc/WebRtcIPHandling.yaml)。若有码但连接失败，请核对同一网络、时钟、设备互访、UDP 防火墙和组播，重新配对。没有公网服务器兜底。

### 接入约定

`studio/src/link/wifi/index.ts` 提供 `wifiSupported()`、`createOffer(signal,status)`、`joinOffer(invitation,signal,status)`。发起端将第一条返回的 `code` 交给加入端，加入端拿到第二条 `code` **先展示或交回，再等待** `connected`；发起端执行 `accept(reply)`。双方得到 `Wire` 之前只等待本地 [ICE 收集完成](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/icegatheringstatechange_event) 即可出码，无需等待另一方已连接。取消或结束连接才 abort，关掉扫码界面本身不要 abort。

- 本地收集最多 15 秒。邀请码从发起起 180 秒内有效，发起端提交有效回应后最多等 30 秒且不越过有效期。连接成功后不再按码过期；短时网络中断宽限 8 秒。用户取消、主动关闭、超时及断线均清理资源。重连须重新生成两条码。
- 只建立一个双方[预协商的有序可靠数据通道](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/createDataChannel)，无音视频。`send` 串行调用，1–16,384 字节对应一个完整消息。成功仅表示进入本地通道，不等于对方已保存。超过 256 KiB 水位后用 [bufferedamountlow](https://developer.mozilla.org/en-US/docs/Web/API/RTCDataChannel/bufferedamountlow_event) 唤醒，20 秒不排空则失败。订阅前最多缓存 16 个消息，超限关闭。上层负责文件确认、内容验证及身份核对。
- `MGW1.` 后为严格校验的定长字段列表，用无填充 Base64URL 表示，最多 1,600 ASCII 字符。仅提取 ICE、DTLS 指纹和 SCTP 必需参数，接收端重建一条数据媒体行，不接收任意 SDP、网址或服务器配置。`iceServers: []`；只交换合规 host/UDP 候选，浏览器仍会在两端之间执行 ICE 连通性检查。地址类别不等于同一子网或可信身份，尤其是多网卡、VPN 及 mDNS；只应接受已确认来源的码。
- 码含临时连接凭据和局域网候选，请勿记录或公开。回应绑定同一 128 位随机会话、时限及媒体标识，发起端只接受一次；当前页面拒绝同一邀请重复加入。内存去重不跨页面重载，信箱和上层仍需控制重复投递并确认对端，不能把信令视为身份证明。

### 复测

在 MindGap 目录运行 `node --test tests/wifi.test.mts`。已安装本项目依赖、Chrome 和 Python Playwright 时可运行 `py -B tests/wifi_smoke.py`，不需启动网站。脚本将模块放进两个独立 Chrome 进程的内存页面，阻断非测试网页请求，检查实际 ICE 路径、消息边界、逐字节顺序、重复提交、关闭、重配和取消。

本机两进程实测双方均收集 2 条 mDNS 候选，各 412 字符，实选 host/UDP。发送 25,166,057 字节、反向 984,003 字节并核对通过。独立临时 Chrome 配置禁用非代理 UDP 时，收集后提示无可用地址并关闭。数值 IPv4、IPv6 的信令往返及拒绝规则有独立测试；实连时地址被隐藏，尚未覆盖跨物理设备的纯 IPv6 网络或两种原生 WebView。
