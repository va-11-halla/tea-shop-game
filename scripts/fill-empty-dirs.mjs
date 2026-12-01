// 为空目录写入 README.md，使 Git 能跟踪目录并说明用途。已有文件的目录会跳过。
import { existsSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const NOTES = {
  'assets/art/fonts': '中文字体文件（.ttf/.otf 及对应 .meta）。正式字体确定前使用系统字体。',
  'assets/art/sprites/customers': '顾客角色精灵图。占位阶段未提供，对应 design/art-spec/asset-inventory.csv 中的角色条目。',
  'assets/art/sprites/drinks': '饮品成品图。当前 3 张临时占位图已由 scripts/gen-placeholder-art.mjs 生成。',
  'assets/art/sprites/ingredients': '食材图。当前 7 张临时占位图已生成，路径与 art_map.csv 一致。',
  'assets/art/sprites/items': '道具与餐具精灵图（杯子、托盘等）。',
  'assets/art/sprites/stations': '工位精灵图（冲泡台、煮制台等）。',
  'assets/art/sprites/vfx': '精灵类特效帧（如蒸汽、光效）。',
  'assets/art/ui/atlas': '由 raw 切出的 UI 图集，Cocos 图集打包输出目录。',
  'assets/art/ui/raw': 'UI 原始设计稿（源文件，不直接进入构建）。',
  'assets/art/vfx': '特效源文件与导出资源。',
  'assets/audio/bgm': '背景音乐，待音频资源到位后放入。',
  'assets/audio/sfx': '音效文件，待音频资源到位后放入。',
  'assets/prefabs/items': '食材、杯子等道具预制体。待编辑器中创建。',
  'assets/prefabs/ui': 'HUD、订单卡、弹窗等 UI 预制体。待编辑器中创建。',
  'assets/prefabs/world': '工位、传送带等场景物件预制体。待编辑器中创建。',
  'assets/resources/i18n': '运行时文案目录。当前文案以 assets/resources/configs/raw/i18n_zh_cn.csv 为准。',
  'assets/scripts/app/flow': '流程编排（开始、关卡、结算等状态切换）。待实现。',
  'assets/scripts/app/scenes': '场景控制脚本（每个场景一个入口组件）。待实现。',
  'assets/scripts/core/ads': '广告接口的通用调用层，平台实现放在 infra/ads。待实现。',
  'assets/scripts/core/audio': '音效与音乐播放管理。待实现。',
  'assets/scripts/core/i18n': '文案读取与语言切换。待实现。',
  'assets/scripts/core/save': '存档序列化与版本迁移，底层存储通过 infra/storage 注入。待实现。',
  'assets/scripts/core/state': '全局游戏状态容器。待实现。',
  'assets/scripts/core/utils': '通用工具函数。仅在被两处以上复用时放入。',
  'assets/scripts/domain/ingredient': '食材状态与预处理（切块、加工）逻辑。待实现，禁止 import cc。',
  'assets/scripts/domain/lives': '生命与失败规则。待实现，禁止 import cc。',
  'assets/scripts/domain/plate': '杯子与托盘的内容物管理。待实现，禁止 import cc。',
  'assets/scripts/domain/progression': '关卡进度与星级计算。待实现，禁止 import cc。',
  'assets/scripts/domain/station': '工位占用与加工计时。待实现，禁止 import cc。',
  'assets/scripts/domain/tutorial': '新手引导步骤判定。待实现，禁止 import cc。',
  'assets/scripts/domain/wallet': '金币与奖励的增减规则。待实现，禁止 import cc。',
  'assets/scripts/infra/ads': '平台广告 SDK 的具体实现。待实现。',
  'assets/scripts/infra/analytics': '埋点上报实现。待实现。',
  'assets/scripts/infra/platform': '平台相关能力（微信小游戏、Web 等）的适配层。待实现。',
  'assets/scripts/infra/storage': '本地存储实现（localStorage、平台存储）。待实现。',
  'assets/scripts/presentation/anim': 'UI 与角色动画，使用独立 UI 时钟，不参与玩法计算。待实现。',
  'assets/scripts/presentation/hud': 'HUD 视图（金额、时间、订单栏）。待实现。',
  'assets/scripts/presentation/popups': '弹窗（结算、暂停、设置）。待实现。',
  'assets/scripts/presentation/views': '订单卡、食材篮等视图组件。待实现。',
  'assets/scripts/presentation/world': '工位与传送带的场景视图，订阅 core/events 中的事件。待实现。',
  'design/art-spec/generated-concepts': 'AI 生成的概念方向稿（场景、角色、食材饮品、UI 四张）。README.md 描述这些文件，但当前目录为空，需补回原图。',
  'design/audio-spec': '音频规范（音乐风格、音效清单、响度标准）。待撰写。',
  'design/gdd': '游戏设计文档（玩法、循环、数值）。待撰写。',
  'design/levels': '关卡设计说明（订单序列、目标金额、工位配置）。待撰写，数据以 levels.csv 为准。',
  'design/narrative': '剧情与文案设计。待撰写。',
  'design/systems': '系统设计（订单、配方、传送带、厨师任务）。待撰写，与 docs/architecture 对齐。',
  'docs/assets': '文档用图片（架构图、流程图）。',
  'docs/workflow': '美术、策划、程序的协作流程说明。待撰写。',
  'scripts': '项目辅助脚本（如占位美术生成、空目录补全）。',
  'tools/schema': '配置表 JSON Schema，供编辑器校验 CSV 导出结果。待实现。',
};

let written = 0;
for (const [rel, note] of Object.entries(NOTES)) {
  const dir = join(root, rel);
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).length > 0) continue;
  writeFileSync(join(dir, 'README.md'), `# ${rel.split('/').pop()}\n\n${note}\n`, 'utf8');
  written++;
}
console.log(`写入 ${written} 个 README.md，共 ${Object.keys(NOTES).length} 个目录`);
