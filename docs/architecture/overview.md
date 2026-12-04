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

**平台适配（V1.1，分期见 V1.2）**：`infra/` 按 `platforms.csv` 的一行装载形态、画布、倍率、输入、变现、语言。**domain / presentation 不允许直接判断平台 id**，只允许读被注入的布局描述与 `source` 参数。本期只启用 `wxs` / `dys`（P0）；`h5` 为 P1；`steam` 行在配置里登记但 `phase=P2`、不加载，本期不写任何 Steam 分支。规则见 `design/gdd/10_多平台适配与横版布局.md` 5.8 节。

## 玩法循环（domain 层）

一次开局由 `domain/level/levelSession.ts` 的 `LevelSession` 统一驱动：

| 模块 | 职责 |
|---|---|
| `level/levelRules.ts` | 订单按序生成（首单、次单、常规间隔）；胜负判定，失败只有两种 |
| `level/levelSession.ts` | 一局：订单、超时、传送带、工作区的取放与领取、出餐结算、胜负、道具、复活 |
| `level/rewardWheel.ts` | 结算倍率转盘（x2/x3/x5/x3/x2）与看广告翻倍 |
| `station/workstation.ts` | 四个工作台：1~2 个工作区、容器上台后才收料（`hasWorkingContainer` / `dishWaitingFor`）、料槽备料（`StockEntry` 记着为哪道甜品备的）、逐味下锅、两圈火候（`COOK_READY` / `COOK_BURN`）；`knockOf` / `processSeconds` / `stockFills` |
| `kitchen/fire.ts` | 工位火灾模型（概率触发、持续、灭火），默认关闭 |
| `kitchen/bin.ts` | 垃圾桶三档（免费 / 金币 / 广告） |
| `recipe/dishBuild.ts` | 按有序配方加入原料，顺序错误拒绝 |
| `order/order.ts` | 单张订单的耐心、宽限期、冻结、奖励插值、耐心分段与顾客表情 |
| `conveyor/conveyor.ts` | 环形传送带的相位、两个端口（投料口 0 / 出餐口 0.5）、接触窗口（14 格、0.07 圈/秒，比原作 0.09 放缓） |
| `conveyor/belt.ts` | `Conveyor`：占格、按端口放入 / 取出、`placeInZone` 按区域内放回（工作台交付用）、`placeAfter` 沿前进方向兜底；死锁计时器 |
| `powerup/powerUps.ts` | 道具（加时 / 加速 / 秘密菜谱）与库存 |
| `revive/playOn.ts` | 失败复活：价格递增、耐心恢复比例 |
| `tutorial/tutorial.ts` | 引导步骤、第一关教程文案 |
| `config/` | CSV 行 → 强类型配置，并做引用与数值校验 |
| `wallet/`、`progression/`、`ingredient/` | 钱包、关卡解锁、原料实例 |

## 一局的状态流转

```
LevelSession.tick(dt)
  1) 订单计时 → 超时移出并记为 missed
  2) 生成到期订单（menu 就是订单序列，逐条消耗）；在场订单压到 MAX_OPEN_ORDERS = 3 张，
     超时或交付腾出的位子当帧补下一张
  3) 传送带推进（加速道具生效时×倍率）
  4) 出餐口（相位 0.5）结算：玩家点回带子的成品 → 交付订单、加钱；
     成品对应的订单已错过时在这里作废，腾出带位
  5) 四个工作台推进：先走火候（并自动倒料槽的料），有空槽再接容器，最后收小料。
     取放都只认**存取区**（台相位 ±1 格）；**台上没放容器就一律不收小料**（`hasWorkingContainer`），
     料留在带上继续转，容器上台后转回来才被收下
  6) 卡死判定：带满且全是跟菜单无关的垃圾、也没有台在制（硬死锁，3 秒）；
     或带满且一整圈以上（32 秒）毫无进展（软死锁） → BeltDeadlock
  7) 菜单耗尽 + 无在途 + 未达标 → TargetMissed
  8) 收入 >= 目标 → win
```

失败原因只有 `TargetMissed` 与 `BeltDeadlock`。**局内没有「生命」**：原作的生命属于元游戏的体力系统。

