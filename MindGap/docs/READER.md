# 课件原页与文字

想核对老师写的公式，先看原页；想找某句话，查提取的文本。两者用同一页码定位。点原页上的短标题、词语或课程包内带下划线的术语，或拖选整段文字，即可把片段交给知隙查关联。PPTX 原生图表还可点数据点，例如点柱形图中的「复测」会带出对应数值。

- 手机：双指以手势中心缩放，放大后单指平移；点右下角的「还原」回到整页。原始比例下单指滚动阅读区。
- 桌面：双击页面空白处，或按住 Ctrl 滚动鼠标滚轮。放大后拖动空白处平移。页面获得焦点时，按 `+` 或 `-` 调整比例，按 `0` 或 Esc 还原。

## 选哪种课件

| 文件 | 原页与索引 |
| --- | --- |
| PPTX | 按演示文稿目录排序，保留图片页与隐藏页。用母版、版式、文字、图片、图形和图表等内容静态绘制。文本索引还会读取表格、可用的图表缓存、SmartArt 数据和演讲者备注。 |
| PDF | 按实际页码绘制，叠加可选择的文字层。页面标题从开头几行较大的文字中选取。多栏、公式及特殊字体的提取顺序可能与排版不同。 |
| LectureLens v1 (`.lens`) | 按课程包中的资料顺序合并页码，保留每份资料自己的页码和来源。按需打开对应 PDF；缺少阅读稿时显示包内文本并标注来源。 |
| TXT、MD、Markdown | 以换页符、单独一行的 `---` 或一、二级标题切页。支持 UTF-8、带字节序标记的 UTF-16 和 GB18030。以纯文本展示，不执行 HTML。 |

旧版 `.ppt` 请先另存为 PPTX 或 PDF。精确版面、特殊字体、复杂动画和嵌入对象宜由授课方导出带字体的 PDF，分步演示可按步骤分别导出。图片型 PPTX 和扫描 PDF 即使没有可提取文字也能逐页查看；图片上的字需要另行识别。可使用带 OCR 的课程包，或将关键图交给[照片识字](PERCEPTION.md)。

**课程包里的两种页码。** 例如第一份资料有 12 页，第二份资料的第 1 页就在知隙的第 13 页，程序索引为 12。`book.json` 的 `passages` 按原始行号替换校对过的段落，兼容连字修复和空白页的 OCR；`indexes.json` 中的人工标题优先。点击位置仍按原 PDF 和 `hits` 的万分比坐标计算，不会因为文字合并而漂移。词条使用 `name` 和 `meaning`。只读取课程索引、校正和阅读稿，不迁移学习进度、练习记录或个人笔记。

## 接入

[模块入口](../studio/src/reader/index.ts) 的 `readCourse` 返回 `{title, slides, terms}`。每个页面含 `title`、`text` 和 `source`，词条含 `term`、`definition`。`onProgress` 报告 0–1 的进度；用 `AbortController.abort()` 可取消并收到 `AbortError`。

```tsx
import { readCourse, PageView } from './reader';

const course = await readCourse(file, { signal, onProgress });
const slide = course.slides[page];

<PageView file={file} page={page} onText={openAssociation} onError={showReaderError} />
```

- `page` 是从 0 开始的全局索引。翻页复用同一个 `File` 实例；从本地库恢复附件后，按附件标识重建一次带原文件名的 `File`。阅读器宽度为父元素的 100%，高度由原稿比例决定。父级网格或弹性列设 `min-width: 0`，外层负责滚动、翻页和原页/文本切换。
- `onText` 收到用户选中的原文、命中的术语或图表数据。短标签尽量保留完整；正文点词依赖系统分词，精确范围以手动选择为准。`onError` 报告当前页加载失败，切换中取消的旧页不触发该回调。
- 索引导入成功与原页可绘制是两步。课程包在首次打开某份 PDF 时才核对文件校验码和实际页数。页数不符会提示重新导出，不会把下一份文档的同名页误当作原稿。

## 本地运行与打包

入口按文件类型延迟加载。`.lens` 在独立 Worker 解压并解析课程索引，主界面只保留页码、术语、文字和命中位置。PPTX 读取 ZIP 目录和必要的排版部件，按页展开媒体、构造形状和释放图表。PDF.js 在 Worker 内解析，界面为当前页绘制约 400 万像素以内的画布。快速翻页短暂复用同一文档，切换后取消旧绘制并释放资源。

[构建插件](../tools/reader/assets.ts) 供 Vite 开发服务器和客户端构建共同使用。必须保留 `reader/pdf/` 下的 `worker.js`、CMap、标准字体、ICC 与图像解码器，以及发布目录内的 `reader/pptx/` 授权文件、PDF.js 和字体等资产的许可文件。`@aiden0z/pptx-renderer` 的第三方声明包含 MTX 解码器源码地址及 MPL 许可。其余依赖随 Vite 的 `third-party.md` 分发。

- 用同源 HTTPS 或本机开发服务器加载，使用 ES Worker。脚本及 Worker 以 JavaScript 返回，WASM 使用 `application/wasm`。允许同源 Worker 和本地资源请求、内联样式、图片和字体的 `blob:`/`data:` 来源、WASM 执行；不需要 JavaScript `unsafe-eval` 或外网访问。
- 读取用户选择的文件字节，不执行 PDF 脚本、表单或链接操作。PPTX 外部关系、超链接和外部媒体在绘制前过滤。拒绝含外部声明的 XML、加密 ZIP 条目、重复路径和符号链接。读取的 ZIP 文件成员会核对 CRC，未访问的二进制文件不提前展开。
- 当前资源上限：单份 PDF 192 MiB；每课 5,000 页；纯文本 8 MiB；单页文字 50 万个 UTF-16 代码单元。PPTX 排版与字体合计 64 MiB，单个媒体 32 MiB、每页媒体合计 96 MiB。课程包的 `book.json` 和 `indexes.json` 各 96 MiB（解压后）。资源较大的课件宜按章节拆分。

## 复现检查

安装项目依赖、Python Playwright 和 Chrome 后，从 MindGap 目录运行：

```powershell
py tools/reader/check.py
```

[检查脚本](../tools/reader/check.py) 在工作区 `.work/reader/` 中生成合成课件，使用独立 Vite 构建、仅监听本机的临时服务器和与客户端一致的内容安全策略，不改应用 `dist`。桌面与触屏两种视口均检查倒序 PPTX、演讲者备注、图片页、图表点选、中文 PDF、无内嵌字形的 CJK 映射、跨文档课程包、纠错与热区、文本降级、取消、页数错配和损坏文件；另检查鼠标拖选、滚轮缩放和双指缩放。截图保存在同一目录。预期的损坏文件会在测试日志中出现读错提示，全部通过后输出 `Reader OK`。触屏视口用于验证页面交互，安装包还需在原生容器中验收。
