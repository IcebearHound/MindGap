# 一节课，两种工具

在独立记录设备上打开「试用记录.html」，**先演练一轮**。正式试用时，同学只使用分配到的学习工具，不接触判据。每轮导出一次，继续时只打开最新的一份记录。操作和报告口径见[试用方案](../../docs/PROTOCOL.md)。

## 本地制作

在 `MindGap` 中安装锁定的项目依赖，准备好 Python 3.10+、Node 和[演示材料](../demo/README.md)后运行：

```powershell
node node_modules/typescript/bin/tsc -p tools/field/tsconfig.json
node --test tests/field-record.test.mts
py -B -X utf8 tools/field/kit.py
```

最后一步读取目录中同名的 MD、WAV、SRT。另写到仓库根目录的 `release/课堂试用/版本号/` 并生成 `release/MindGap-版本号-课堂试用.zip`。仅收录说明、两个单文件 HTML 和三份原材料。不要用真实试用记录演示或测试。不会搜索或打包试用数据，也不改动客户端构建或 Pages。

用已安装 Playwright 的 Python 在隔离 Chrome 验收，按版本替换路径：

```powershell
$v = (Get-Content package.json -Raw | ConvertFrom-Json).version
py -B -X utf8 tests/field_record_smoke.py "../release/课堂试用/$v/试用记录.html" --output ../.work/field/record
py -B -X utf8 tools/field/reader/smoke.py "../release/课堂试用/$v/同材阅读器.html" --output ../.work/field/reader
```

只迭代记录页时，`node tools/field/build.mjs ../.work/field/试用记录.html` 可单独生成。访问[同材阅读器](reader/README.md)时须把该文件放在同一目录。观察页脚本和许可用 Vite 单独生成并内嵌；记录经结构校验后从 JSON 恢复，按原始时间和首答重新计算。测试使用虚拟时钟与合成填写，只检查操作，不提供学生成绩。