玩家做这几件事：在底部台面投小料 / 放容器、**点台上的成品放回传送带**、**点焦掉的甜品清槽**、
**把带上任意一件东西拖到右下角垃圾桶松手丢掉**（`LevelSession.discardItem`，按物品本身定位）、点垃圾桶自动清一件。
投料只接受「本关菜单用得到它」的原料（含还没刷出来的订单），同一种料在带上最多压 2 份；容器不限量，只限制同一道甜品在途 2 份。
投料口/出餐口之外，每张台只跟带子上挨着自己的那 2 格（存取区）打交道：容器和小料要转进这一段才会被收。
容器在投出时就读取当前待提交的订单并绑定这道甜品，在带上只负责走到**做这道菜的那张台**：进工作区后料槽里备好的料会立刻倒进去，
之后转到同一张台的小料直接下锅。每加一味料把火候从 50 往回退一段（按该料工序时长），
料齐且火候回到 50 就显示 √；继续不领会红到 100 变焦，焦掉的必须点一下才能腾出槽位。
成品点回带子时落在**这张台自己的存取区**里（`placeInZone` 限死 ±1 格），再转到上方出餐口才结算 ——
不能落进出餐口那一格，否则点了就等于直接提交。出餐卡上画出容器与按顺序的几味小料，已备好 / 已下锅的那一味会亮成绿色。
失败后可花金币复活（价格逐次递增）：错过的订单被排回订单槽、耐心按比例恢复，传送带与工作台清空。没有可找回的订单时不扣款。胜利进入结算，含倍率转盘。

## 时间与事件

- `core/time/gameClock.ts`：玩法时钟，支持暂停，并限制单帧步长。
- `core/events/eventBus.ts`：domain 发出事件，presentation 订阅；订阅函数返回取消订阅的函数。
- 表现层直接按帧读取 `LevelSession` 状态绘制，不反向修改玩法状态。

## 配置数据流

```
assets/resources/configs/raw/*.csv
   │  npm run validate:data   （解析 + 校验，失败则退出）
   │  npm run export:data     （校验通过后写出）
   ▼
assets/resources/configs/generated/game-config.json
   │  运行时 resources.load + assertValidConfig（再次校验）
   ▼
Bootstrap.services.config  →  MainScene → LevelSession
```

## 表现层与场景

- 两个场景共用同一套节点骨架：`Bootstrap`（根）、`Canvas`（World / Hud / Popups / WorldView）、`MainCamera`（挂 `MainScene`）。
  - `Main.scene`：原型，`WorldView.formalArt = false`，正交方形环 + 全代码色块；
  - `MainFormal.scene`：正式，`formalArt = true`，等距菱形环 + 背景/传送带美术图。
  两者挂同一个组件类，差别只有这一个开关，玩法与命中判定完全共用。
- `WorldView` 负责方形传送带（两个端口标注）、带上的小料与容器、垃圾桶、飘字、提示与点击分发；订单卡由 `OrderCards` 绘制，底部**台面**与道具按钮由 `PantryBar` 绘制，弹窗基座为 `popups/ModalPanel`。
- 底部台面是一整行：左侧两个固定容器槽（碗 / 碟），右侧是当前分类页的小料；上方是分类页签（底料 / 小料 / 果料 / 浇头）。
  每页列出该分类下的全部原始原料，本关菜单用不到的置灰。
  单页最多 5 个槽（`PANTRY.maxSlots`）：槽再密就只剩 72px 宽，图标和工序文字都得缩号、手指也点不准，
  所以超过 5 项的**分类拆成多页**（小料 9 项 → `小料 1/2` 5 个 + `小料 2/2` 4 个）。
  分组与拆页规则在 `world/pantryPages.ts`（纯函数，有单测），页签宽度随页数自适应（`layout.tabWidth`）。
  **页签只要这一页有槽位就一定翻过去**（本关用不到的料是「置灰但仍看得到」的，只补一句提示）；
  当前页只做范围收敛（`resolvePantryIndex`），不会因为「这一页没有可用料」把玩家弹回别的页 ——
  那样表现就是页签点不动，拆页后尤其明显。
- 几何与命中判断集中在 `world/layout.ts`（原型 / HUD）与 `world/isoScene.ts`（正式场景），纯 TS，可用 `node --test` 验证；美术图由 `art/ArtLibrary` 按 `art_map.csv` 加载，缺失时回退到代码绘制。
- `layout.ts` 有一个模块级模式开关 `setLayoutMode('proto' | 'iso')`，只改「相位 → 屏幕坐标」这一层映射：
  - `proto`：`beltPoint` 返回正交方环坐标，工作台收在环内侧四角；
  - `iso`：正式场景直接用图 1 当整张底图（`bg_wall.jpg` 是 1080×1920 的完整场景，传送带和四台料理台都已烘焙在内）；
    物品 / 端口 / 存取区沿 `world/beltScene.ts` 的 28 条格线中点插值（`isoScene.beltPoint`）走，
    工作区中心与料槽锚点从图 1 逐台实测（`ISO_STATIONS`）。「本关不用」只体现在火候环/料槽状态上，
    不再重画或压暗台子美术。
  切换时 `applyLayoutMode()` 重算 `STATION_BOX` / `STATION_SLOT` / `STATION_STOCK` / `STATION_LAYOUT` / `PORT_POINTS`
  这些派生常量；组件读的是 `export let` 的活绑定，所以不需要各自重算。
  `STATION_BOX` 现在只在 `proto` 模式和「料理台美术没加载出来」时兜底用。
