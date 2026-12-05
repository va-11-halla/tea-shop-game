#!/usr/bin/env node
/**
 * 工具链体检 —— 换主机后先跑这个，确认缺什么再按 TOOLCHAIN.md 补装。
 *
 *   node scripts/check-toolchain.mjs           人类可读表格
 *   node scripts/check-toolchain.mjs --json    机器可读
 *   node scripts/check-toolchain.mjs --strict  有 warn 也返回非 0
 *
 * 只依赖 Node 内置模块，不需要 npm install 也能跑。
 * 路径可用环境变量覆盖：GAMEDEV_ROOT / COCOS_CREATOR / WORKBUDDY_HOME
 */

import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = os.homedir();
const GAMEDEV = process.env.GAMEDEV_ROOT || 'D:\\gamedev';
const WB = process.env.WORKBUDDY_HOME || path.join(HOME, '.workbuddy');
const SKILLS_DIR = path.join(WB, 'skills');
const MCP_JSON = path.join(WB, 'mcp.json');
const MCP_URL = 'http://127.0.0.1:3000/mcp';

const ARGS = new Set(process.argv.slice(2));
const AS_JSON = ARGS.has('--json');
const STRICT = ARGS.has('--strict');

const results = [];
const groups = [];

function group(title) {
  groups.push(title);
  return title;
}

let current = '';
function g(title) {
  current = title;
  group(title);
}

/**
 * @param {string} name
 * @param {'ok'|'warn'|'fail'} status
 * @param {string} detail
 * @param {string} [fix]
 */
function add(name, status, detail, fix) {
  results.push({ group: current, name, status, detail, fix: fix || '' });
}

const exists = (p) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
};

const sizeMB = (p) => {
  try {
    return (fs.statSync(p).size / 1048576).toFixed(1);
  } catch {
    return '?';
  }
};

function dirCount(p, filter) {
  try {
    return fs.readdirSync(p, { withFileTypes: true }).filter((d) => (filter ? filter(d) : true)).length;
  } catch {
    return -1;
  }
}

function which(cmd) {
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path');
  const raw = key ? process.env[key] : '';
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of raw.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = path.join(dir, cmd + ext);
      if (exists(full)) return full;
    }
  }
  return null;
}

function firstExisting(cands) {
  return cands.find((p) => p && exists(p)) || null;
}

function tryExec(cmd, args, timeout = 8000) {
  try {
    // Windows 上 .cmd/.bat 必须经 shell 才能执行
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout,
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: process.platform === 'win32',
    }).trim();
  } catch {
    return null;
  }
}

/** 当前进程继承到的 PATH */
function livePath() {
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path');
  return key ? process.env[key] : '';
}

function expandEnv(s) {
  return s.replace(/%([^%]+)%/g, (all, name) => process.env[name] ?? all);
}

const samePath = (a, b) =>
  path.resolve(expandEnv(a || '.')).replace(/[\\/]+$/, '').toLowerCase() ===
  path.resolve(b).replace(/[\\/]+$/, '').toLowerCase();

function probePort(host, port, timeout = 900) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeout);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
    sock.connect(port, host);
  });
}

// ─────────────────────────── 1. 项目自身 ───────────────────────────
g('项目自身');

{
  const major = Number(process.versions.node.split('.')[0]);
  add(
    'Node.js >= 22',
    major >= 22 ? 'ok' : 'fail',
    `v${process.versions.node}`,
    major >= 22 ? '' : '装 Node 22 LTS：https://nodejs.org/ 或用 nvm/fnm 切换',
  );
}

