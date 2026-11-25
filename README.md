# 奶茶店游戏（Cocos Creator 3.8 + TypeScript）

奶茶店经营/时间管理休闲游戏。玩家通过食材与订单调度，完成饮品配方并在时限内满足顾客。

本项目的玩法结构参考了原研究资料中的系统划分，但**所有名称、数值、美术与文案均为奶茶主题的占位内容**，不包含原作的代码、资源或文本。

## 目录结构

```
assets/
  scripts/
    domain/      纯逻辑（配置、订单、配方、传送带、厨师任务、关卡规则），不依赖引擎
    core/        跨模块基础设施（事件总线、玩法时钟、配置加载）
    app/         启动与场景装配（依赖 Cocos API）
    presentation/ 视图、HUD、弹窗、动效（依赖 Cocos API）
    infra/       平台、存储、广告、埋点等外部接口
  resources/
    configs/raw/        策划维护的 CSV（唯一数据来源）
    configs/generated/  由 CSV 导出的 JSON（不要手改）
    i18n/               文案（当前以 CSV 为准）
  art/           美术源文件与切图
  audio/         音效与音乐
  prefabs/       预制体
  scenes/        场景
design/          策划文档（玩法、关卡、美术规范、音频规范）
docs/            架构说明与数据契约
tools/           数据校验与导出工具
test/            单元测试与集成测试
```

`domain/` 不允许 import `cc`。这样玩法逻辑可以用 `node --test` 直接运行，不必进入编辑器。

## 环境要求

- Node.js 22 或更高版本
- Cocos Creator 3.8.x（用于打开场景、预制体与构建）

## 常用命令

```bash
npm install            # 安装依赖
npm run validate:data  # 校验 CSV 数据
npm run export:data    # 校验通过后导出 generated/game-config.json
npm run typecheck      # TypeScript 类型检查（tsconfig.check.json）
npm test               # 单元与集成测试
npm run check          # 以上全部
```

## 数据工作流

1. 策划在 `assets/resources/configs/raw/` 中编辑 CSV。
2. 运行 `npm run validate:data`，按报错修正。
3. 运行 `npm run export:data` 生成 JSON。
4. 提交 CSV 与生成的 JSON。

表结构见 `docs/data-contract/tables.md`。

## 美术替换

美术资源通过 `art_map.csv` 绑定到配置 id，代码不写死文件路径。替换素材时：

1. 保持 `art_map.csv` 中的 key 不变，只改 `path`。
2. 运行 `npm run validate:data`，缺失的文件会以警告形式列出。
3. 在编辑器中确认对应 `.meta` 文件随素材一起提交。

## 关于 `.meta` 文件

Cocos 的 `.meta` 文件保存资源 UUID。**必须与资源一起提交**，丢失会导致场景与预制体引用断裂。

## 版本与发布

- 引擎版本：Cocos Creator 3.8.x，`@cocos/creator-types` 固定为 3.8.8。
- 构建产物（`build/`、`library/`、`temp/`）已在 `.gitignore` 中排除。

## 当前进度

- [x] 数据契约与校验管线
- [x] 订单、配方、传送带、厨师任务仲裁的纯逻辑及测试
- [ ] 场景与预制体（需在 Cocos Creator 中创建）
- [ ] 视图层与输入绑定
- [ ] 美术与音频替换
