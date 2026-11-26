// 生成 art_map.csv 引用的临时占位图（纯色带边框 PNG）。正式美术替换后直接覆盖同名文件即可。
// 用法：node scripts/gen-placeholder-art.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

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

const PLACEHOLDERS = [
    ['art/sprites/ingredients/base_black_tea.png', [166, 110, 58]],
    ['art/sprites/ingredients/base_green_tea.png', [126, 176, 94]],
    ['art/sprites/ingredients/milk.png', [245, 240, 228]],
    ['art/sprites/ingredients/pearl_raw.png', [70, 50, 40]],
    ['art/sprites/ingredients/fruit_mango.png', [255, 186, 58]],
    ['art/sprites/ingredients/fruit_mango_cut.png', [255, 214, 120]],
    ['art/sprites/ingredients/ice.png', [190, 230, 245]],
    ['art/sprites/drinks/drink_black_tea_plain.png', [150, 90, 40]],
    ['art/sprites/drinks/drink_green_tea_mango.png', [150, 200, 90]],
    ['art/sprites/drinks/drink_milk_tea.png', [205, 160, 110]],
];

for (const [relPath, color] of PLACEHOLDERS) {
    const full = join(assetsDir, relPath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, placeholderPng(128, color));
    console.log('写入', relPath);
}
