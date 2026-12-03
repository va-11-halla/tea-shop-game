# 飞书云文档排版规范（与网页版同源）

同一份策划案要同时产出**单文件网页**与**飞书云文档**时，内容必须完全一致，只有承载形式不同。本文件定义飞书侧的落点、映射、命令与验收，避免两边各写一份导致漂移。

---

## 一、前置与身份

| 项 | 要求 |
|---|---|
| CLI | `lark-cli`（随飞书连接器提供），必须 ≥ 1.0.100 |
| 身份 | 文档归用户所有，统一加 `--as user`；不要用 bot 创建后转权限 |
| 落点 | 用户云空间下的专用文件夹，先 `drive +create-folder` 拿 `folder_token`，再作为 `--parent-token` |
| 命名 | 飞书文档标题 = 本地 `.md` 的 `# 标题`，与文件名同序（`01_xxx`） |
| 目录 | 每次同步前确认目标文件夹，不要把测试稿留在正式文件夹 |

```bash
lark-cli auth status --as user            # 确认 userName 与 openId
lark-cli drive +create-folder --name "【TC】策划案" --as user
lark-cli docs +create --doc-format xml --content "@./01_xxx.xml" \
  --parent-token "<folder_token>" --as user
```

> 若账号有多个昵称/子账号，先用 `lark-cli contact +search-user --query "<昵称>" --as user` 核对 openId 与当前登录一致，再创建文档。

---

## 二、转换链路（唯一来源）

```
策划案.md
  ├─ render_html.py      → 策划案.html（阅读态、可分享、可打印）
  └─ md_to_lark_xml.py   → 策划案.xml → lark-cli docs +create → 飞书 docx
```

- **只维护 `.md`**。网页与飞书都由脚本生成，禁止手工改 HTML 或飞书正文后再回改另一边。
- `.xml` 是中间产物，可留在 `temp/` 或与 `.md` 同目录但不作为交付物。
- 已存在的飞书文档要整体重写时，用 `docs +update` 或删除后重建；不要逐段手改。

```bash
python "$SKILL/scripts/render_html.py" "01_xxx.md" "01_xxx.html"
python "$SKILL/scripts/md_to_lark_xml.py" "01_xxx.md" "01_xxx.xml"
```

---

## 三、逐元素映射

| Markdown | 网页版 | 飞书 XML | 备注 |
|---|---|---|---|
| `# 标题` | 28px 黑体标题 + 作者/日期 meta | `<title>` | 飞书标题即文档名 |
| `## 1.变更记录` | 22px 加粗、右侧目录项 | `<h1>1.变更记录</h1>` | **保留人工编号**，不用 `seq="auto"` |
| `### 3.1核心思路` | 17px 加粗 | `<h2>` | 编号同样保留 |
| `#### 三级` | 15px 加粗 | `<h3>` | 层级连续，不跳级 |
| `- 条目` / `· 条目` | 圆点列表 | `<ul><li>` 嵌套 | 子列表放父 `li` 内 |
| `1.` / `a.` / `i.` | 独立编号块 | `<p>` + 原编号 | 子级用全角空格缩进（`　　`），不用 `<ol>` 以免二次编号 |
| `> 说明` | 左对齐灰字 | `<blockquote>` | 图注 `> 图 4-1` 用居中灰字 `<p align="center">` |
| `---` | 细分割线 | `<hr/>` | 少用 |
| 表格 | 灰底表头、边框、自适应列宽 | `<table>` + `<colgroup>` | 列宽必须写**像素**，见第四节 |
| ` ```svg ` | 内嵌矢量图 | `<whiteboard type="svg">` | 飞书转成画板块，可缩放，不可编辑文字 |
| `**粗体**` | 600 字重 | `<b>` | — |
| `==红字==` | 红色加粗 | `<b><span text-color="red">` | 用于方案列、需强调的结论 |
| `!!黄底!!` | 黄色高亮 | `<span background-color="light-yellow">` | 历史版本改动 |
| `%%红底%%` | 浅红高亮 | `<span background-color="light-red">` | 本版改动 |
| `~~删除~~` | 删除线灰字 | `<del>` | 删除留痕 |
| `` `代码` `` | 灰底等宽 | `<span background-color="light-gray">` | 飞书无行内代码标签 |
| `NO CONTENTS...` | 红色加粗 + 红色上边框 | `<callout background-color="light-red" border-color="red">` + 红色居中加粗 | 收尾线必须保留 |
| 右侧悬浮目录 | 固定 TOC | 无 | 飞书用文档大纲（标题自动生成）替代，不额外写目录块 |

---

## 四、飞书专属排版规则

### 1. 标题与编号
- 章节编号写在标题文字里（`1.变更记录`、`3.1核心思路`），**不要**用 `seq="auto"`；否则网页与飞书的编号会不一致。
- 标题层级最多到 `<h3>`（对应 `####`）；再深说明该拆章。
- 顶点不要出现两个 `<title>`；`--title` 与正文 `<title>` 同时存在时以 `--title` 为准。