{
  const npmVer = tryExec(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--version']);
  add('npm', npmVer ? 'ok' : 'fail', npmVer ? `v${npmVer}` : '未找到', npmVer ? '' : '随 Node 一起安装');
}

{
  const tsx = path.join(ROOT, 'node_modules', 'tsx', 'package.json');
  const cnt = dirCount(path.join(ROOT, 'node_modules'));
  add(
    '项目依赖 node_modules',
    exists(tsx) ? 'ok' : 'fail',
    exists(tsx) ? `已安装（${cnt} 个包）` : cnt <= 0 ? '目录不存在或为空' : `存在 ${cnt} 个包但缺 tsx`,
    exists(tsx) ? '' : 'cd 到项目根目录执行：npm ci',
  );
}

{
  const lock = path.join(ROOT, 'package-lock.json');
  add('package-lock.json', exists(lock) ? 'ok' : 'warn', exists(lock) ? '存在（可用 npm ci 复现依赖）' : '缺失，只能 npm install', exists(lock) ? '' : '从仓库恢复该文件');
}

// ─────────────────────────── 2. 编辑器与 MCP ───────────────────────────
g('编辑器与 MCP');

const cocosCandidates = [
  process.env.COCOS_CREATOR,
  'D:\\ai project\\Engines\\CocosCreator\\3.8.8\\CocosCreator.exe',
  path.join(HOME, 'AppData', 'Local', 'Programs', 'CocosCreator', 'CocosCreator.exe'),
  'C:\\Program Files\\CocosCreator\\CocosCreator.exe',
  'C:\\CocosDashboard\\resources\\.editors\\Creator\\3.8.8\\CocosCreator.exe',
  'D:\\CocosDashboard\\resources\\.editors\\Creator\\3.8.8\\CocosCreator.exe',
];
const cocosPath = firstExisting(cocosCandidates);
add(
  'Cocos Creator 3.8.8',
  cocosPath ? 'ok' : 'fail',
  cocosPath || '未在常见路径找到',
  cocosPath ? '' : '装 3.8.8（必须 3.8.x，@cocos/creator-types 已锁定 3.8.8）；装完可设 COCOS_CREATOR 环境变量指向 CocosCreator.exe',
);

{
  const ext = path.join(ROOT, 'extensions', 'cocos-mcp-server', 'package.json');
  let ver = '';
  if (exists(ext)) {
    try {
      ver = JSON.parse(fs.readFileSync(ext, 'utf8')).version || '';
    } catch {}
  }
  add(
    'MCP 扩展 cocos-mcp-server',
    exists(ext) ? 'ok' : 'fail',
    exists(ext) ? `已随仓库提供 v${ver}` : 'extensions/cocos-mcp-server 缺失',
    exists(ext) ? '' : 'git checkout -- extensions/ 或重新拉取仓库',
  );
}

{
  let ok = false;
  let detail = '未配置';
  if (exists(MCP_JSON)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(MCP_JSON, 'utf8'));
      const servers = cfg.mcpServers || {};
      const hit = Object.entries(servers).find(([, v]) => (v.url || '').includes(':3000/mcp'));
      if (hit) {
        ok = true;
        detail = `已配置 ${hit[0]} → ${hit[1].url}`;
      }
    } catch {
      detail = 'mcp.json 解析失败';
    }
  }
  add('MCP 客户端配置', ok ? 'ok' : 'warn', detail, ok ? '' : `在 ${MCP_JSON} 的 mcpServers 中加："cocos-creator": { "type": "http", "url": "${MCP_URL}" }`);
}

{
  const alive = await probePort('127.0.0.1', 3000);
  add(
    'MCP 服务 3000 端口',
    alive ? 'ok' : 'warn',
    alive ? `${MCP_URL} 可连接` : '未监听（编辑器没开或 MCP 扩展未启动）',
    alive ? '' : '用 Cocos Creator 打开本项目，在「扩展 → cocos-mcp-server」里启动服务',
  );
}

// ─────────────────────── 3. 本地工具链 D:\gamedev ───────────────────────
g('本地工具链（可选，D:\\gamedev）');

if (!exists(GAMEDEV)) {
  add('工具链根目录', 'warn', `${GAMEDEV} 不存在`, '本机没装可选工具链，只做引擎开发可以忽略；需要时按 TOOLCHAIN.md 第 5 节安装');
} else {
  add('工具链根目录', 'ok', GAMEDEV);
}

