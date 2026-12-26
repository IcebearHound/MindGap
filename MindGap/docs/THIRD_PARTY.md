# 随包许可与模型来源

**先构建，再补充声明，最后打包。** Windows 和 Android 应使用同一份补齐后的客户端资源。在 MindGap 目录、已安装锁定依赖时运行：

```powershell
npm run build
node tools/notices.mjs
```

如构建命令已在 Vite 后调用 [notices.mjs](../tools/notices.mjs)，可以省略第二行。脚本默认处理项目的 `dist`；也可指定另一份完整构建目录，例如 `node tools/notices.mjs ./staging/dist`。运行时不联网，不下载权重，不更改依赖。

- **交付物**：随客户端保留整个资源目录，包括 `third-party.md`、`models/perception/` 和 `reader/` 下原有的许可、声明与来源文件。补充清单列出 Vite 依赖的版本和发布地址，并收录另外分发的模型、字体、WASM、阅读器等组件声明。操作系统端的宿主及安装器由各自的发行流程处理。
- **重复执行**：保留 Vite 原文和边界外的内容，只替换 `mindgap:runtime-notices` 标记之间的补充段。重建 Vite 输出后要重新执行。脚本发现缺件、已知版本或大小不符、旧版 PDF 字体未替换、标记不成对时会报错，请先核对来源或重新构建，不要手动改写授权文件。
- **可选模型**：`Qwen3-0.6B-Q4_K_M.gguf` 与 [Qwen3-0.6B-Q4_K_M.md](../tools/licenses/Qwen3-0.6B-Q4_K_M.md) 放在同一个发行目录。后者包含原版 Apache-2.0 全文，可随模型单独复制。该 GGUF 并不通过上述命令嵌入客户端。

## 离线模型和数据

| 功能 | 随包材料及来源 | 许可与处理 |
| --- | --- | --- |
| 语义检索 | [BAAI / bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5)，采用 [Xenova 75c43b0](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781) 的量化 ONNX、词表和分词配置 | BAAI 模型卡标注 MIT，指向 [FlagEmbedding](https://github.com/FlagOpen/FlagEmbedding/blob/master/LICENSE)。转换仓库说明其来源，未单独列出许可；清单保留两者的出处和原项目 MIT 文本。 |
| 普通话转写 | [k2-fsa / Icefall Zipformer WenetSpeech small](https://huggingface.co/k2-fsa/icefall-asr-zipformer-wenetspeech-small/tree/fce700ecd587c46c5609bd77638f11dca2dcd16f)，编码器、解码器、连接器与词表 | Apache-2.0。使用上游导出的模型文件。 |
| 照片识字 | PaddlePaddle PP-OCRv6 [tiny_det](https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_det_onnx/tree/2ba1506c0380b8f0b03dd142459aac66d4421f6c)、[small_rec](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/tree/b8f84f0b80c529de40b4fbb3544b84fa7233a513) | Apache-2.0。更改文件名，保留权重；识别字典从配置按原序提取。 |
| 普通话读音 | [Unicode 17.0.0 Unihan](https://www.unicode.org/Public/17.0.0/ucd/) 中的 kMandarin 子集 | Unicode License v3。仅用转写词表内汉字的首个读音。 |
| 另行选装的本机生成模型 | [Qwen / Qwen3-0.6B](https://huggingface.co/Qwen/Qwen3-0.6B) 和 [Unsloth 的 Q4_K_M 文件](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/blob/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf) | 两个发布页均标注 Apache-2.0。量化文件由 Unsloth 提供，396,705,472 字节，修订见配套说明。 |

转写、识字、读音提取的修改说明，以及 Mediabunny 源码获取地址见 [NOTICE.txt](../studio/public/models/perception/NOTICE.txt)。核对上游修订时请同时核对权重、词表、配置和对应说明。脚本中的文件大小只用于发现版本变动，不是来源证明。

## 字体和阅读器

- **Liberation Sans**：使用 [官方 2.1.5 发布包](https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5) 内四款未修改的 TTF 及 [同包 OFL-1.1](../tools/licenses/liberation/LICENSE_LIBERATION)。[阅读器资源插件](../tools/reader/assets.ts) 用它们替换 pdfjs-dist 6.5.438 默认附带的 Liberation 1.07.4 和旧许可。不要只替换许可文件；构建检查会逐项比对四个文件及许可原文。
- **界面字体**：[Noto Sans SC](https://github.com/google/fonts/blob/main/ofl/notosanssc/OFL.txt) 保留内嵌的 Adobe 版权和保留名称 Source，同时保留 Fontsource 的许可；Manrope 使用随 Fontsource 版本提供的声明。两者适用 [SIL OFL 1.1](https://openfontlicense.org/open-font-license-official-text/)。
- **KaTeX**：数学排版代码按 MIT 提供；数学字体按 OFL-1.1 提供。[字体声明](../tools/licenses/KaTeX-OFL-notices.txt) 来自所用 KaTeX 0.19.1 的 TTF 名称表第 13 项，按字体家族保留原始版权和保留名称。
- **PDF.js、PPTX 和图表**：保留 CMap、ICC、Foxit 字体、各图像解码器及绑定的原声明。PPTX 渲染器包含 MTX 解码器；原包 `THIRD_PARTY_NOTICES.md` 指向 [1.4.2 对应源码](https://github.com/ChristopherVR/mtx-decompressor/tree/v1.4.2) 并说明 MPL-2.0。随包保留 ECMA-376 几何来源清单、版权说明及 Apache ECharts 的 NOTICE 和 D3 许可。

## 推理、音频和归档组件

- [ONNX Runtime Web 1.23.2](https://github.com/microsoft/onnxruntime/tree/v1.23.2) 使用 MIT 许可。清单完整保留 Microsoft 的英文 ThirdPartyNotices。Mediabunny 1.66.8 采用 [MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/)，对应源码在 [上游发布归档](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) 的 `package/src/`。
- [Wllama 4.1.0](https://github.com/ngxson/wllama/tree/4.1.0) 和兼容构建使用 [llama.cpp 08c00f2](https://github.com/ggml-org/llama.cpp/tree/08c00f2becc85024ef5cb4d705e402bf9a65b0a0)。[许可目录](../tools/licenses/llama.cpp) 收录该修订的 LICENSE、JSON for Modern C++、cpp-httplib、Wuffs、xxHash、rotate-bits，以及 miniaudio、subprocess.h 文件内的授权原文。另保留构建所用 [Emscripten 4.0.20](https://github.com/emscripten-core/emscripten/blob/4.0.20/LICENSE) 和 [Dawn](https://github.com/google/dawn/blob/v20260317.182325/LICENSE) 的声明。
- JSZip 采用其 MIT 选项。保留 Vite 汇编中的双许可原文，补入浏览器包内的 pako、zlib、lie、immediate、setimmediate 和 zip.js 流式压缩声明。

升级上述组件时，应先核对新版本的版权、许可、NOTICE、源码获取地址和字体名称，再更新对应的原文与构建检查。特别是修改了 MPL 覆盖的文件后，应向接收者提供对应修改版源码和获取方式，不能继续仅指向未修改的上游。
