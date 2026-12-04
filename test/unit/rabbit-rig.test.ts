/**
 * 兔子分层装配：枢轴表自检。
 *
 * `assets/resources/art/sprites/characters/rabbit/rabbit_rig.json` 是
 * `tools/dev/assemble-rabbit.py` 生成的，运行时 `RabbitActor` 完全按它摆件。
 * 这张表错了不会报错、只会让画面「头飘了」「袖子飞了」，所以这里守住几条硬约束：
 *
 * 1. anchor 必须在 0~1 之间 —— 超出范围 Cocos 直接把图裁掉；
 * 2. 每个姿势的件必须齐（缺一件就是少一块肉），且不能重复；
 * 3. 工具必须能挂到手上 —— `RabbitActor` 靠 `cloth → arm_l`、`tongs → arm_r` 跟随，
 *    改名字会让布和夹子停在原地不跟手；
 * 4. 枢轴要落在画布内、且「身体枢轴」要在画布下缘附近（那是脚底，角色站地面的基准）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

interface RigLayer {
    part: string;
    file: string;
    posX: number;
    posY: number;
    anchorX: number;
    anchorY: number;
}

interface RigPose {
    size: [number, number];
    layers: RigLayer[];
}

const HERE = dirname(fileURLToPath(import.meta.url));
const RIG_PATH = resolve(
    HERE,
    '../../assets/resources/art/sprites/characters/rabbit/rabbit_rig.json',
);
const rig = JSON.parse(readFileSync(RIG_PATH, 'utf-8')) as Record<string, RigPose>;

const REQUIRED: Record<string, string[]> = {
    idle: ['body', 'head', 'ear_l', 'ear_r', 'arm_l', 'arm_r'],
    work: ['body', 'head', 'ear_l', 'ear_r', 'arm_l', 'arm_r', 'cloth', 'tongs'],
};

test('枢轴表里两套姿势都在，且件不重复', () => {
    assert.deepEqual(Object.keys(rig).sort(), ['idle', 'work']);
    for (const [pose, required] of Object.entries(REQUIRED)) {
        const parts = rig[pose].layers.map((l) => l.part);
        assert.equal(new Set(parts).size, parts.length, `${pose} 有重复件`);
        for (const name of required) {
            assert.ok(parts.includes(name), `${pose} 缺件：${name}`);
        }
    }
});

test('所有锚点都在 0~1 之间', () => {
    for (const [pose, doc] of Object.entries(rig)) {
        for (const layer of doc.layers) {
            assert.ok(
                layer.anchorX > 0 && layer.anchorX < 1,
                `${pose}/${layer.part} anchorX=${layer.anchorX} 越界，Cocos 会裁掉这张图`,
            );
            assert.ok(
                layer.anchorY > 0 && layer.anchorY < 1,
                `${pose}/${layer.part} anchorY=${layer.anchorY} 越界`,
            );
        }
    }
});

test('工具挂在手上：cloth 跟 arm_l、tongs 跟 arm_r', () => {
    // RabbitActor 的 HOLD_ON 写死了这两条映射，名字一改布和夹子就不跟手了
    const parts = new Set(rig.work.layers.map((l) => l.part));
    for (const name of ['arm_l', 'arm_r', 'cloth', 'tongs']) {
        assert.ok(parts.has(name), `work 缺 ${name}，工具挂不上去`);
    }
});

test('脚底枢轴贴着画布下缘，耳朵枢轴在头顶一带', () => {
    for (const [pose, doc] of Object.entries(rig)) {
        const [w, h] = doc.size;
        const body = doc.layers.find((l) => l.part === 'body')!;
        const bodyPivotY = h / 2 - body.posY; // 统一画布坐标，左上原点
        assert.ok(
            bodyPivotY > h * 0.85 && bodyPivotY <= h,
            `${pose} 身体枢轴 y=${bodyPivotY.toFixed(0)} / ${h} 不像脚底`,
        );
        assert.ok(Math.abs(body.posX) < w * 0.15, `${pose} 身体枢轴横向偏出中线太多`);

        // 耳根在画布上半部，否则耳朵会从脸上长出来
        for (const ear of ['ear_l', 'ear_r']) {
            const layer = doc.layers.find((l) => l.part === ear)!;
            const pivotY = h / 2 - layer.posY;
            assert.ok(pivotY < h * 0.62, `${pose}/${ear} 耳根 y=${pivotY.toFixed(0)} 太低`);
        }
    }
});

test('头高过身体、身体在最下层以外的顺序里位于头之上', () => {
    // 装配顺序（y 越大越靠上）：头必须比身体枢轴高，否则会「头坐在地上」
    for (const [pose, doc] of Object.entries(rig)) {
        const head = doc.layers.find((l) => l.part === 'head')!;
        const body = doc.layers.find((l) => l.part === 'body')!;
        assert.ok(head.posY > body.posY, `${pose} 头的枢轴不该低于身体枢轴`);
    }
});