const GODOT_VER = '4.7.2';
const godotExe = path.join(GAMEDEV, 'engines', 'Godot', GODOT_VER, 'godot.exe');
add('Godot', exists(godotExe) ? 'ok' : 'warn', exists(godotExe) ? godotExe : '未安装', exists(godotExe) ? '' : '可选。见 TOOLCHAIN.md 5.1');

{
  const tpl = path.join(GAMEDEV, 'engines', 'Godot', 'export_templates', `${GODOT_VER}.stable`);
  const n = dirCount(tpl);
  add(
    'Godot 导出模板',
    n >= 30 ? 'ok' : 'warn',
    n >= 0 ? `${n} 个文件` : '未安装',
    n >= 30 ? '' : '可选。缺模板时导出 Windows/Web 会报 "No export template found"',
  );
}

{
  const link = path.join(HOME, 'AppData', 'Roaming', 'Godot', 'export_templates', `${GODOT_VER}.stable`);
  const ok = exists(link);
  add('导出模板已挂载到 Godot 目录', ok ? 'ok' : 'warn', ok ? link : '未建立目录链接', ok ? '' : `mklink /J "%APPDATA%\\Godot\\export_templates\\${GODOT_VER}.stable" "${GAMEDEV}\\engines\\Godot\\export_templates\\${GODOT_VER}.stable"`);
}

for (const [label, rel, hint] of [
  ['uv', 'tools\\uv\\uv.exe', 'Python 环境管理器，ComfyUI 靠它装依赖'],
  ['aria2c', 'tools\\aria2\\aria2-1.37.0-win-64bit-build1\\aria2c.exe', '下载加速，境外源从 ~200KB/s 提到 5MB/s'],
  ['butler', 'tools\\butler\\windows-amd64\\butler.exe', 'itch.io 上传发布'],
  ['steamcmd', 'tools\\steamcmd\\steamcmd.exe', 'Steam 上传发布'],
]) {
  const p = path.join(GAMEDEV, rel);
  add(label, exists(p) ? 'ok' : 'warn', exists(p) ? p : '未安装', exists(p) ? '' : `可选。${hint}`);
}

{
  const main = path.join(GAMEDEV, 'assets-ai', 'ComfyUI', 'main.py');
  const venv = path.join(GAMEDEV, 'assets-ai', 'ComfyUI', '.venv', 'Scripts', 'python.exe');
  if (exists(main) && exists(venv)) add('ComfyUI', 'ok', '主程序与 .venv 均在');
  else add('ComfyUI', 'warn', exists(main) ? '有源码但缺 .venv' : '未安装', '可选。AI 出图用，见 TOOLCHAIN.md 5.3');
}

{
  const ckpt = path.join(GAMEDEV, 'assets-ai', 'ComfyUI', 'models', 'checkpoints', 'v1-5-pruned-emaonly-fp16.safetensors');
  add('SD1.5 模型', exists(ckpt) ? 'ok' : 'warn', exists(ckpt) ? `${sizeMB(ckpt)} MB` : '未下载', exists(ckpt) ? '' : '可选。约 2.1GB，见 TOOLCHAIN.md 5.3');
}

// ─────────────────────────── 4. 技能库 ───────────────────────────
g('技能库（79 技能 + router）');

const SKILL_SRC = path.join(GAMEDEV, 'tools', 'awesome-gamedev-agent-skills');
const skillSrcCount = dirCount(path.join(SKILL_SRC, 'skills'), (d) => d.isDirectory());
{
  const mdCount = (function walk(dir) {
    let n = 0;
    try {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, d.name);
        if (d.isDirectory()) n += walk(full);
        else if (d.name === 'SKILL.md') n += 1;
      }
    } catch {}
    return n;
  })(path.join(SKILL_SRC, 'skills'));
  add(
    '技能源仓库',
    mdCount >= 79 ? 'ok' : 'warn',
    mdCount > 0 ? `${mdCount} 个 SKILL.md` : '未克隆',
    mdCount >= 79 ? '' : `git clone https://github.com/gamedev-skills/awesome-gamedev-agent-skills.git "${SKILL_SRC}"`,
  );
}

