/**
 * MCP 连通性探针 —— 走完整链路：initialize → tools/list → 实际调用。
 *   node .mcp-probe.mjs            只测连通与工具清单
 *   node .mcp-probe.mjs --scene    额外打开 Main.scene
 */
const URL = 'http://127.0.0.1:3000/mcp';
const HDR = {
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
};

let sessionId = null;

function parseBody(text) {
  // 有些实现回 SSE：event: message\ndata: {...}
  if (text.trimStart().startsWith('event:') || text.includes('\ndata:')) {
    const line = text
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .find(Boolean);
    return line ? JSON.parse(line) : null;
  }
  return JSON.parse(text);
}

async function post(payload, { notify = false } = {}) {
  const headers = { ...HDR };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  const res = await fetch(URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });
  const sid = res.headers.get('mcp-session-id');
  if (sid) sessionId = sid;
  const text = await res.text();
  if (notify) return { status: res.status, body: null };
  if (!text) return { status: res.status, body: null };
  return { status: res.status, body: parseBody(text) };
}

async function rpc(method, params = {}) {
  const { status, body } = await post({ jsonrpc: '2.0', id: Math.floor(Math.random() * 1e6), method, params });
  if (body && body.error) throw new Error(`${method} 失败: ${JSON.stringify(body.error)}`);
  return { status, result: body?.result };
}

async function callTool(name, args = {}) {
  const { result } = await rpc('tools/call', { name, arguments: args });
  if (result?.isError) return { error: JSON.stringify(result.content).slice(0, 300) };
  const txt = (result?.content || []).map((c) => c.text ?? '').join('\n');
  return { text: txt, raw: result };
}

const t0 = Date.now();
console.log(`→ ${URL}`);

// 1. 握手
const init = await rpc('initialize', {
  protocolVersion: '2024-11-05',
  capabilities: {},
  clientInfo: { name: 'tea-shop-probe', version: '1' },
});
const info = init.result?.serverInfo || {};
console.log(`✔ initialize  ${info.name || '?'} v${info.version || '?'}  (${Date.now() - t0}ms)`);
if (sessionId) console.log(`  session: ${sessionId}`);

await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { notify: true });

// 2. 工具清单
const list = await rpc('tools/list');
const tools = list.result?.tools || [];
console.log(`✔ tools/list  ${tools.length} 个工具`);

const groups = {};
for (const t of tools) {
  const key = t.name.split('_').slice(0, 2).join('_') || 'other';
  groups[key] = (groups[key] || 0) + 1;
}
const top = Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log('  主要分组: ' + top.map(([k, v]) => `${k}(${v})`).join('  '));

// 3. 实际调用
const probe = await callTool('assetAdvanced_asset_system', { action: 'refresh' });
if (probe.error) {
  console.log(`✖ 工具调用失败: ${probe.error}`);
} else {
  console.log(`✔ 工具调用  assetAdvanced_asset_system → ${(probe.text || '').slice(0, 120).replace(/\s+/g, ' ')}`);
}

// 4. 可选：打开主场景
if (process.argv.includes('--scene')) {
  console.log('\n→ 打开 assets/scenes/Main.scene …');
  const r = await callTool('scene_scene_management', { action: 'open', scenePath: 'db://assets/scenes/Main.scene' });
  if (r.error) console.log(`✖ ${r.error}`);
  else console.log(`✔ 场景已打开: ${(r.text || '').slice(0, 200).replace(/\s+/g, ' ')}`);
}

console.log(`\n完成，总耗时 ${Date.now() - t0}ms`);
