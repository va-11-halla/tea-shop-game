# 数据契约：原始 CSV 表

> ⚠️ **部分过期（2026-12-02）**：本文的 `drinks.csv` / `plate_count` / `stove_count` 等字段是旧命名，现行表为 `dishes.csv` 与 `level` 系列字段。**权威定义以策划案 `design/gdd/08_配置表设计与数据校验.md` 为准**，本文待随 `parse.ts` 一并重整。
>
> 平台相关（V1.1 / V1.2）：本期新增 `platforms.csv`，四行写满、含 `phase` 列，`steam` 行 `phase=P2` 只登记不启用。定义见 `design/gdd/10_多平台适配与横版布局.md` 第 9 节与 5.8 节。

本文档定义策划维护的 CSV 表结构。字段变更必须同时更新这里、`assets/scripts/domain/config/parse.ts` 和 `validate.ts`。

## 数值来源

结构对齐原始资料 `docs/04`、`data/tables/{foods,dishes,levels_full}.csv`，**数值按原始表复刻**。
主题映射：盘子 → 杯子，菜品 → 饮品，食材 → 奶茶原料（Stove → stove 冲泡台、Fryer → fryer 打冰台、Boiler → boiler 煮制台）。

## 文件位置

| 文件 | 用途 |
|---|---|
| `ingredients.csv` | 原料（含切配产物与杯子） |
| `drinks.csv` | 饮品配方与定价 |
| `levels.csv` | 关卡、工位数量与订单序列 |
| `art_map.csv` | 资源 id → 美术文件路径 |
| `i18n_zh_cn.csv` | 中文文案 |
| `platforms.csv` | 平台配置（**V1.1 新增，本期只启用 P0 两行**） |

生成物：`assets/resources/configs/generated/game-config.json`，由 `npm run export:data` 生成，不要手改。

## 通用规则

- 编码 UTF-8，允许 BOM；行尾 LF 或 CRLF 均可。
- 第一行为表头，列名必须与下文一致，不允许重复。
- 列表字段使用竖线 `|` 分隔，例如 `ing_boba|ing_tea_black`。顺序有意义，允许重复。
- 布尔字段只允许 `true` / `false`。
- 留空表示「无」，仅限 `prepared_result` 等明确允许为空的字段。

## ingredients.csv

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | 字符串，唯一 | 原料 id |
| `name_key` | 字符串 | 必须存在于 `i18n_zh_cn.csv` |
| `category` | 字符串 | base / foam / topping / fruit / plate 等，仅用于展示 |
| `station` | `stove` / `fryer` / `boiler` / `none` | 需烹饪时的工位 |
| `requires_cooking` | 布尔 | 是否需进工位。**只有为 true 才进工位**，`station` 字段不能单独作为依据 |
| `cook_seconds` | 数字 ≥ 0 | 加工时长；需烹饪时必须大于 0 |
| `prep_step` | `none` / `chop` | 是否需切配 |
| `prep_seconds` | 数字 | 切配时长；`chop` 时必须大于 0，否则为 0 |
| `prepared_result` | 原料 id 或留空 | `chop` 时必填，不能指向自身 |

## drinks.csv

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | 字符串，唯一 | 饮品 id |
| `name_key` | 字符串 | 必须存在于 `i18n_zh_cn.csv` |
| `sequence` | 原料 id 列表 | 有序配方；每个 id 必须存在，且不能是需要先切配的原料（应改用产物） |
| `min_price` | 整数 ≥ 0 | 奖励下限，不大于 `max_price` |
| `max_price` | 整数 | 奖励上限 |
| `patience_seconds` | 数字 > 0 | 耐心时长（原始表 50–86） |
| `grace_seconds` | 数字 ≥ 0 | 耐心耗尽后的宽限期（原始表恒为 8） |

## levels.csv

| 列 | 类型 | 说明 |
|---|---|---|
| `number` | 整数，唯一 | 关卡序号 |
| `name_key` | 字符串 | 必须存在于 `i18n_zh_cn.csv` |
| `chapter` | 整数 | 章节编号（原始表当前皆为 1） |
| `target_money` | 整数 > 0 | 过关目标金额 |
| `plate_count` | 整数 ≥ 1 | 杯子总数，限量供应，脏杯需清洗 |
| `stove_count` | 整数 0–3 | 冲泡台数量 |
| `fryer_count` | 整数 0–3 | 打冰台数量 |
| `boiler_count` | 整数 0–3 | 煮制台数量 |
| `first_order_delay_s` | 数字 ≥ 0 | 第 1 张订单前的等待（原始表恒为 0.2） |
| `initial_order_delay_s` | 数字 ≥ 0 | 第 2 张订单前的等待 |
| `order_spawn_gap_s` | 数字 > 0 | 第 3 张及之后的间隔（原始表只有 1.5 / 2.0 两档） |
| `roster_size` | 整数 ≥ 1 | 同屏订单上限。原作 `_rosterSize` 的具体值未证实，当前取 3 |
| `menu` | 饮品 id 列表 | 有序订单序列，不能为空；菜单需要的工位数量必须大于 0 |

## platforms.csv（V1.1 新增，本期只启用 P0）

**四行必须写满**，`phase` 决定本构建是否加载该行；P2 行字段填齐但允许不实现。

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `wxs` / `dys` / `h5` / `steam` | 平台唯一标识 |
| `phase` | `P0` / `P1` / `P2` | 期次。构建注入的平台必须与本列一致，其余行不加载 |
| `orientation` | `portrait` / `landscape` | 布局分支 |
| `base_width` / `base_height` | 整数 | 基准画布，1080×1920 或 1920×1080 |
| `safe_width` / `safe_height` | 整数 | 安全框 L1，≤ 基准画布且比例一致 |
| `art_variant` | `base` / `landscape` / `hd` | 图集变体，必须存在于 `art_map.variant` 取值集合 |
| `input_profile` | `touch` / `pointer` / `kbm` | 输入档位 |
| `monetization` | `ads` / `premium` / `none` | `premium` 不得引用任何 `powerup.ad.*` key |
| `lang_set` | `zh_cn` / `full` | 语言集 |

不单独存 `enabled`，由 `phase` 派生——多一个开关就多一处可能与 `phase` 不一致的状态。

## 校验入口

- `npm run validate:data`：解析并检查全部规则，有错误则退出码为 1。
- `npm run export:data`：校验通过后才写出 JSON。
- 运行时 `assertValidConfig` 会再校验一次。

## 已知未确认项

- 奖励按耐心比例线性插值属于**设计假设**，原作计算式不可见（docs/00 §4.2）。
- 满带（本实现为杯子全占）判负的宽限时长未证实，配置项为 `deadlockGraceSeconds`，默认 0 即立即判负。
- 同屏订单上限 `roster_size` 取证不足，当前统一填 3。