{
  let junctions = 0;
  let plain = 0;
  try {
    for (const d of fs.readdirSync(SKILLS_DIR, { withFileTypes: true })) {
      if (!d.isDirectory() && !d.isSymbolicLink()) continue;
      const full = path.join(SKILLS_DIR, d.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) junctions += 1;
      else plain += 1;
    }
  } catch {}
  const ok = junctions >= 80;
  // 技能库挂载靠 scripts/link-skills.ps1（PowerShell），macOS 上跑不了；
  // 这套 79 技能是 Windows 工具链的附加项，Mac 只做 Cocos 开发时缺它不算问题。
  const win = process.platform === 'win32';
  add(
    '技能已挂载到 .workbuddy/skills',
    ok ? 'ok' : junctions > 0 || !win ? 'warn' : 'fail',
    `链接 ${junctions} 个 / 普通目录 ${plain} 个`,
    ok ? '' : win ? 'powershell -ExecutionPolicy Bypass -File scripts/link-skills.ps1' : 'Windows 专用（PowerShell 链接脚本），macOS 上可忽略；只做 Cocos 开发不受影响',
  );
}

{
  const router = path.join(SKILLS_DIR, 'gamedev-router', 'SKILL.md');
  add('gamedev-router 入口', exists(router) ? 'ok' : 'warn', exists(router) ? '可路由到全部技能' : '缺失', exists(router) ? '' : '跑 scripts/link-skills.ps1 会一并建好');
}

// ─────────────────────── 5. PATH 登记情况 ───────────────────────
g('PATH 登记');

const LIVE_PATH = livePath();

for (const [label, p] of [
  ['Godot', path.join(GAMEDEV, 'engines', 'Godot', GODOT_VER)],
  ['uv', path.join(GAMEDEV, 'tools', 'uv')],
  ['butler', path.join(GAMEDEV, 'tools', 'butler', 'windows-amd64')],
  ['steamcmd', path.join(GAMEDEV, 'tools', 'steamcmd')],
  ['aria2c', path.join(GAMEDEV, 'tools', 'aria2', 'aria2-1.37.0-win-64bit-build1')],
]) {
  if (!exists(p)) {
    add(label, 'warn', '目录不存在，跳过', '');
    continue;
  }
  const inLive = LIVE_PATH.split(path.delimiter).some((d) => d && samePath(d, p));
  if (inLive) {
    add(label, 'ok', '已在 PATH');
  } else {
    add(label, 'warn', '当前终端 PATH 未包含', `用户环境变量 Path 里加上 ${p}；已加过的重开终端即可`);
  }
}

// ─────────────────────────── 输出 ───────────────────────────

const ICON = { ok: 'OK  ', warn: 'WARN', fail: 'FAIL' };
const summary = {
  ok: results.filter((r) => r.status === 'ok').length,
  warn: results.filter((r) => r.status === 'warn').length,
  fail: results.filter((r) => r.status === 'fail').length,
};

if (AS_JSON) {
  console.log(JSON.stringify({ root: ROOT, gamedev: GAMEDEV, summary, results }, null, 2));
} else {
  let last = '';
  for (const r of results) {
    if (r.group !== last) {
      console.log(`\n── ${r.group} ${'─'.repeat(Math.max(0, 56 - r.group.length * 2))}`);
      last = r.group;
    }
    console.log(`  [${ICON[r.status]}] ${r.name.padEnd(26, ' ')} ${r.detail}`);
    if (r.fix) console.log(`           ↳ ${r.fix}`);
  }

  console.log(`\n${'='.repeat(64)}`);
  console.log(` 通过 ${summary.ok}   提醒 ${summary.warn}   失败 ${summary.fail}`);
  if (summary.fail === 0 && summary.warn === 0) {
    console.log(' 环境完整，可以开工：npm run check');
  } else if (summary.fail === 0) {
    console.log(' 必装项齐全；WARN 多为可选工具，按需补装即可');
  } else {
    console.log(' 有 FAIL 项，先解决再开发。详见 TOOLCHAIN.md');
  }
  console.log('='.repeat(64));
}

process.exitCode = summary.fail > 0 || (STRICT && summary.warn > 0) ? 1 : 0;