- **正式场景的遮挡关系已经烘焙在图 1 里**：运行时只叠玩法层（分隔线、物品、端口、存取区、火候环），
  不再拆传送带贴图、也不再按图层摆料理台。
- **分隔线是图 1 自己的 28 条格线**：`world/beltScene.ts` 把图 2（`isolated_belt_lines_only.png`）
  的 28 条线用**四点单应**映射到 1080×1920 场景（对应点取两边玻璃带的左/右/上/下极值点），
  运行时分隔线按「格线相位 + 皮带时钟」整体移动；物品的中点轨迹也用同一张表插值，
  所以分隔线和物品都与带面严格贴合。玩法侧仍是 14 个槽位，分隔线是视觉网格（28 格）。
- **换机型不做世界缩放**：底图与玩法层都在 1080×1920 设计空间里，`fitHeight` 下窄屏左右对称裁切；
  `setViewport` 只更新标注避让用的可视半宽。
- 正式场景只加载一张底图（`art/scene/bg_wall`，1080×1920），走 `resources.load` 而不是 `art_map.csv`：
  它是场景图，不属于内容图。四张料理台的 PNG 仍保留作图 2 的拆层素材（当前不参与运行时绘制）。
- 版式自查：`npx tsx tools/dev/preview-iso.ts [秒] [可视宽度]` 用真几何生成预览页 ——
  底图是图 1 的 1:1 场景，上面叠火候环占位、端口与带上的物品。
  成品图：`scene-iso-belt-preview.png` / `scene-iso-slots-preview.png`（带 28 条分隔线、端口、物品的玩法层）、
  `scene-iso-scene-preview.png`（干净的场景图）、`scene-iso-multi-device.png`（16:9 / 19.5:9 / 21:9 / 极窄）。

- 文案统一通过 `presentation/i18n/ui.ts` 按 `ui.*` key 取值；音效由 `audio/Sfx` 按事件名播放，素材缺失时静默。
- `Workstations` 在等距场景里只画玩法层：四台设备已经在底图里，PNG 素材（图 2 拆出的
  双灶台 / 蒸笼 / 双案板备料台 / 炸炉）只在「本关不用」时叠一层半透明暗色。
  每个工作区是一圈两段火候环（内圈 0→50 绿转橙、外圈 50→100 橙转红），圆心显示
  `已加/共几味`、`√` 或「焦」；环心就是图 1 量出来的炉口 / 案板 / 油面中心。
  原型模式仍回退到旧的面板画法。
- `Hud` 显示收入、目标、容器提示与倒计时。

## 与原作框架的差异

- **自动化改由四个工作台承担**，原作是「厨师在带子内侧跑」。这一改动去掉了左右两个端口（出餐 / 取料），
  只留下投料口与出餐口，也让「什么时候投什么料」成为唯一的操作维度。
- 容器不限量、无清洗；容器分碗 / 碟两种并与甜品绑定。
- 甜品按 `dishes.csv` 的 `station` 固定在一张台做完，不再跨台。
- 「满带死锁」分两层：带满且带上没有一件能被接收、台上也没有活 → 3 秒判负；带满且一整圈（32 秒）毫无进展 → 判负。
- 已实现：垃圾桶（免费直丢）、道具（加时 / 加速）、复活（找回错过的订单）、顾客表情、结算倍率转盘、冰箱门转场、教程提示。
- 未实现：火灾 / 过火 / 烧焦接入、垃圾桶付费档、道具库存、正式美术与音频素材、体力与广告的真实接入。

## 需要在 Cocos Creator 编辑器中完成的步骤

1. 用 Cocos Creator 3.8.x 打开本目录，编辑器会生成 `.meta` 文件与 `library/`。
2. 将 `.meta` 文件一并提交（它们保存资源 UUID）。
3. 新增脚本后触发一次资源刷新，让编辑器注册组件。
