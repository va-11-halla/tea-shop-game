# 工具链与技能：检查 / 下载 / 安装 / 使用

这份文档是**换主机时的自举手册**。整套环境约定装在 **D 盘**，仓库本身可以放在任意盘。

换机器后的标准动作只有三步：

```bash
git clone <repo> && cd teacooking_project
npm ci                                  # 项目依赖
node scripts/check-toolchain.mjs        # 体检，按缺项补装
```

体检脚本会逐项告诉你「缺什么、怎么补」，本文是它的详细展开版。

---

## 1. 依赖全景

| 层 | 组件 | 版本 | 装在哪 | 缺了会怎样 |
|---|---|---|---|---|
| 必须 | Node.js | ≥ 22 | 任意盘 | 一切 npm 脚本、单元测试都跑不了 |
| 必须 | Cocos Creator | **3.8.8** | 任意盘 | 打不开场景、跑不了 MCP |
| 必须 | cocos-mcp-server 扩展 | 1.5.4 | 随仓库提交 | 只能手点编辑器，AI 无法操作工程 |
| 必须 | npm 依赖 | 见 lock | `<repo>/node_modules` | `npm run check` 失败 |
| 强烈建议 | gamedev 技能库 | 79 技能 + router | `D:\gamedev\tools\awesome-gamedev-agent-skills` | 写代码没有引擎/类型/发布领域知识 |
| 可选 | Godot 4.7.2 | stable | `D:\gamedev\engines\Godot` | 只做 Cocos 时不需要 |
| 可选 | ComfyUI + SD1.5 | 0.47 / fp16 | `D:\gamedev\assets-ai\ComfyUI` | 占位美术够用时不需要 |
| 可选 | butler / steamcmd | 15.32 / 最新 | `D:\gamedev\tools` | 上线发布时才需要 |
| 可选 | aria2 / uv | 1.37 / 0.13 | `D:\gamedev\tools` | 下载与 Python 环境管理，装了省事 |

> 引擎版本钉死在 **3.8.8**：`package.json` 里 `creator.version` 与 `@cocos/creator-types` 都是 3.8.8，装 3.9 或 4.x 会打不开工程。

---

## 2. 必装项

### 2.1 Node.js 22

```powershell
# 官方
winget install OpenJS.NodeJS.LTS
# 或国内镜像下载 https://npmmirror.com/mirrors/node/v22.22.2/node-v22.22.2-x64.msi
node -v   # 需 v22.x 或更高
```

Cocos 自带的 Node 版本可能偏低，**以系统 Node 为准**，构建脚本要用到 `--import tsx`。

### 2.2 项目依赖

```powershell
cd <repo>
npm ci                 # 有 package-lock.json，必须用 ci 而不是 install，保证依赖一致
npm run check          # 数据校验 + 类型检查 + 测试，全绿才算环境就绪
```

`npm run check` 实际串联四项：

| 命令 | 作用 |
|---|---|
| `npm run validate:data` | 校验 `assets/resources/configs/raw/*.csv` 的引用完整性 |
| `npm run typecheck` | 纯逻辑层（`domain/` `core/` `infra/`）类型检查 |
| `npm run typecheck:view` | 表现层（`presentation/` `app/`）类型检查，依赖 `types/cc.d.ts` 垫片 |
| `npm test` | `node --test` 跑单元与集成测试 |

> **`puppeteer-core` 不在 package.json 里**。仓库中的 `.probe*.mjs` 是联调探针，需要时单独装：`npm i -D puppeteer-core`，并让它复用本机 Chrome（见 5.2）。

### 2.3 Cocos Creator 3.8.8 + MCP

1. 装 **Cocos Dashboard** → 在 Dashboard 里安装 Creator **3.8.8**。
   下载：https://www.cocos.com/creator-download

2. 用 Creator 打开本仓库（`项目 → 打开其他项目`，选仓库根目录）。
   首次打开会生成 `library/` `temp/`（已在 `.gitignore` 中），耗时几分钟。

3. MCP 扩展**已随仓库提交**在 `extensions/cocos-mcp-server`（v1.5.4），不需要再装。
   打开工程后，在菜单 `扩展 → cocos-mcp-server` 里启动服务，它会监听
   `http://127.0.0.1:3000/mcp`（HTTP + SSE）。

