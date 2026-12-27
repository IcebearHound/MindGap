# 在 Android 或 Windows 上用自己的模型讲解

进课堂，点 **AI 讲解 → API / MCP**（Windows 上是 **Codex / API / MCP**）。可以先输入问题，也可以留空讲解本页。普通发送键和「生成讲解」沿用原来的本机引擎。网页版没有直连入口。

## 电脑上已经登录了 Codex

Windows 选 **Codex → 一键连接 Codex**。知隙找官方桌面版随附的 CLI 或 PATH 上的 `codex.exe`，检查登录状态、隔离功能和内置模型列表。连接检查不发问题。找不到登录时，先在电脑上登录或运行 `codex login`。模型可用性以账号实际权限为准，拿不准就选「CLI 默认」。

点 **预览本题 → 确认发送** 才调用 [Codex 非交互模式](https://developers.openai.com/codex/noninteractive)。本机运行的是客户端，模型服务会收到本次文字并使用账号额度。每题单独启动临时只读会话，禁用命令、联网搜索和子代理，不续接现有聊天。无需提供 API Key。要从手机借用电脑上的 Codex，先[配对并授权这一题](PARTNER.md#手机请电脑上的-codex-讲题)。

## 优先选 LLM API

| 模型在哪里 | 地址怎么填 | 模型 ID 与密钥 |
| --- | --- | --- |
| 正在用知隙的手机或电脑 | 本机服务的地址，如 `http://127.0.0.1:11434/v1` | 例如本机已安装的 `deepseek-r1:7b`，以服务实际列出的 ID 为准。无需鉴权可不填密钥。 |
| 同一网络中的另一台电脑 | 手机能访问、证书受信任的 HTTPS 服务地址，含路径，例如 `https://study.example.org/v1` | 使用该服务的模型 ID 和访问凭据。手机上的 127.0.0.1 不指向电脑。 |
| OpenAI 或 DeepSeek 的云端 | 点对应预设，检查 [OpenAI](https://developers.openai.com/api/reference/resources/chat) 或 [DeepSeek](https://api-docs.deepseek.com/) 的接口权限 | 填你可用的模型 ID 和自己有权使用的 API Key。App 登录状态不是 API 凭据。 |

需要兼容 OpenAI 的 **Chat Completions**，程序会给根地址补上 `/chat/completions`，也可以直接填完整接口地址。不支持仅有 Responses、浏览器对话页或只提供流式回复的服务。不要把密钥拼进地址。服务须直接返回结果，知隙不跟随重定向。

如果电脑只运行了本机 Ollama，又不想配置 HTTPS，可以继续用[请对方看题](PARTNER.md)，由电脑确认、生成、回传。不需要把模型端口开放到公网。

## 已经有 MCP 服务时

切到 **MCP**，填服务端点（如同机 `http://127.0.0.1:8000/mcp`）和你信任的讲解工具名（如 `explain`）。访问令牌按需填写。请先确认该工具使用哪个模型、是否转发资料以及怎样计费。安装了 ChatGPT 或 DeepSeek App 并不等于设备上运行着这样的工具。

知隙以客户端身份使用 [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)，协商 2025-11-25 或 2025-06-18。每题新建会话，先核对工具列表，只向指定工具传一个字符串参数 `prompt`，读取 `content` 中的文本。例：

```json
{"name":"explain","inputSchema":{"type":"object","properties":{"prompt":{"type":"string"}},"required":["prompt"]}}
```

服务端决定实际模型。支持 JSON 和返回结果后结束的 SSE 响应。不能启动 stdio 进程、办理 OAuth 登录、执行服务端反向请求或让模型自行挑工具。

## 先核对，再发送

1. 点 **预览本题**。再次使用时直接进预览。核对收件地址、模型或工具名、问题和选段；若不想附课件和转写，关闭「附上课堂选段」。追问不会自动发送上文，需要的条件请写在问题里。提示模式和内置条件复算仍在本机完成。
2. 点 **确认发送** 才会访问服务。仅附预览中的材料及讲解指令，不自动附个人笔记、学习目标、过往问答、照片和录音。对方可能留存内容并收费，请先确认有权发送。停止或关闭窗口会丢弃迟到的答复，无法撤回已发送的资料或保证服务端停止计费。
3. 正常答复写回课堂，和其他问答一样可进入学习包或已启用的同步。点回答中的编号核对原文。无编号不代表内容已核验。服务不可用时点 **返回提问**，仍可用原发送键离线讲解。
4. 在 **学习画像 → 讲解引擎 → LLM API / MCP** 可预先配置或清除连接。地址、模型 ID、工具名和密钥只在当前应用窗口内存中保留，重新加载后要再填；修改地址会清空密钥。

## 回归

在 MindGap 目录运行 `node --test tests/model_service.test.mts`。保持生产预览开启，执行 `py -B -X utf8 tests/model_service_smoke.py --port 4177 --output ../.work/model-service`。测试代替原生桥，不访问外部服务。真机测试请用内置示例和受控服务，分别检查仅问题、附选段、鉴权拒绝、断线与停止。
