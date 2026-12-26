# 制作 Windows 本机研读包

在仓库根目录使用 Python 3.10+，不需要安装 Python 依赖：

~~~powershell
py -B -X utf8 MindGap/tests/reading_kit.py
py -B -X utf8 MindGap/tools/reading-kit/build.py
~~~

只从本机 `.work/ollama-local/models` 读取已核对的 `qwen3.5:4b` 清单、配置和五个层。缺件、变更版本或已有目标目录时停止；不拉取模型。产物在 `release/MindGap-Reading/`，与 0.6B 单文件模型、演示包和网页版分开。**仅本地交付，不要提交产物或放进网页发布目录。**

**模型目录的完整路径须为 ASCII**，例如 `D:\Tools\MindGap-Reading`，可含空格。实测 Windows Ollama 0.30.4 能列出中文路径里的模型，但推理时打不开 GGUF。启动器会先检查路径并提示用户自行复制，不创建链接、不自动搬移。启动文件和说明的中文名不影响模型读取。

将整个目录交给同学，按[使用说明](使用说明.txt)启动。打包时从锁定的字段生成 UTF-8、CRLF 的启动文件，源码里的模板不能单独启动。双击后，通过 Windows 自带的 PowerShell 检查监听端口、文件清单、字节数和模型配置，不改执行策略。只启动[默认位置](https://docs.ollama.com/windows)的 Ollama，独立于个人模型库，使用[禁用云功能的进程设置](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)。不启动桌面端，不操作已有服务。

验证脚本使用缩小的合成样本、临时端口与 .NET Framework 编译的参数捕获程序，不运行真实 Ollama。实机验收请在空闲的电脑上断网，从交付目录双击，确认知隙检测到并能选中 `qwen3.5:4b`，按说明发出一次跨页问题并打开出处。保持窗口再双击，应提示端口占用，原服务仍能答题。用 Ctrl+C 停止自己启动的窗口。

## 这份模型的分发依据

[原模型](https://huggingface.co/Qwen/Qwen3.5-4B)和 [Ollama 的 GGUF 许可层](https://ollama.com/library/qwen3.5:4b/blobs/50cbab8a892c)均标明 Apache-2.0。按[许可第 4 条](https://www.apache.org/licenses/LICENSE-2.0#redistribution)，原样保留清单、各层和署名，并将许可层另拷一份到包根目录 `LICENSE.txt`。不附带 Ollama 二进制或个人运行目录。若更新模型，需重新核对清单、许可、第三方声明和所需 Ollama 版本，不能只换权重文件。
