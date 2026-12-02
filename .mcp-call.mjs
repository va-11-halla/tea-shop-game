/**
 * MCP 通用调用器 —— 命令行直接操作 Cocos 编辑器。
 *
 *   node .mcp-call.mjs <tool> '<json>'       调用工具
 *   node .mcp-call.mjs <tool>                无参调用
 *   node .mcp-call.mjs --list                列出全部工具
 *   node .mcp-call.mjs --schema <tool>       查看入参结构
 *
 * 例：
 *   node .mcp-call.mjs scene_scene_hierarchy '{"includeComponents":false}'
 *   node .mcp-call.mjs --list | findstr scene
 */
const EP = process.env.MCP_URL || 'http://127.0.0.1:3000/mcp';
let SID = null;

function parseBody(text) {
  const t = text.trim();
  if (t.startsWith('event:') || t.includes('\ndata:')) {
    const data = t
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter(Boolean)
      .pop();
    return data ? JSON.parse(data) : null;
  }
  return t ? JSON.parse(t) : null;
}

async function post(payload, notify = false) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (SID) headers['Mcp-Session-Id'] = SID;
  const res = await fetch(EP, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000),
  });
  const sid = res.headers.get('mcp-session-id');
  if (sid) SID = sid;
  const text = await res.text();
  if (notify) return null;
  if (!res.ok && !text) throw new Error(`HTTP ${res.status}`);
  return parseBody(text);
}

let id = 0;
async function rpc(method, params = {}) {
  const r = await post({ jsonrpc: '2.0', id: ++id, method, params });
  if (r?.error) throw new Error(JSON.stringify(r.error));
  return r?.result;
}

async function boot() {
  await rpc('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'teacooking-cli', version: '1' },
  });
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, true);
}

const [, , cmd, arg] = process.argv;

try {
  await boot();

  if (cmd === '--list' || cmd === '-l') {
    const { tools } = await rpc('tools/list');
    for (const t of tools) console.log(t.name.padEnd(38) + (t.description || '').split('\n')[0].slice(0, 70));
    process.exit(0);
  }

  if (cmd === '--schema' || cmd === '-s') {
    const { tools } = await rpc('tools/list');
    const t = tools.find((x) => x.name === arg);
    if (!t) {
      console.error(`未找到工具 ${arg}`);
      process.exit(1);
    }
    console.log(JSON.stringify(t.inputSchema, null, 2));
    process.exit(0);
  }

  if (!cmd) {
    console.error('用法: node .mcp-call.mjs <tool> \'<json>\' | --list | --schema <tool>');
    process.exit(1);
  }

  let args = {};
  if (arg && arg.trim()) {
    try {
      args = JSON.parse(arg);
    } catch {
      console.error('第二个参数必须是合法 JSON');
      process.exit(1);
    }
  }

  const res = await rpc('tools/call', { name: cmd, arguments: args });
  const text = (res?.content || []).map((c) => c.text ?? '').join('\n');
  if (res?.isError) {
    console.error('调用返回错误:\n' + text);
    process.exit(2);
  }
  console.log(text);
} catch (e) {
  console.error('失败:', e.message);
  process.exit(1);
}