4. 客户端一侧需要登记这个地址。WorkBuddy 的配置文件：

   `C:\Users\<你>\.workbuddy\mcp.json`

   ```json
   {
     "mcpServers": {
       "cocos-creator": { "type": "http", "url": "http://127.0.0.1:3000/mcp" }
     }
   }
   ```

   改完不重启就生效；如果是别的 MCP 客户端（Claude Desktop、Cursor 等），按各自格式加同样的 url。

5. 验证是否通了：

   ```powershell
   curl -s -m 5 -o NUL -w "%{http_code}" http://127.0.0.1:3000/mcp
   # 返回 400/405 也算通（说明在监听），连不上才是没起来
   ```

   仓库里两个探针可以直接用：

   ```powershell
   node .mcp-probe.mjs            # 握手 + 工具清单 + 一次真实调用
   node .mcp-probe.mjs --scene    # 再把主场景打开
   node .mcp-call.mjs --list      # 列出全部 50 个工具
   node .mcp-call.mjs --schema scene_scene_hierarchy   # 看某个工具怎么传参
   node .mcp-call.mjs scene_scene_hierarchy '{"includeComponents":false}'
   ```

   健康时 `.mcp-probe.mjs` 应输出 `cocos-mcp-server v1.5.4 / 50 个工具`，
   且 `assetAdvanced_asset_system` 返回 `{"success":true,...}`。

> 编辑器没开、或 MCP 面板里没点启动时，3000 端口不会监听。这是最常见的「AI 说连不上 Cocos」的原因。

#### 命令行启动编辑器（WorkBuddy 里必读）

直接 `CocosCreator.exe --project ...` 会报 `bad option: --project`，`--version` 还会打印
`v20.15.1`——因为 WorkBuddy 客户端往子进程注入了 `ELECTRON_RUN_AS_NODE=1`，
导致 Cocos 的 Electron 壳退化成了纯 Node 解释器。

启动前必须清掉它（只影响当前命令，不改系统变量）：

```powershell
# Git Bash
env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS "D:/ai project/Engines/CocosCreator/3.8.8/CocosCreator.exe" --project "D:\games\teacooking_project"
```

#### GPU 崩溃时加软件渲染参数

远程桌面、显示器热插拔、或核显驱动异常时，编辑器启动会刷屏
`GPU process exited unexpectedly: exit_code=5` 然后 `FATAL: GPU process isn't usable. Goodbye.`。

两步处理：

```powershell
# 1. 清 GPU 缓存（重命名而非删除，可回滚）
#    C:\Users\<你>\AppData\Roaming\CocosCreator 下：
#    GPUCache / Cache / Code Cache / DawnGraphiteCache / DawnWebGPUCache → 各加 .bak 后缀

# 2. 带软件渲染参数启动
env -u ELECTRON_RUN_AS_NODE "CocosCreator.exe" --project "D:\games\teacooking_project" `
  --use-angle=swiftshader --enable-unsafe-swiftshader --disable-gpu-sandbox
```

软渲染下编辑器可用，只是慢、FPS 低。GPU 环境恢复后去掉这三个参数即可。

#### 命令行构建

```powershell
# 必须先关掉已开的编辑器！两个实例同时跑会 GPU 冲突 + 抢 temp/logs/project.log（EPERM）
taskkill /F /IM CocosCreator.exe

env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS "CocosCreator.exe" `
  --project "D:\games\teacooking_project" `
  --build "platform=web-mobile;debug=true;startScene=0f620895-3935-4638-97b2-1c827d1eb447" `
  --use-angle=swiftshader --enable-unsafe-swiftshader --disable-gpu-sandbox
```

- `startScene` 填场景 uuid（`MainFormal.scene` = `0f620895-3935-4638-97b2-1c827d1eb447`）。
  不填则用构建配置里的默认值。
- 日志出现 `build Task (web-mobile) Finished in (26 s)` 即成功，
  即使进程退出码非 0（Electron 收尾时常见）。
