# 知隙云端 API · v1

一个 Worker `mindgap-study-api`，绑定专用 D1 `mindgap-study-v1`（`DB`）。[当前服务状态](https://mindgap-study-api.campuslink-pairing.workers.dev/v1/health)，生产域名与客户端的 [site.ts](../studio/src/network/site.ts) 保持一致；本机为 `http://127.0.0.1:8798`。没有第三方登录、对象存储、定时器或转发文件的中继服务。

## 客户端接入

所有成功请求返回 200，预检 204；业务报错为 `{error:string}`。JSON 发送 `Content-Type: application/json`，密文分块发 `application/octet-stream`。标记为“登录”的接口必须带 `Authorization: Bearer <token>`。时间用 UTC 毫秒，大小用字节。`proof`、`token`、分块 ID 和配对 `room` 均为 32 字节的规范 base64url，无填充、43 字符。

| 方法与路径 | 权限、请求 | 成功响应 |
| --- | --- | --- |
| GET /v1/health | 公开，检查 D1 初始化 | `{ok:true,version:1}` |
| POST /v1/password/register | `{name,proof,passwordSalt,wrapped}`；name 为 4–32 位小写英文字母、数字或下划线 | `{token,name,expires,wrapped}`，30 天，最多 12 个会话 |
| POST /v1/password/salt | `{name}` | `{passwordSalt}`；未知和旧账号也返回固定格式的占位盐 |
| POST /v1/password/login | `{name,proof}` | 同密码注册；失败统一提示账号名或密码不正确 |
| POST /v1/password/unlock | 登录；`{name,proof}` 验证当前密码 | `{wrapped}`，用于在本机改密 |
| POST /v1/password/change | 登录；`{name,previousProof,proof,passwordSalt,wrapped}` | 同密码注册；撤销原会话 |
| POST /v1/password/upgrade | 同改密，用旧版凭据派生 previousProof，仅允许尚未升级的账号 | 同密码注册；撤销原会话 |
| POST /v1/register 或 /v1/login | 仅兼容已发行旧客户端的 `{name,proof}`；不能登录已设密码的账号 | `{token,name,expires}` |
| POST /v1/logout 或 /v1/revoke | 登录；分别退出当前或全部设备 | `{ok:true}` |
| DELETE /v1/account | 登录，再交 `{proof}` | `{ok:true}`；移除账号、会话、快照及全部分块 |
| GET /v1/head | 登录 | `{revision,blocks,size,limit}`，初始为 `{revision:0,blocks:[],size:0,limit:134217728}` |
| PUT /v1/blocks/:key | 登录，1–524288 字节密文 | `{ok:true}`；同账号同 ID 同内容可重传，不同内容返回 409 |
| GET /v1/blocks/:key | 登录 | 原始二进制；未找到或已过期为 404 |
| POST /v1/commit | 登录，`{revision,blocks}`，列表有序、无重复，至多 2048 个；可额外传 `If-Match: "3"` | 新 head；可用空数组清空，成功后版本加一 |
| POST /v1/pair/:room/offer 或 /answer | 公开，`{data:string}`，1–24576 个 UTF-16 码元，建议密文编码为 ASCII | `{ok:true}`；两个方向各只能写一次 |
| GET /v1/pair/:room/offer 或 /answer | 公开，按方向取信 | `{data}`；未写或已过期为 404 |

先取 head，仅 PUT 本地新增的密文块，再以刚才读到的版本提交**全量有序清单**。清单前部的加密目录、后续附件和跨设备合并规则由客户端约定。服务端不知道内容含义，不替客户端合并。提交后网络中断，先重读 head，对照清单判断是否成功。旧版本块有约两分钟的下载宽限；遇 404 需要重新取得最新快照。

- 401：会话失效或凭证错误；403：来源不允许或删除二验不通过。409：重名、信令重复、ID 冲突、提交版本落后或缺块。提交冲突时保留本机副本，重读 head，不能无提示改用新版本强行覆盖。
- 413：请求或快照过大；429：遵循 `Retry-After`（秒）；507：账号名额、暂存或服务共享空间不足；503：后端暂不可用。平台自身在请求到达 Worker 之前或运行超限时也可能返回非 JSON 错误，客户端应保留本地数据。
- 信箱以**第一端写入**为起点，两个方向共享 5 分钟有效期。建议每 2 秒轮询，配对成功或超时后停止。`room` 必须从高熵随机材料派生，不能直接使用短码；信令先在客户端加密并验证。信箱不传照片或课件，不验证物理距离、同网状态或对方身份，配对确认、WebRTC 或蓝牙数据通道由客户端负责。

## 数据边界与免费额度

- 新版只使用账号名与密码。[客户端](../studio/src/network/account.ts)使用 [Web Crypto PBKDF2-HMAC-SHA256，600,000 次](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2)，盐含固定协议版本、规范账号名与每次随机的 32 字节 `passwordSalt`。HKDF 分别派生登录凭据 `proof` 和加密工作区秘密的 AES-GCM 密钥。封装结果 `wrapped` 为 12 字节随机 IV、32 字节密文、16 字节标签，共 80 个 base64url 字符。附加数据绑定协议、账号和盐。明文密码和工作区秘密不传给 Worker，不随设备登录记录保存。客户端要求新密码 15–128 个字符；服务端只验证派生凭据，无法检查原密码长度。
- 改密和升级只更新封装与凭据，保持原工作区、附件 ID 和同步范围。D1 同一批事务内按账号 ID 与 epoch 条件更新，通过触发器撤销所有原会话，再校验新验证盐和 epoch 发放新会话。升级后不能再用旧版登录。改密不会重新加密已下载的资料，也不能使既已泄露的工作区秘密失效。忘记密码不能通过客服重置或代为解密。
- `proof` 本身能登录，只通过 HTTPS 发送。Worker 使用独立随机盐保存凭据摘要，令牌也仅存摘要，通过 [Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) 固定时间比较。请勿记录凭据、请求体、令牌或旧版凭据。
- 账号名、密文大小、分块顺序和时间等元数据可见。信箱地址在 URL 上，D1 只保留地址摘要。Worker 不记录请求和异常内容，关闭 [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)，响应 `no-store`；这不等于平台完全没有运行元数据。删除或过期从在线服务移除访问，D1 免费版 [Time Travel](https://developers.cloudflare.com/d1/platform/limits/) 仍可保留最多 7 天历史恢复窗口。
- 生产 CORS 默认精确允许 `https://icebearhound.github.io`、`https://studio.mindgap.invalid`、`https://appassets.androidplatform.net`。可用 `CORS_ORIGINS` 英文逗号列表替换；仅本地 `DEV_CORS=true` 另加 HTTP 的 `localhost:4177`、`127.0.0.1:4177` 及 `127.0.0.1:4176`。无 Origin 的非浏览器客户端仍须通过同样的令牌授权。CORS 不能防止脚本直接请求，也无法分隔同一 Pages 域名的不同路径。
- 每次 PUT 在 [D1 批事务](https://developers.cloudflare.com/d1/worker-api/d1-database/) 内检查容量、保留不可变 ID 并写入 BLOB。提交用 [json_each](https://developers.cloudflare.com/d1/sql-api/query-json/) 解析单个绑定参数，在同一条件更新内检查账号、会话、版本、分块归属、存在性和总量；触发器只调整本账号的分块保留状态。失败不发布半份清单，失效会话不能写入重注册后的同名账号。
- 每个已发布快照最多 128 MiB。新块暂存 1 小时，移出当前版本的块约 2 分钟后失效。写入新块时，每账号总量不得超过“当前快照 + 132 MiB”且至多 256 MiB、4096 块；共享池最多 360 MiB、12288 块，最多 256 个账号及 128 个配对信箱。额度按需共享，不能保证所有账号同时占满。到期立即停止读取，后续访问分批物理回收；长期无请求时不会运行后台清理。
- D1 固定时间窗限制同一来源 IP 每分钟 20 次登录类请求（含取盐、注册、改密、升级与删除验证），其中至多 5 次注册。新版每个账号名每分钟最多 10 次密码验证（登录、升级、解封和改密）；配对写入每分钟 16 次。共享每日预算为登录类 1200 次、注册 100 次、配对写入 800 次。同步写入采用内部防滥用计数，每次 PUT 计 16，每次提交计 5 加每个变化成员 3；每账号每日 48000，全库每日 64000。另有 Worker 实例级短时突发过滤，不是全局防攻击保证。
- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) 每日 10 万请求，每请求 10 ms CPU；[D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) 每日 500 万读行、10 万写行，含索引成本，账户总存储 5 GB，但[每个库仅 500 MB](https://developers.cloudflare.com/d1/platform/limits/)。本服务限额为应用侧保护，不能保证账户永不耗尽。上线后要按实际流量观察免费额度，特别是预检、轮询和小文件写入。

## 运行与验收

从 `MindGap/cloud` 开两个终端，用 Node 24 和 Wrangler 4.177.0。命令只针对独立本地状态；不必登录。

```powershell
npx --yes wrangler@4.177.0 d1 migrations apply mindgap-study-v1 --local --persist-to ../../.work/server/state
npx --yes wrangler@4.177.0 dev --local --ip 127.0.0.1 --port 8798 --inspector-port 0 --var DEV_CORS:true --log-level warn --persist-to ../../.work/server/state
```

```powershell
node --test tests/policy.test.mjs
node tests/local.mjs --capacity --rate
```

测试密码登录时，另起一个自然分钟，运行 `node tests/password.mjs`。下一分钟运行 `node tests/password.mjs --upgrade`，在旧账号发布一段合成笔记，验证升级前后同一密文能解密，旧凭据和会话均已失效。界面验证：在 `MindGap` 下设置 `$env:VITE_MINDGAP_API='http://127.0.0.1:8798'` 启动 `npm run dev`，另一个终端运行 `py -B -X utf8 tests/password_smoke.py`（需要 Playwright 的 Chromium）。正式打包前移除本地变量。

脚本只认回环地址，生成一次性随机账号。省略两个选项可快速检查；`--capacity` 会临时写约 132 MiB 合成密文，`--rate` 会刻意触发本分钟的 429。加 `--only` 仅执行指定扩展项。额外运行 `node tests/expiry.mjs` 可实等约 303 秒验证信箱，`node tests/retirement.mjs` 等约 122 秒验证旧块、活动块和未发布暂存块。登录类测试不要并行跑，必要时等下一个自然分钟。

本地实测：同一版本的两次并发提交、同 ID 异内容上传、同名注册和两个配对应答都只接受一次，另一请求返回 409。两个上传争抢最后一个暂存位置时，分别返回 200、507。128 MiB 提交成功，128.5 MiB 返回 413 且旧清单不变；随后复用 255 块、替换 1 块成功。实等 122 秒后移除的块不可读，未提交块和仍在清单内的块可读。首端写入 15 秒后另一端应答，距首端约 303 秒时两端均已过期，新写入未继承旧应答。

本仓库 [wrangler.jsonc](../cloud/wrangler.jsonc) 指向项目专用 D1。复用本项目部署前先核对账户；独立部署时替换绑定 ID、服务名、CORS 及客户端中的 API 地址。按 [D1 迁移流程](https://developers.cloudflare.com/d1/reference/migrations/) 依次应用 `0001_initial.sql`、`0002_password.sql`（已有库只应用未执行项），再发布 Worker；生产不要设置 `DEV_CORS`。检查健康接口及三种合法来源。已在项目 Worker 上用独立随机测试账号注册、二次登录，以客户端实际协议加密后保存 541,999 字节合成附件，另一会话重组逐字节一致。更新笔记产生第 2 版，未重复上传附件；双向信令收发成功，测试账号已注销。此项验证不代表吞吐、并发上限或安全审计。
