# 数据契约：原始 CSV 表

本文档定义策划维护的 CSV 表结构。字段变更必须同时更新这里、`assets/scripts/domain/config/parse.ts` 和 `validate.ts`。

## 文件位置

| 文件 | 用途 |
|---|---|
| `assets/resources/configs/raw/ingredients.csv` | 食材（含预处理产物） |
| `assets/resources/configs/raw/drinks.csv` | 饮品配方与定价 |
| `assets/resources/configs/raw/levels.csv` | 关卡与订单序列 |
| `assets/resources/configs/raw/art_map.csv` | 资源 id → 美术文件路径 |
| `assets/resources/configs/raw/i18n_zh_cn.csv` | 中文文案 |

生成物：`assets/resources/configs/generated/game-config.json`，由 `npm run export:data` 生成，不要手改。

## 通用规则

- 编码 UTF-8，允许 BOM；行尾 LF 或 CRLF 均可。
- 第一行为表头，列名必须与下文一致，不允许重复。
- 列表字段使用竖线 `|` 分隔，例如 `base_black_tea|ice`。顺序有意义，允许重复。
- 布尔字段只允许 `true` / `false`。
- 留空表示「无」，仅限 `prepared_result`、`art_map.path` 等明确允许为空的字段。

## ingredients.csv

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | 字符串，唯一 | 食材 id，全库唯一 |
| `name_key` | 字符串 | 必须存在于 `i18n_zh_cn.csv` |
| `category` | 字符串 | 分类标签，仅用于展示与筛选 |
| `station` | `brew` / `boil` / `none` | 需要的工位；`requires_cooking=false` 时必须为 `none` |
| `requires_cooking` | 布尔 | 是否需要在工位加工 |
| `cook_seconds` | 数字 ≥ 0 | 工位加工时长；需要加工时必须大于 0 |
| `prep_step` | `none` / `chop` | 是否需要预处理（如切块） |
| `prep_seconds` | 数字 | `chop` 时必须大于 0，否则为 0 |
| `prepared_result` | 食材 id 或留空 | `chop` 时必填，不能指向自身 |

## drinks.csv

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | 字符串，唯一 | 饮品 id |
| `name_key` | 字符串 | 必须存在于 `i18n_zh_cn.csv` |
| `sequence` | 食材 id 列表 | 有序配方；每个 id 必须存在，且不能是需要先切配的原料（应改用产物） |
| `min_price` | 整数 ≥ 0 | 奖励下限，不大于 `max_price` |
| `max_price` | 整数 | 奖励上限 |
| `patience_seconds` | 数字 > 0 | 耐心时长 |
| `grace_seconds` | 数字 ≥ 0 | 耐心耗尽后的宽限期 |

## levels.csv

| 列 | 类型 | 说明 |
|---|---|---|
| `number` | 整数，唯一 | 关卡序号 |
| `name_key` | 字符串 | 必须存在于 `i18n_zh_cn.csv` |
| `target_money` | 整数 > 0 | 过关目标金额 |
| `brew_count` | 整数 0–3 | 冲泡工位数量 |
| `boil_count` | 整数 0–3 | 煮制工位数量 |
| `cup_count` | 整数 ≥ 1 | 杯子数量 |
| `first_order_delay_s` | 数字 ≥ 0 | 第 1 张订单前的等待 |
| `initial_order_delay_s` | 数字 ≥ 0 | 第 2 张订单前的等待 |
| `order_spawn_gap_s` | 数字 > 0 | 第 3 张及之后的间隔 |
| `menu` | 饮品 id 列表 | 有序订单序列，不能为空；菜单需要的工位数量必须大于 0 |

## art_map.csv

| 列 | 说明 |
|---|---|
| `key` | 资源 id，食材与饮品 id 必须都有映射 |
| `path` | 相对 `assets/` 的路径。文件缺失只产生警告，不阻断构建 |

## i18n_zh_cn.csv

| 列 | 说明 |
|---|---|
| `key` | 文案 key，唯一 |
| `zh_cn` | 中文文本 |

## 校验入口

- `npm run validate:data`：解析并检查全部规则，有错误则退出码为 1。
- `npm run export:data`：校验通过后才写出 JSON。
- 运行时 `assertValidConfig` 会再校验一次。