- `debug=true` 会被校验成字符串告警、回退默认值，无害。
- 产物校验：`build/web-mobile/src/settings.json` 的 `launch.launchScene` 应等于目标场景。

> **MCP 的 `project_project_manage` 不能真正构建**：`action:"run"` 和 `action:"build"`
> 都只是把编辑器里的面板打开，不会执行。真正的构建只能走上面这条命令行，
> 或者在编辑器 UI 里手动点。

#### 场景打不开？先等资源库导入

刚启动的编辑器 asset-db 还在扫描，此时调
`scene_scene_management {action:"open"}` 会返回 `{"success":false,"error":"Scene not found"}`。
等 10–30 秒重试即可，文件本身没问题（`git status` 能看到场景在）。

---

## 3. 技能库（79 技能 + router）

### 它是什么

[awesome-gamedev-agent-skills](https://github.com/gamedev-skills/awesome-gamedev-agent-skills) 是一套按引擎/题材/工作流切分的游戏开发技能包。装好之后，AI 在处理「写个 roguelike 房间生成」「Godot 导出模板报错」「Steam 上传」这类请求时会自动加载对应技能，而不是靠通用知识瞎猜。

结构：

```
awesome-gamedev-agent-skills/
├── router/          # 总调度，按引擎和任务类型路由
└── skills/
    ├── godot/       # godot-gdscript / godot-shaders / godot-physics ...
    ├── unity/       # unity-csharp-scripting / unity-tilemap-2d ...
    ├── unreal/      # unreal-blueprints / unreal-niagara ...
    ├── web-engines/ # phaser-core / pixijs-rendering / threejs-* ...
    ├── genres/      # roguelike / platformer / tower-defense / puzzle ...
    ├── disciplines/ # level-design / game-ai / game-feel / game-ui-ux ...
    └── workflows/   # prototype-fast / itchi-publish / steam-publish ...
```

### 安装

```powershell
# 1. 克隆（仓库约 30MB；国内拉不动就挂代理）
git clone https://github.com/gamedev-skills/awesome-gamedev-agent-skills.git `
  D:\gamedev\tools\awesome-gamedev-agent-skills

# 2. 链接到 WorkBuddy 技能目录
cd <repo>
powershell -ExecutionPolicy Bypass -File scripts\link-skills.ps1
```

`link-skills.ps1` 做的事：遍历源仓库里所有 `SKILL.md`，为每个技能目录在
`%USERPROFILE%\.workbuddy\skills\` 下建一个**目录联接（junction）**，共 79 个，
外加把 `router/` 挂成 `gamedev-router`。

用链接而不是复制，是为了 `git pull` 更新源仓库后技能立刻同步，不用重新部署。

常用参数：

```powershell
# 只看会做什么，不实际创建
... link-skills.ps1 -WhatIf

# 源仓库换位置
... link-skills.ps1 -SkillSource E:\skills\awesome-gamedev-agent-skills

# 重建（删除旧链接，不动源文件）
... link-skills.ps1 -Force
```

注意事项：

- junction **不需要管理员权限**，但源和目标都要在 NTFS 卷上。
- 目标位置已存在**真实目录**时脚本不覆盖，只报冲突，需要你手动确认。
- 装完要**重开一次会话**，宿主才会重新扫描 skills 目录。
- 卸载：删 `%USERPROFILE%\.workbuddy\skills` 下的链接即可，源仓库不受影响。

### 怎么用

不需要手动「加载」。向 AI 提需求时，`gamedev-router` 会先识别引擎（Godot / Unity / Unreal / Phaser / Cocos…）和任务类型，再挑最小技能集读进来。

也可以显式点名，例如「用 roguelike 技能设计房间生成」「参考 steam-publish 写上传脚本」。

---

## 4. 可选工具链（D:\gamedev）

这一层是「一个人做独立游戏」的周边环境，**只做这个 Cocos 项目可以不装**。要装就按下面的顺序来，全部落 D 盘。

### 4.1 Godot 4.7.2

```powershell
# 引擎本体
# https://github.com/godotengine/godot/releases/download/4.7.2-stable/Godot_v4.7.2-stable_win64.exe.zip
# 解压到 D:\gamedev\engines\Godot\4.7.2

# 导出模板（约 2GB，导出 Windows/Web 才需要）
# https://github.com/godotengine/godot/releases/download/4.7.2-stable/Godot_v4.7.2-stable_export_templates.tpz
# .tpz 就是 zip，解压后把 templates/ 里的内容放到：
#   D:\gamedev\engines\Godot\export_templates\4.7.2.stable
```

Godot 只在 `%APPDATA%\Godot\export_templates` 下找模板，所以要做一次目录联接：

```powershell
mklink /J "%APPDATA%\Godot\export_templates\4.7.2.stable" `
  "D:\gamedev\engines\Godot\export_templates\4.7.2.stable"
```

没做这步，导出时一定报 `No export template found`。

验证：

```powershell
godot --version
godot --headless --path D:\gamedev\projects\godot-starter --import
```

> 下载慢是常态：境外源单线程约 200KB/s，用 aria2 多线程可到 5MB/s。
> `aria2c -x16 -s16 -k1M -d D:\gamedev\downloads <url>`
> 注意**同一文件不要并发开两个 aria2**，会写坏包。

### 4.2 ComfyUI（AI 出图）

本机只有核显，跑的是 **CPU 版 torch**，速度参考：512×512 / 20 步 ≈ 10.8 分钟，384×384 / 6 步 ≈ 2.5 分钟。只适合出概念稿和占位图。

```powershell
# 1. 克隆
git clone https://github.com/comfyanonymous/ComfyUI.git D:\gamedev\assets-ai\ComfyUI
cd D:\gamedev\assets-ai\ComfyUI

# 2. 用 uv 建 Python 3.12 环境（不要用系统 Python）
uv venv --python 3.12
uv pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
uv pip install -r requirements.txt

# 3. 管理器和模板（可选但建议）
git clone https://github.com/ltdrdata/ComfyUI-Manager.git custom_nodes/ComfyUI-Manager

# 4. 模型（约 2.1GB）
#    https://huggingface.co/Comfy-Org/stable-diffusion-v1-5-archive/resolve/main/v1-5-pruned-emaonly-fp16.safetensors
#    国内换 https://hf-mirror.com/ 同路径
#    放到 models\checkpoints\
```

启动：双击 `D:\gamedev\启动ComfyUI.bat`，或

```powershell
.venv\Scripts\python.exe main.py --listen 127.0.0.1 --port 8188
```

然后浏览器开 http://127.0.0.1:8188 。

> PyPI 用清华镜像快得多：`uv pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple`
> `comfyui-workflow-templates-media-assets-*` 这类包清华镜像可能缺，缺了就单独下 wheel 再
> `uv pip install --no-deps <wheel>`。

### 4.3 发布：butler / steamcmd

```powershell
# itch.io butler（单文件，约 15MB）
# https://broth.itch.zone/butler/windows-amd64/LATEST/archive/default
# 解压到 D:\gamedev\tools\butler\windows-amd64
butler login
butler push <构建目录> <用户名>/<游戏名>:html5 --userversion 0.1.0

# Steam
# https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip
# 解压到 D:\gamedev\tools\steamcmd，首次运行会自更新
steamcmd +login <账号> +run_app_build ..\scripts\app_build_<appid>.vdf +quit
```

### 4.4 aria2 / uv

```powershell
# aria2 1.37（下载加速）
# https://github.com/aria2/aria2/releases → aria2-1.37.0-win-64bit-build1.zip
# 解压到 D:\gamedev\tools\aria2\aria2-1.37.0-win-64bit-build1

# uv（Python 环境与包管理，比 pip 快一个量级）
# https://github.com/astral-sh/uv/releases → uv-x86_64-pc-windows-msvc.zip
# 解压到 D:\gamedev\tools\uv

# uv 官方脚本会在 %USERPROFILE%\bin 生成 shim，把它改成指向 D 盘这份：
#   C:\Users\<你>\bin\uv.cmd 内容改为： "D:\gamedev\tools\uv\uv.exe" %*
```

### 4.5 把工具加进 PATH

```powershell
$paths = @(
  'D:\gamedev\engines\Godot\4.7.2',
  'D:\gamedev\tools\uv',
  'D:\gamedev\tools\butler\windows-amd64',
  'D:\gamedev\tools\steamcmd',
  'D:\gamedev\tools\aria2\aria2-1.37.0-win-64bit-build1'
)
$cur = [Environment]::GetEnvironmentVariable('Path','User')
foreach ($p in $paths) {
  if ($cur -notlike "*$p*") { $cur = "$cur;$p" }
}
[Environment]::SetEnvironmentVariable('Path', $cur, 'User')
```

**写完必须重开终端**才生效。没生效时体检脚本会报 `PATH 未包含`，但工具本身是能用的（直接写全路径即可）。

---

## 5. 验证

### 5.1 体检脚本

```powershell
node scripts/check-toolchain.mjs            # 人类可读
node scripts/check-toolchain.mjs --json     # 给脚本吃
node scripts/check-toolchain.mjs --strict   # 有 WARN 也返回非 0，适合 CI
```

输出分五组：项目自身 / 编辑器与 MCP / 本地工具链 / 技能库 / PATH 登记。
每项三态：

| 标记 | 含义 | 处理 |
|---|---|---|
| `OK` | 就绪 | —— |
| `WARN` | 可选组件缺失，或已装但当前终端未生效 | 按提示补，不影响开发 |
| `FAIL` | 必装项缺失 | 不解决就跑不起来 |

路径都能用环境变量覆盖，方便装在别处的主机：

```powershell
$env:GAMEDEV_ROOT     = 'E:\gamedev'      # 工具链根目录，默认 D:\gamedev
$env:COCOS_CREATOR    = 'C:\...\CocosCreator.exe'
$env:WORKBUDDY_HOME   = 'C:\Users\x\.workbuddy'
```

### 5.2 运行时联通性

编辑器开着、MCP 起着的时候，可以真跑一遍验证游戏能起来：

```powershell
# 1. 让 Creator 打开主场景（通过 MCP）
#    工具：scene_scene_management { action: "open", scenePath: "db://assets/scenes/Main.scene" }

# 2. 预览地址
#    http://127.0.0.1:7456

# 3. 用无头 Chrome 截图验证（需要 npm i -D puppeteer-core）
node .probe.mjs
```

无头 Chrome 需要这几个参数，否则 WebGL 起不来：

```
--enable-unsafe-swiftshader --use-angle=swiftshader --no-sandbox
```

> **抓像素恒为 0 是正常的**：WebGL canvas 的 `preserveDrawingBuffer=false`，
> `toDataURL` 拿不到内容。判断画面有没有渲染，用**截图文件体积**（几十 KB 说明有内容，几 KB 说明是白屏）。

---

## 6. 日常命令速查

```powershell
# 项目
npm run check              # 全量校验（改完代码必跑）
npm run validate:data      # 只校验 CSV
npm run export:data        # CSV → generated/game-config.json
npm test                   # 只跑测试

# 游戏
#   打开 Cocos Creator → 打开本仓库 → 双击 assets/scenes/Main.scene → 预览

# 技能库更新
cd D:\gamedev\tools\awesome-gamedev-agent-skills; git pull
# junction 指过去，pull 完立即生效，不用重跑 link-skills.ps1

# Godot（如果用了）
godot -e --path D:\gamedev\projects\godot-starter

# ComfyUI
D:\gamedev\启动ComfyUI.bat
```

---

## 7. 故障排查

| 症状 | 原因 | 处理 |
|---|---|---|
| 启动刷屏 `GPU process exited unexpectedly` + `GPU process isn't usable` | GPU 缓存损坏 / 远程桌面 / 核显驱动异常 | 清 `AppData\Roaming\CocosCreator` 下各 `*Cache`，加 `--use-angle=swiftshader --enable-unsafe-swiftshader --disable-gpu-sandbox` |
| `CocosCreator.exe` 报 `bad option: --project` | `ELECTRON_RUN_AS_NODE=1` 被注入（WorkBuddy 子进程常见） | `env -u ELECTRON_RUN_AS_NODE ...` 启动；`--version` 若返回 `v20.x` 就是这个原因 |
| MCP 报 `EADDRINUSE 3000` | 已有一个编辑器实例在跑 | 关掉多余实例，或改扩展设置里的端口 |
| `temp/logs/project.log` EPERM | 两个实例抢同一项目的日志 | 同上，确保只有一个实例打开本项目 |
| 打开场景返回 `Scene not found` | asset-db 还在首次导入 | 等 10–30 秒重试，不是文件丢了 |
| MCP 的 build/run 没反应 | 该工具只打开面板，不执行 | 用命令行 `--build`，或手动点 UI |
| `npm run check` 报 tsx 找不到 | 没装依赖或 node_modules 是旧主机的 | `npm ci` |
| `typecheck:view` 报找不到 `cc` 模块 | `types/cc.d.ts` 垫片丢失 | `git status` 确认该文件在，`git checkout -- types/` |
| Creator 打开工程报「版本不匹配」 | 装的不是 3.8.8 | Dashboard 里换 3.8.8，或改 `package.json` 的 `creator.version`（不推荐） |
| MCP 连不上 3000 | 编辑器没开 / 扩展没启动 / 端口被占 | 看 `netstat -ano \| findstr 3000`；在扩展面板点启动 |
| MCP 工具调用超时 | 编辑器在编译或导入资源 | 等 `library/` 导入完成再试 |
| 场景打开是空的 `scene-2d` | 默认打开了新建场景 | MCP 用 `scene_scene_management` 打开 `db://assets/scenes/Main.scene` |
| Godot 导出报 `No export template found` | 模板没挂到 `%APPDATA%` | 见 4.1 的 `mklink /J` |
| 技能不生效 | 没建链接 / 建了没重开会话 | `node scripts/check-toolchain.mjs` 看「技能已挂载」项 |
| 技能目录里出现问号或打不开 | junction 指向的源被删了 | 重新 clone 源仓库，再跑 `link-skills.ps1 -Force` |
| PowerShell 跑脚本报一堆语法错 | 文件是 UTF-8 无 BOM，5.1 按 GBK 读了 | 用 PowerShell 7，或把脚本另存为 UTF-8 with BOM |
| 下载 2GB 文件总失败 | 单线程 + 断线 | 用 aria2 多线程续传，别并发两个进程写同一文件 |

---

## 附录 A：目录约定

```
D:\gamedev\
├── engines\Godot\4.7.2\                 godot.exe / godot_console.exe
├── engines\Godot\export_templates\      4.7.2.stable（35 文件）
├── tools\
│   ├── awesome-gamedev-agent-skills\    79 技能 + router（技能库本体）
│   ├── uv\  aria2\  butler\  steamcmd\
│   └── python\                          uv 托管的 CPython 3.12
├── assets-ai\ComfyUI\                   .venv + models\checkpoints\SD1.5
├── projects\godot-starter\  phaser-starter\
├── templates\github-actions\
├── downloads\                           安装包缓存（可删）
└── 启动ComfyUI.bat
```

仓库内与本工具链相关的文件：

```
scripts/check-toolchain.mjs   环境体检
scripts/link-skills.ps1       技能挂载
scripts/gen-placeholder-art.mjs  占位图生成
extensions/cocos-mcp-server/  MCP 扩展（随仓库提交，勿删）
.github/workflows/ci.yml      推 GitHub 自动跑 npm run check
.mcp-probe.mjs                MCP 连通性探针（握手 / 工具清单 / 打开场景）
.mcp-call.mjs                 MCP 通用调用器（命令行直接操作编辑器）
.mcp.py                       早期探针，保留备用
```

## 附录 B：一句话核对清单

换主机后照着打勾：

- [ ] `node -v` ≥ 22
- [ ] `npm ci` 成功
- [ ] `npm run check` 全绿
- [ ] Cocos Creator 3.8.8 能打开本工程
- [ ] `extensions/cocos-mcp-server` 在，扩展面板能启动
- [ ] `~/.workbuddy/mcp.json` 里有 `cocos-creator` → `http://127.0.0.1:3000/mcp`
- [ ] 技能库 clone 完，`link-skills.ps1` 报「新建 80」
- [ ] `node scripts/check-toolchain.mjs` 无 FAIL
- [ ] 重开终端后 `godot --version` / `uv --version` / `butler -V` 有输出（装了才需要）
