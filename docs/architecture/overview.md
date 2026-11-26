# 架构说明

## 分层与依赖方向

```
app/            启动、场景装配          -> 可依赖 cc、core、domain、presentation
presentation/   视图、HUD、弹窗、动效   -> 可依赖 cc、core、domain
infra/          平台、存储、广告         -> 可依赖 cc、core；通过接口与 domain 解耦
core/           事件总线、时钟、配置加载 -> 不依赖 cc（配置加载的 Cocos 调用除外，见下）
domain/         纯玩法逻辑              -> 不依赖 cc，不依赖 presentation/app/infra
```

**硬规则**：`domain/` 中禁止 `import 'cc'`。违反后，玩法逻辑将无法用 `node --test` 直接验证。

## 玩法循环（domain 层）

| 模块 | 职责 |
|---|---|
| `config/` | CSV 行 → 强类型配置，并做引用与数值校验 |
| `level/levelRules.ts` | 订单按序生成（首单、次单、常规间隔）；胜负判定 |
| `order/order.ts` | 单张订单的耐心、宽限期、冻结与奖励插值 |
| `recipe/recipe.ts` | 按有序配方加入食材，顺序错误拒绝 |
| `conveyor/conveyor.ts` | 环形传送带的相位计算与取物吸附，不累积位移 |
| `chef/taskLadder.ts` | 厨师任务优先级仲裁 |

## 时间与事件

- `core/time/gameClock.ts`：玩法时钟，支持暂停，并限制单帧步长。UI 动画使用独立时钟，不参与玩法计算。
- `core/events/eventBus.ts`：domain 发出事件，presentation 订阅。订阅函数返回取消订阅的函数，避免销毁后残留监听。

## 配置数据流

```
assets/resources/configs/raw/*.csv
   │  npm run validate:data   （解析 + 校验，失败则退出）
   │  npm run export:data     （校验通过后写出）
   ▼
assets/resources/configs/generated/game-config.json
   │  运行时 resources.load + assertValidConfig（再次校验）
   ▼
Bootstrap.config  →  各场景读取
```

## 需要在 Cocos Creator 编辑器中完成的步骤

以下内容无法在命令行生成，需要在编辑器中创建或确认：

1. 用 Cocos Creator 3.8.x 打开本目录，编辑器会生成 `.meta` 文件和 `library/`。
2. 将 `.meta` 文件一并提交（它们保存资源 UUID）。
3. 创建启动场景 `assets/scenes/Boot.scene`，把 `Bootstrap` 组件挂在根节点上。
4. 将 `generated/game-config.json` 所在目录确认为 `resources` 的子路径，以便 `resources.load` 能找到它。
5. 在 `assets/prefabs/` 中创建 HUD、订单卡、食材篮等预制体，并在 `art_map.csv` 中记录对应的美术路径。

## 未验证的部分

- `app/`、`presentation/` 依赖 `cc`，`tsconfig.check.json` 未包含它们，当前类型检查覆盖不到。
- 本机未安装 Cocos Creator，编辑器中的场景、预制体和构建尚未验证。
- `domain/` 中的数值（耐心、奖励、传送带速度）是本项目的设计默认值，不是原作的已证实规则。
