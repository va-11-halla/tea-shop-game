# 国风甜品店 · 策划案与使用说明

本目录是 `teacooking_project` 的策划案主目录：10 份系统策划案（网页 + 飞书双载体）、1 份总览索引、1 份更新后的技能副本。

基线：commit `c601b28`（2026-12-02）。所有规则与数值以当前代码和 `assets/resources/configs/raw/*.csv` 为准。

**平台范围**：微信小游戏、抖音小游戏（竖屏 9:16）、海外 H5、Steam（横屏 16:9）。玩法不分叉，适配规则集中在 10 号文档。

**分期口径（V1.2）**：四端不同版本交付。P0 本期只做竖屏两端；P1 下一期做海外 H5（横版布局在此落地）；**P2 的 Steam 只冻结规范、不排研发排期**——文档中凡标 `P2` 的条目一律「本期不实现」，不计工时与包体预算。分期边界与「现在必须遵守」的七项约束见 10 号文档 5.8 节。

---

## 一、目录结构

```
design/gdd/
  00_策划案总览与索引.md / .html
  01_核心玩法循环与传送带.md / .html
  02_四工作台与两圈火候.md / .html
  03_订单生成与顾客耐心.md / .html
  04_容器投递与订单绑定.md / .html
  05_失败判定与复活.md / .html
  06_局内道具与结算流程.md / .html
  07_新手教程与引导.md / .html
  08_配置表设计与数据校验.md / .html
  09_国风甜品美术与音效资源需求.md / .html
  10_多平台适配与横版布局.md / .html
  README.md                      ← 本文件
  _skill/
    casual-game-design-doc/      ← 更新后的技能完整副本（含飞书规范与脚本）
    使用说明.md                   ← 技能调用速查
  _sync/                         ← 双端同步器
    sync.py                      ← 一键盘：md → 网页 + 飞书
    config.json                  ← 文档登记表（md ↔ 飞书 token）
    state.json                   ← 上次同步的内容指纹
    自动化说明.md                 ← 原理、换机接入、定时任务配置
```

- `.md` 是唯一内容源，网页与飞书都从它生成。
- `.html` 是阅读/评审载体，双击即可打开，无外部依赖。
- 飞书文档在云空间文件夹「国风甜品店·策划案（TC）」：<https://acn7nfbqqo7f.feishu.cn/drive/folder/Hqqift2c1lNHeQdHSOVc5rhUned>

---

## 二、文档与飞书链接

| 序号 | 本地文档 | 飞书云文档 |
|---|---|---|
| 00 | 策划案总览与索引 | <https://acn7nfbqqo7f.feishu.cn/docx/GAURdQwQuogVwcxA4k1cDBpsnPc> |
| 01 | 核心玩法循环与传送带 | <https://acn7nfbqqo7f.feishu.cn/docx/NlZVdVRhio9AgfxfqtfcXJOAn8d> |
| 02 | 四工作台与两圈火候 | <https://acn7nfbqqo7f.feishu.cn/docx/SX0jdP5CKo5AKFx0bkBc5Dvwndg> |
| 03 | 订单生成与顾客耐心 | <https://acn7nfbqqo7f.feishu.cn/docx/TwdpdSbrmoDGEjxFLcrcW7jhnFg> |
| 04 | 容器投递与订单绑定 | <https://acn7nfbqqo7f.feishu.cn/docx/PqwfdgLl9oZYS1xaUdWc8IYXned> |
| 05 | 失败判定与复活 | <https://acn7nfbqqo7f.feishu.cn/docx/PGTkdNxkYo3Vf3xMSklcZ9mhnmc> |
| 06 | 局内道具与结算流程 | <https://acn7nfbqqo7f.feishu.cn/docx/TloGdQ8BaoFppFxQppzceebEnJM> |
| 07 | 新手教程与引导 | <https://acn7nfbqqo7f.feishu.cn/docx/CUIqdd5w1oSdlIxpyRgcXHplnsc> |
| 08 | 配置表设计与数据校验 | <https://acn7nfbqqo7f.feishu.cn/docx/EdfUdvyRtooiSrxaSvOcPR6Bnjb> |
| 09 | 国风甜品美术与音效资源需求 | <https://acn7nfbqqo7f.feishu.cn/docx/VSXudGPWAoKkLqxe75Kc5MtenGc> |
| 10 | 多平台适配与横版布局 | <https://acn7nfbqqo7f.feishu.cn/docx/PN5TdHnmNolyBHxb6kdcn7dAnVg> |

