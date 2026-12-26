# 本机录音转写与照片识字

在课件导入后转写，能让“计数 / 技术”这类同音词有上下文可用。录音、图片和课件文本在本机识别，不需要云端密钥。Windows 与 Android 客户端已包含识别模型；网页端首次使用要联网加载，也可提前[下载离线包](WEB.md)。识别产物是可核对的草稿。应保留原录音与照片，以便回听、对照和校正英文术语、公式及数字。

## 调用

[入口](../studio/src/perception/index.ts) 接受 `Blob` 或 `File`。三个函数均支持 `signal` 和 `onProgress(fraction, message?)`。进度范围 0–1；取消时拒绝并返回名为 `AbortError` 的异常；文件、设备或模型不可用时返回中文错误。

```ts
import { probeAudio, transcribe, recognizePhoto } from './perception/index.ts';

const { duration, peaks } = await probeAudio(audio, { signal });
const cues = await transcribe(audio, {
  signal,
  onProgress,
  hints: [
    ...lesson.terms.map(t => t.term),
    ...lesson.slides.map(s => s.title + ' ' + s.text),
  ],
});
const text = await recognizePhoto(photo, { signal });
```

- `duration` 和每条 `{start,end,text}` 里的时间均为相对录音起点的秒数。波形有 300 个等时段，每段取单声道绝对峰值，再按整段最大值映射到 0–100。静音区为 0。
- `hints` 可省略，按顺序最多取 60,000 个 UTF-16 代码单元，宜先给词条。转写按停顿或长度断行，不自动补标点。未识别出语音返回 `[]`。
- 照片识别返回按行排列的纯文本；未读出可信文字返回空字符串。上层决定是否更新已有内容，不宜用空结果覆盖人工校正。
- 一项任务占用一个独立 Worker，完成或取消后销毁。移动设备建议串行处理多份素材。

## 实现与边界

**波形和时间轴。** [音频读取器](../studio/src/perception/audio.ts) 用 Mediabunny 解析本地音轨，按包解码并关闭采样对象。通过实际包时间戳计算长度，能读取缺少时长头的 MediaRecorder WebM。支持的编码随设备而异；若流式解码器不可用，仅对不超过 10 分钟且不大于 32 MiB 的文件尝试 Web Audio 整段解码。超出时建议改用 PCM WAV 或 MP3。常规流式路径不要求先把整堂课展开成 PCM。

**普通话。** 混合声道后按秒重采样至 16 kHz；每次最多保留 16 秒待识别音频，在后半段寻找低能量切点。提取 25 ms 窗、10 ms 步长的 80 维 Mel 滤波器组特征，输入 [Icefall Zipformer](https://huggingface.co/k2-fsa/icefall-asr-zipformer-wenetspeech-small)。时间戳来自模型约 40 ms 的输出帧，每段前后留有少量回听余量，适合按段定位。

课件消歧只比较相邻两字：拼音对应、课件中没有歧义、两个发音位置的模型分数都支持时才换字。若首字改变，会用新上下文重算次字分数。多音字只使用 [Unihan](https://www.unicode.org/reports/tr38/) 的首个普通话读音。英文、方言、远场、噪声和多人重叠会影响效果。

**照片。** [PP-OCRv6 tiny](https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_det_onnx) 在最长边不超过 1152 像素的图上定位文字，从连通区域估计方向，再从原图裁切、转正，交给 [PP-OCRv6 small](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx) 逐行识别。按页面主方向合并同一行，超过 200 个候选框会要求分区裁剪。优先使用清晰、正向的横排文字照片。复杂表格、立体透视、潦草手写和数学公式需人工核对，结果不保留排版结构。

## 客户端打包

- 随包保留 `studio/public/models/perception/`（约 66.5 MB，包含[来源及授权](../studio/public/models/perception/NOTICE.txt)）和 `studio/public/ort/ort-wasm-simd-threaded.{mjs,wasm}`。模型只从页面的同源相对路径读取。无需预热，波形读取不加载权重。
- ONNX Runtime Web 1.23.2 使用单线程 WASM SIMD，不依赖 SharedArrayBuffer。Vite 使用 ES Worker，解析条件增加 `onnxruntime-web-use-extern-wasm`，避免重复打包运行时。升级时同时更新运行时文件、声明及许可证。
- 原生容器需提供本地安全源、模块 Worker、WebAssembly SIMD、OffscreenCanvas 2D、WebCodecs。脚本与模型同源，策略需允许 `worker-src 'self'`、`script-src 'self' 'wasm-unsafe-eval'` 和 `connect-src 'self'`；`.mjs` 以 JavaScript、`.wasm` 以 `application/wasm` 返回。不要直接从 `file://` 运行。

## 复现端到端测试

在 MindGap 根目录、已安装项目 npm 依赖且有 Chrome、Python Playwright 和中文字体的环境运行：

```powershell
py -X utf8 tools/perception/smoke.py --full
```

测试独立构建生产 Worker，在临时目录及回环端口运行，并阻止站外请求。无须摄像头、麦克风或任何个人录音。省略 `--full` 可跳过长波形、前置静音偏移、两种 MediaRecorder 编码检测。

本次 Windows Chrome 单线程实测：

| 输入 | 观察结果 |
| --- | --- |
| 75.377 秒内置中文合成录音，提供课件词语 | 9.31 秒得到 18 段；“聚合函数”“续借”“去重”识别正确，COUNT 被听成“抗” |
| 1440×810 倾斜黑板模拟 JPEG | 1.88 秒，正确读出“课堂笔记：聚合函数”、COUNT、课程号 12345，行序正确 |
| 90 分钟合成 PCM WAV | 读取时长为 5,400 秒，波形静音与有声区分界正确；这里测试波形而非整段转写 |
| 36 秒静音后接 12 秒语音 | 首段回听点在 35.86 秒 |
| Chrome 生成的 WebM/Opus、MP4/AAC | 均读出时长与首句“先看选课表” |

测试脚本在浏览器返回结果后，才在 Python 侧读取 `sample.js` 参考字幕。双方统一保留汉字、数字和大写英文字母（COUNT 计五个字符），按最少插入、删除和替换次数计算。该单份合成示例有 256 个参考字符、9 次编辑，字符错误率 3.52%。真实课堂准确率、Android 和桌面 WebView 耗时需在目标设备上单独测量。
