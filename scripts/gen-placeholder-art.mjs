// 按 art_map.csv 为每个映射生成纯色占位图，输出到 assets/resources/ 下对应路径。
// 正式美术交付后直接覆盖同名文件即可，映射 key 与 path 不需要改。
// 用法：node scripts/gen-placeholder-art.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const projectDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const resourcesDir = join(projectDir, 'assets', 'resources');
const artMapPath = join(resourcesDir, 'configs', 'raw', 'art_map.csv');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

const PALETTE = [
    [166, 110, 58],
    [126, 176, 94],
    [245, 240, 228],
    [70, 50, 40],
    [255, 186, 58],
    [190, 230, 245],
    [205, 160, 110],
    [206, 130, 150],
];

function crc32(buf) {
    let c = 0xffffffff;
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
}

function placeholderPng(size, [r, g, b]) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(size, 0);
    ihdr.writeUInt32BE(size, 4);
    ihdr[8] = 8; // 位深
    ihdr[9] = 2; // RGB
    const stride = 1 + size * 3;
    const raw = Buffer.alloc(size * stride);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const edge = x < 6 || y < 6 || x >= size - 6 || y >= size - 6;
            const c = edge ? [r * 0.6, g * 0.6, b * 0.6].map(Math.round) : [r, g, b];
            const o = y * stride + 1 + x * 3;
            raw[o] = c[0];
            raw[o + 1] = c[1];
            raw[o + 2] = c[2];
        }
    }
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', ihdr),
        chunk('IDAT', deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

/** 读取 art_map.csv 的 key,path 两列（无引号字段的简单 CSV）。 */
function readArtMap() {
    const lines = readFileSync(artMapPath, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    return lines.slice(1).map((line) => {
        const [key, path] = line.split(',').map((cell) => cell.trim());
        return { key, path };
    });
}

function colorFor(key) {
    let hash = 0;
    for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTE[hash % PALETTE.length];
}

const entries = readArtMap();
for (const { key, path } of entries) {
    const full = join(resourcesDir, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, placeholderPng(128, colorFor(key)));
    console.log('写入', path);
}
console.log(`共 ${entries.length} 张占位图`);
