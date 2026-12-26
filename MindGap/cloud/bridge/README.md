# 知隙 · 隔离网络加密接力

校园网不允许两台设备互访，但两端都能上网时，用户可手动选择这个通道。它将**同一房间内两条在线连接**配成一对，转发 [secureLink](../../studio/src/link/private.ts) 的握手与加密数据。双方仍须在自己的设备上核对六位数字并确认。断开后重新生成配对码，没有离线收件箱、账号登录或 HTTP 转发接口。

## 连接协议

- `GET /v1/health` 返回 `{"ok":true,"version":1}`，检查 Worker 在线，不开房。可以省略 Origin；提供时按下述白名单检查。
- `WSS /v1/link` 只接受 GET 升级，不带查询参数。**必须**提供精确 Origin：`https://icebearhound.github.io`、`https://studio.mindgap.invalid` 或 `https://appassets.androidplatform.net`。只有本机调试设置 `DEV_CORS=true` 时，另收 HTTP 的 localhost、127.0.0.1，端口 4176、4177、4186。
- 客户端提供两个有序子协议：`['mindgap-link-v1', 'host.' + room]` 或 `['mindgap-link-v1', 'guest.' + room]`。room 是客户端派生的 32 字节 ID，规范 base64url、无填充、43 字符。不要传入原配对码。响应只选 `mindgap-link-v1`。
- 发起端收到文本 `waiting` 后最多等待 3 分钟。加入者只有一个。两端分别收到文本 `ready` 后可以发送二进制消息，单条 1–16,384 字节，按序原样送给对端。该信号只代表接力通道就绪，身份核对和加密由客户端完成。
- 从 `waiting` 或 `ready` 起，客户端空闲时可约每 20 秒发送一次纯文本 `mg:ping`，减少网络设备回收空闲连接的情况。运行时通过 [setWebSocketAutoResponse](https://developers.cloudflare.com/durable-objects/api/state/#setwebsocketautoresponse) 仅向原连接回复纯文本 `mg:pong`，不唤醒休眠对象、不转发、不写库。回复不代表对端在线、已配对或已收件。旧客户端可以不发。只有文本完全相等才匹配；同样字节的二进制消息仍按普通数据处理。
- 成对后最长 12 分钟。两个方向共用 4,096 条二进制消息和 48 MiB（50,331,648 字节）的上限，包含客户端握手、加密封装等二进制开销，不计 WebSocket/TLS 帧头。文本心跳不占用上述限额，也不延长等待或会话时间。恰好达到上限时先发完该条再断开；会超额的整条不发。超时不能继续发送，即使清理闹钟尚未执行。

非法来源、路径或协议在 HTTP 升级前拒绝。正常升级后使用以下关闭码，应用不转发对端的关闭原因；网络、浏览器或平台故障可能没有对应码。

| 码   | 含义                                       |
| ---- | ------------------------------------------ |
| 4001 | 未找到可加入的房间或邀请已过期             |
| 4002 | 已占用或重复使用旧邀请                     |
| 4003 | 并发、请求频率或共享额度已满               |
| 4004 | 等待或会话超时                             |
| 4005 | 字节数或消息数达到上限                     |
| 4006 | 提前发送数据、非心跳文本、空消息或单条过大 |
| 4007 | 对端离线或连接异常                         |

## 隔离与用量

独立 Worker `mindgap-study-bridge` 只绑定一个名为 `v1` 的 [SQLite Durable Object](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)（`DESK` → `PairDesk`）。不使用云同步的 D1、账号或密钥。

- Worker 不记录请求或异常内容，不收集 IP 做限流。它把路由 ID 单向摘要后交给 PairDesk；SQLite 只保留共享计数、防重用摘要及其失效时间、清理闹钟。自创建起 15 分钟内拒绝用同一 ID 再开房；到期由[闹钟](https://developers.cloudflare.com/durable-objects/api/alarms/)移除在线记录。平台备份可能更久。文件、密文、地址原文、配对码和账号不入库。
- 连接标签和计数随 [WebSocket 休眠附件](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)保留，连接结束即失效。不逐帧写库，不做离线缓存。Worker 端的日志采集已关闭，但终止 WSS 的 Cloudflare 仍能看到网络地址、含路由 ID 的握手头、交换的公钥、密文长度与时间。Origin 可由非浏览器客户端伪造，且同一 Pages 域名不同路径共享来源；不能用它代替双方核对。
- UTC 自然日最多开 80 间；固定自然分钟内最多新开 20 间；同时等待和成对的房间合计不超过 8 间。合规握手尝试含未命中及重复，每分钟允许 60 次、每天允许 1,200 次。另有 Worker 实例级每分钟 96 次的前置过滤。所有用户共享额度。
- [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/) 每日 10 万请求、13,000 GB-s、500 万读行、10 万写行。一天新建的 80 间至多转发 327,680 条二进制消息，按正常入站 20:1 折算约 16,384 次 DO 请求，另计握手、闹钟、无效流量及跨日会话。出站消息不计此项。休眠不计时长。[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) 另有账户每日 10 万请求限制；拒绝的请求也会消耗资源。本服务的限制不保证整户额度不会耗尽。

## 本地复验

在 `MindGap/cloud/bridge` 下开两个终端，用 Node 24 与 Wrangler 4.177.0。测试固定连接 127.0.0.1，不向公网发送资料。

```powershell
npx --yes wrangler@4.177.0 dev --local --ip 127.0.0.1 --port 8797 --inspector-port 9247 --var DEV_CORS:true --log-level warn --persist-to ../../../.work/bridge-test
```

```powershell
node --test tests/policy.test.mjs
node --test-timeout=120000 tests/local.mjs --limits --idle
node tests/expiry.mjs
node tests/expiry.mjs --paired
```

策略测试模拟 UTC 时间窗。联机测试使用合成字节，检查真实握手、并发竞争、互不串房、双向顺序、断开及异常，应独占本机服务，避免短时间重复运行耗尽当前窗口。

- `--limits`：另测第 9 间被拒、双方发过心跳后仍能恰好传满 4,096 条与 48 MiB 的双向总量。
- `--idle`：在仅一端发心跳、另一端完全静默的情况下，等 60 秒再双向传输与心跳同字节的二进制消息。另测在等待和成对时分别空闲 12 秒，超过[休眠等待时间](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)，检查之后仍可加入和传输，且超出总预算 1 字节的整条消息不转发。
- `expiry.mjs` 实等约 3 分钟，对比无人加入时全程静默和仅发心跳的邀请。`--paired` 实等约 12 分钟，同时检查三间房：全程静默、每 24 秒双向传输合成字节、双方仅每 20 秒发心跳。逐端核验回复数量、超时时点和 4004 关闭码，然后确认旧邀请无法再加入。未发过数据的连接在本地 workerd 可能延后约 10 秒收到关闭事件，见 [workerd #9108](https://github.com/cloudflare/workerd/issues/9108)。

超时测试期间请保持电脑唤醒，不要重启 Wrangler、编辑 Worker 源码、配置或上级 `MindGap/package.json`。本机复现过仅修改上级 `scripts` 就触发热重载，两端都收到 1006。1006 表示没有收到关闭帧，不能当成超时通过；根据脚本输出的 UTC 时间和已连接时长检查运行进程，稳定后从头复测。

部署负责人仅在项目授权的免费账户下，从本目录使用 `npx --yes wrangler@4.177.0 deploy --config wrangler.jsonc`。首次部署随配置创建 SQLite 类，不另建 D1。生产不得设置 `DEV_CORS`。**先更新接力服务，再发布发心跳的客户端**，旧服务会将心跳当成非法文本。发布后检查 HTTPS 健康接口和真实双端 WSS 握手，停手超过一分钟再互发资料；本机通过不表示校园网一定能访问该域名。
