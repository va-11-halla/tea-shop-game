/**
 * 运行时验证 —— 静态服务 + 无头 Chrome 截图。
 *   node .probe-run.mjs              抓 3 张（初始 / 3s / 8s）
 *   node .probe-run.mjs --keep       结束后不关服务
 *
 * 判定：截图体积（WebGL 的 preserveDrawingBuffer=false，页面内抓像素恒为 0）
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'build', 'web-mobile');
const PORT = 8099;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ttf': 'font/ttf',
};

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error(`构建产物不存在：${ROOT}\\index.html`);
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end();
    return;
  }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});

await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
console.log(`静态服务 http://127.0.0.1:${PORT}`);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
  ],
});

const page = await browser.newPage();
await page.setViewport({ width: 540, height: 960, deviceScaleFactor: 1 });

const logs = [];
const errors = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => errors.push(String(e)));
page.on('requestfailed', (r) => errors.push(`REQFAIL ${r.url()} ${r.failure()?.errorText}`));

await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle2', timeout: 60000 });

async function shot(tag) {
  const file = `.run-${tag}.png`;
  await page.screenshot({ path: file });
  const kb = (fs.statSync(file).size / 1024).toFixed(0);
  console.log(`  ${tag.padEnd(8)} → ${file}  ${kb} KB`);
  return Number(kb);
}

console.log('截图:');
const a = await shot('01-boot');
await new Promise((r) => setTimeout(r, 3000));
const b = await shot('02-load', '');
await new Promise((r) => setTimeout(r, 5000));
const c = await shot('03-play');

const canvas = await page.evaluate(() => {
  const el = document.querySelector('canvas');
  return el ? { w: el.width, h: el.height, cw: el.clientWidth, ch: el.clientHeight } : null;
});

// --play：点「开始营业」进入实际游戏
let playOk = true;
if (process.argv.includes('--play') && canvas) {
  console.log('\n点击「开始营业」…');
  await page.mouse.click(canvas.cw / 2, canvas.ch * 0.598);
  await new Promise((r) => setTimeout(r, 2500));
  const d = await shot('04-started');
  await new Promise((r) => setTimeout(r, 4000));
  const e = await shot('05-playing');
  // 进入游戏后画面会从「弹窗居中」变成「布局铺满」，体积通常上升
  playOk = e > 20 && Math.abs(e - d) < 400;
}

console.log(`\ncanvas: ${canvas ? `${canvas.w}x${canvas.h} (css ${canvas.cw}x${canvas.ch})` : '未创建'}`);
console.log(`console: ${logs.length} 条   错误: ${errors.length} 条`);

if (logs.length) {
  console.log('\n--- 最近日志 ---');
  logs.slice(-12).forEach((l) => console.log('  ' + l.slice(0, 160)));
}
if (errors.length) {
  console.log('\n--- 错误 ---');
  errors.slice(0, 8).forEach((e) => console.log('  ' + e.slice(0, 200)));
}

const ok = canvas && c > 20 && playOk && errors.filter((e) => !e.includes('favicon')).length === 0;
console.log(`\n结果: ${ok ? '✔ 游戏已渲染' : '✖ 需要检查（白屏或报错）'}`);

if (!process.argv.includes('--keep')) {
  await browser.close();
  server.close();
}
process.exit(ok ? 0 : 2);