---

## 三、改一份文档的标准流程

```bash
cd D:/games/teacooking_project

# 1) 只改 md（唯一手写的地方）
#    迭代时：变更记录追加一行，正文改动用 !!黄底!! 标注，删除用 ~~删除线~~

# 2) 同步：网页 + 飞书一起更新，只推改动过的那几份
python design/gdd/_sync/sync.py

# 3) 只看会改什么、不落盘
python design/gdd/_sync/sync.py --check
```

同步器会自动渲染同名 HTML、生成飞书 XML、覆盖推送，并回查标题/表格/画板数量是否对得上。**不要手工改网页或飞书正文**，也不要再用 `docs +create` 手工建文档——新文档登记方式见 `_sync/自动化说明.md` 第 6 节。

自动同步：WorkBuddy 每 6 小时兜底跑一次（最长 6 小时收敛）；飞书正文若被人工编辑过，同步器默认跳过并告警，不会覆盖。换主机怎么接见 `_sync/自动化说明.md` 第 5 节。

---

## 四、技能怎么调用

技能已更新，新增「飞书云文档」链路。两种调用方式：

1. **全局技能**（推荐）：技能已装在
   `C:/Users/admin/.workbuddy/skills/casual-game-design-doc/`
   对话里直接说「按 casual-game-design-doc 写一份 xxx 策划案，并同步到飞书」即可。
2. **项目内副本**：本目录 `_skill/casual-game-design-doc/`，随仓库走，换机器/给同事时不用另装。调用时把该目录作为技能路径，或把 `_skill` 下的目录复制回 `~/.workbuddy/skills/`。

技能包含：

| 文件 | 作用 |
|---|---|
| `SKILL.md` | 主流程（含新增第 4.5 步：同步飞书） |
| `references/structure.md` | 章节骨架、表格列名、档位规则 |
| `references/writing-style.md` | 行文用词规范 |
| `references/feishu-format.md` | 飞书落点、元素映射、列宽、验收、FAQ |
| `assets/template.md` | 可填充骨架 |
| `scripts/render_html.py` | Markdown → 单文件网页 |
| `scripts/md_to_lark_xml.py` | Markdown → 飞书 DocxXML |

速查见 `_skill/使用说明.md`。

---

## 五、这套文档的口径

- **档位**：01、02、09、10 为完整档；03～06、08 为标准档；07 为轻量档；00 为索引，不走 12 章。
- **方案分组**：本轮不做线上 AB。每个「方案分组」表里的「底板」= 当前实现，「目标版本」= 本轮补完的表现或规则，「备选方案」= 待验证调优；实验 ID 未申请的一律写 `—`，不编造。
- **数值**：全部来自代码常量或 CSV；建议值明确标「建议值」或进「待确认项」。
- **迭代标注**：首版不标注；从 V1.1 起用 `!!...!!` 标本版改动，`~~...~~` 标删除，变更记录同步追加。
- **不同步项**：本 README 是使用说明，不上飞书；上飞书的只有 00～09。

---

## 六、当前最需要确认的 5 件事

1. 第 3 关炸炉 / 蒸笼单味菜是否 +8 秒耐心（当前机器人仍错过 3 单）。
2. 复活定价是否改为「目标金额 × 14%」（现在固定 50 起，两关痛感不同）。
3. 容器是否要支持手动选单（现在只能绑定最急订单）。
4. 美术风格选「暖木青瓷」还是「宣纸淡彩」，先出 3 张风格板。
5. 教程是否在第 2 单补一条垃圾桶提示（关系堵带判负率）。