### 2. 表格列宽
- `<col width>` 只认**像素**，写百分比会被忽略，宽表会被挤成竖排。
- 总宽按 **820px** 分配，单列最小 **52px**；脚本已按列名权重（序号窄、说明宽）自动计算。
- 列数 ≥ 8 时，优先拆分表格或把「图示/完成录屏」这类空列合并说明，避免单列低于 52px。
- 表头统一 `background-color="light-gray"` 且文字加粗；正文单元格 `vertical-align="top"`。
- 单元格内多行用 `<br/>`；`◦` 子项前加两个全角空格模拟缩进。
- 不允许空单元格无内容：留 `<p></p>`，不要写 `&nbsp;`（会显示字面量）。

### 3. 颜色
- 只表达语义，不做装饰：红=风险/改动，黄=历史改动，绿=通过/正常，灰=次要。
- 表头不要整表铺色；彩色只用于单元格状态（如「焦」「通过」）。
- 深色文字为默认；不要给整段设置彩色文字。

### 4. 图与流程
- 流程图用 `svg` 围栏，脚本转 `<whiteboard type="svg">`；`viewBox` 宽 880 左右，字号 12～13px。
- 每个 SVG 的 `marker id` 必须唯一（`ah1`、`ah2`…），否则同页箭头会串。
- 飞书画板内文字不可被搜索；图下必须补一行图注与正文说明，保证信息不依赖图。
- 图片用 `<img path="@./xx.png"/>`，路径相对当前工作目录；不要用本地绝对路径。

### 5. 收尾与提示
- `NO CONTENTS BELOW THIS AREA` 一律转红色 callout，放在正文最后，不添加其他内容。
- 待确认项写在收尾线之前，编号用 `·`，不进入正式章节。
- 强提醒用 callout（`light-red` / `light-yellow`），不要用整段红字。

### 6. 与网页版的已知差异（交付时告知需求方）
| 网页版 | 飞书版 |
|---|---|
| 浅灰底 + 白色纸张卡片 | 无纸张容器，白底正文 |
| 右侧悬浮目录、滚动高亮 | 文档大纲 |
| 表格列宽按比例自适应 | 固定像素列宽，窄屏横向滚动 |
| SVG 内联、文字可选中 | 画板块、文字不可选 |
| 打印样式 | 导出 PDF |

---

## 五、命令清单

```bash
# 1) 生成两种载体
python "$SKILL/scripts/render_html.py" "01_xxx.md" "01_xxx.html"
python "$SKILL/scripts/md_to_lark_xml.py" "01_xxx.md" "01_xxx.xml"

# 2) 建文件夹（只做一次）
lark-cli drive +create-folder --name "【TC】策划案" --as user

# 3) 建文档
lark-cli docs +create --doc-format xml --content "@./01_xxx.xml" \
  --parent-token "<folder_token>" --as user

# 4) 回查结构（标题/表格/列表/画板数量）
lark-cli docs +fetch --doc "<document_id>" --as user

# 5) 视觉抽查（导出 PDF 后看首页、宽表页、末页）
lark-cli drive +export --doc-type docx --token "<document_id>" \
  --file-extension pdf --output-dir "./temp" --file-name "check" --overwrite --as user
```

批量同步用循环，逐份检查返回的 `ok` 与 `warnings`；任何一份 `warnings` 非空都要打开确认是否降级。

---

## 六、验收

| 检查项 | 方法 | 合格标准 |
|---|---|---|
| 结构一致 | 比对本地 XML 与 `docs +fetch` 的 `<h1>`、`<h2>`、`<table>`、`<ul>`、`<whiteboard>` 数量 | 完全相等 |
| 内容一致 | 抽查背景、规则、打点三节文字 | 与 `.md` 逐字一致，无截断 |
| 表格可读 | 导出 PDF 看宽表页 | 无竖排文字、无超边界、列宽合理 |
| 收尾线 | 看末页 | 红色 callout 居中显示 |
| 图完整 | 看含图页 | 画板完整、文字不重叠、图注在下方 |
| 权限 | 打开链接 | 当前账号可编辑，文件夹内可见 |

---

## 七、常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 宽表文字竖排 | 用了百分比列宽 | 改像素，总宽 820，最小 52 |
| 表头没底色 | 属性拼写或用了不支持的色 | 用 `background-color="light-gray"` |
| 表头不加粗 | 飞书 th 默认常规 | `<th><p><b>…</b></p></th>` |
| 编号变成 1.1.1 | 用了 `seq="auto"` | 去掉，保留人工编号 |
| callout emoji 变成 💡 | 用了带变体选择符的 emoji（如 ⚠️） | 用单个基础 emoji（🚫 / 📌 / 💡） |
| 画板空白 | SVG 非法或 `marker id` 重复 | 先本地 XML 解析校验，再重建 |
| `&nbsp;` 显示成字面量 | 飞书不解析 HTML 实体 | 空单元格用 `<p></p>` |
| 创建成功但看不到 | 建到了别的文件夹/身份 | 核对 `--parent-token` 与 `--as user` |
| `+fetch` 看不到颜色/列宽 | fetch 会归一化样式 | 以导出的 PDF 为准，不要据 fetch 判断样式 |

---

## 八、同步策略

- **首版**：全部新建，标题与本地同名同序。
- **迭代**：优先在飞书原文档上 `docs +update` 做整体替换，保留链接与评论；或删除重建后回填链接。
- **版本**：每次迭代在变更记录追加一行，正文改动用 `!!`/`%%` 标注，网页与飞书同时生效。
- **留档**：导出一份 PDF 存入 `design/gdd/_archive/`，文件名带版本号。
