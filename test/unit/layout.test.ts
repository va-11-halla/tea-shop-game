import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    BELT,
    BIN,
    CARD,
    PANTRY,
    POWERUP,
    STATION_BOX,
    STATION_LAYOUT,
    beltPoint,
    cardCenter,
    containerCenter,
    containerIndexAt,
    isBinDropHit,
    isBinHit,
    isPauseButtonHit,
    modalButtonAt,
    modalButtonCenters,
    pantryButtonWidth,
    pantryCenter,
    pantryIndexAt,
    powerUpCenter,
    powerUpIndexAt,
    tabCenter,
    tabIndexAt,
    tabWidth,
} from '../../assets/scripts/presentation/world/layout';
import { PORT } from '../../assets/scripts/domain/conveyor/conveyor';

test('订单卡居中排布，单张在中间，三张不出屏', () => {
    assert.equal(cardCenter(0, 1).x, 0);
    assert.equal(cardCenter(0, 2).x, -(CARD.width + CARD.gap) / 2);
    assert.equal(cardCenter(1, 2).x, (CARD.width + CARD.gap) / 2);
    // 三张卡是满编：左右边缘都要留在 1080 屏幕内。
    const leftEdge = cardCenter(0, 3).x - CARD.width / 2;
    const rightEdge = cardCenter(2, 3).x + CARD.width / 2;
    assert.ok(leftEdge >= -540, `最左卡越界（${leftEdge}）`);
    assert.ok(rightEdge <= 540, `最右卡越界（${rightEdge}）`);
});

test('小料槽命中：槽中心命中对应下标，间隙与越界返回 -1', () => {
    const count = 3;
    for (let i = 0; i < count; i++) {
        const c = pantryCenter(i, count);
        assert.equal(pantryIndexAt(c.x, c.y, count), i);
    }
    const gapX = (pantryCenter(0, count).x + pantryCenter(1, count).x) / 2;
    assert.equal(pantryIndexAt(gapX, pantryCenter(0, count).y, count), -1);
    assert.equal(pantryIndexAt(0, 0, count), -1);
});

test('页签命中：每个页签中心命中自己', () => {
    for (let count = 1; count <= 5; count++) {
        for (let i = 0; i < count; i++) {
            const c = tabCenter(i, count);
            assert.equal(tabIndexAt(c.x, c.y, count), i, `页签 ${i}/${count}`);
        }
    }
});

test('页签排在篮子正上方，与篮子不重叠', () => {
    const tabBottom = PANTRY.tabY - PANTRY.tabHeight / 2;
    const pantryTop = PANTRY.y + PANTRY.height / 2;
    assert.ok(tabBottom >= pantryTop, '页签在篮子上方且不重叠');
    assert.ok(PANTRY.tabY > pantryTop, '页签纵坐标高于篮子');
    assert.equal(tabIndexAt(0, PANTRY.y, 4), -1, '篮子区域不命中页签');
});

test('道具按钮命中两个下标', () => {
    assert.equal(powerUpIndexAt(powerUpCenter(0).x, powerUpCenter(0).y), 0);
    assert.equal(powerUpIndexAt(powerUpCenter(1).x, powerUpCenter(1).y), 1);
    assert.equal(powerUpIndexAt(0, 0), -1);
});

test('垃圾桶与暂停按钮的命中判断', () => {
    assert.equal(isBinHit(BIN.x, BIN.y), true);
    assert.equal(isBinHit(0, 0), false);
    assert.equal(isPauseButtonHit(400, 860), true);
    assert.equal(isPauseButtonHit(0, 0), false);
});

test('拖动松手：落在垃圾桶图标外一圈也算法命中，离得远不算', () => {
    assert.equal(isBinDropHit(BIN.x, BIN.y), true, '正中心');
    assert.equal(isBinDropHit(BIN.x + BIN.size / 2 + 20, BIN.y), true, '手指偏出图标一点也算');
    assert.equal(isBinDropHit(BIN.x, BIN.y - BIN.size / 2 - 20), true);
    assert.equal(isBinDropHit(BIN.x - BIN.size / 2 - 60, BIN.y), false, '离桶太远不算');
    assert.equal(isBinDropHit(0, 0), false, '屏幕中心不是垃圾桶');
});

test('弹窗按钮：单按钮居中，双按钮左右排列且各自命中', () => {
    const one = modalButtonCenters(1);
    assert.equal(one[0].x, 0);
    assert.equal(modalButtonAt(0, one[0].y, 1), 0);

    const two = modalButtonCenters(2);
    assert.ok(two[0].x < 0 && two[1].x > 0);
    assert.equal(modalButtonAt(two[0].x, two[0].y, 2), 0);
    assert.equal(modalButtonAt(two[1].x, two[1].y, 2), 1);
    assert.equal(modalButtonAt(0, 0, 2), -1);
});

test('传送带两端：投料口在下边中点，出餐口在上边中点', () => {
    const input = beltPoint(PORT.input);
    const output = beltPoint(PORT.output);
    assert.ok(input.y < 0 && Math.abs(input.x) < 1e-9, '投料口在下边');
    assert.ok(output.y > 0 && Math.abs(output.x) < 1e-9, '出餐口在上边');
});

test('四个工作台各占一角，都在带子内侧且互不重叠', () => {
    assert.equal(STATION_LAYOUT.length, 4);
    const half = STATION_BOX.size / 2;
    const corners = new Set<string>();
    for (const station of STATION_LAYOUT) {
        const { x, y } = station.center;
        assert.ok(x !== 0 && y !== 0, `${station.role} 必须在角上而不是边中点`);
        const key = `${Math.sign(x)},${Math.sign(y)}`;
        assert.equal(corners.has(key), false, `${station.role} 与其他台占了同一个角`);
        corners.add(key);
        assert.ok(Math.abs(x) + half <= BELT.half, `${station.role} 不能越过带子外沿`);
        assert.ok(Math.abs(x) - half > 0 && Math.abs(y) - half > 0, `${station.role} 不能在带子外`);
    }
    assert.equal(corners.size, 4, '四个角各一个台');

    // 任意两个台的方框不能相交（否则会抢同一件物品）。
    for (let i = 0; i < STATION_LAYOUT.length; i++) {
        for (let j = i + 1; j < STATION_LAYOUT.length; j++) {
            const a = STATION_LAYOUT[i].center;
            const b = STATION_LAYOUT[j].center;
            const apart = Math.abs(a.x - b.x) >= STATION_BOX.size || Math.abs(a.y - b.y) >= STATION_BOX.size;
            assert.ok(apart, `${STATION_LAYOUT[i].role} 与 ${STATION_LAYOUT[j].role} 的方框重叠`);
        }
    }
});

test('工作台与两个端口都不重叠：端口标记不会被台面挡住', () => {
    const half = STATION_BOX.size / 2;
    for (const phase of [PORT.input, PORT.output]) {
        const port = beltPoint(phase);
        for (const station of STATION_LAYOUT) {
            const inside =
                Math.abs(port.x - station.center.x) <= half && Math.abs(port.y - station.center.y) <= half;
            assert.equal(inside, false, `端口 (${port.x},${port.y}) 落在 ${station.role} 里`);
        }
    }
});

test('工作台方框与带子接触：靠近带子的那条边会伸进轨道', () => {
    const half = STATION_BOX.size / 2;
    const innerEdge = BELT.half - BELT.trackWidth / 2;
    for (const station of STATION_LAYOUT) {
        const reach = Math.abs(station.center.x) + half;
        assert.ok(reach > innerEdge, `${station.role} 应当与轨道有重叠（接触面积）`);
    }
});

test('两只容器槽：碗在左、碟在右，都能命中且不与小料槽重叠', () => {
    assert.equal(containerIndexAt(containerCenter(0).x, containerCenter(0).y), 0);
    assert.equal(containerIndexAt(containerCenter(1).x, containerCenter(1).y), 1);
    assert.ok(containerCenter(1).x > containerCenter(0).x, '碗在左、碟在右');
    assert.equal(containerIndexAt(0, 0), -1);

    for (let count = 1; count <= PANTRY.maxSlots; count++) {
        const first = pantryCenter(0, count);
        assert.ok(
            first.x - pantryButtonWidth(count) / 2 >= containerCenter(1).x + PANTRY.containerWidth / 2,
            '第一个小料槽在两只容器槽右侧',
        );
        assert.equal(pantryIndexAt(containerCenter(0).x, PANTRY.y, count), -1, '容器槽不应命中小料槽');
        assert.equal(pantryIndexAt(containerCenter(1).x, PANTRY.y, count), -1, '容器槽不应命中小料槽');
    }
});

test('小料槽宽度随数量收缩，单页 8 格仍在一行内且不出屏', () => {
    assert.ok(pantryButtonWidth(1) <= PANTRY.maxWidth);
    // 单页上限 8 格（小料 8 项正好一页）：8 格时图标与文字要缩号，但槽宽不能低于 76px。
    for (let count = 1; count <= PANTRY.maxSlots; count++) {
        assert.ok(
            pantryButtonWidth(count) * count + (count - 1) * PANTRY.gap <= PANTRY.right - PANTRY.left + 1,
            `${count} 个槽放得下`,
        );
        const last = pantryCenter(count - 1, count);
        assert.ok(last.x + pantryButtonWidth(count) / 2 <= 540, `最右一个槽在屏内（${count} 个）`);
    }
    assert.ok(
        pantryButtonWidth(PANTRY.maxSlots) >= 76,
        `8 格时槽宽仍能放下缩号图标（${pantryButtonWidth(PANTRY.maxSlots)}）`,
    );
});

test('页签宽度随页数收缩，拆页后最多 5 个页签也不出屏', () => {
    assert.ok(tabWidth(4) <= PANTRY.tabWidth);
    for (let count = 1; count <= 6; count++) {
        const width = tabWidth(count);
        assert.ok(width * count + (count - 1) * PANTRY.tabGap <= PANTRY.right - PANTRY.left + 1, `${count} 个页签放得下`);
        assert.ok(tabCenter(0, count).x - width / 2 >= PANTRY.left, `${count} 个页签不越过左边界`);
        assert.ok(tabCenter(count - 1, count).x + width / 2 <= PANTRY.right, `${count} 个页签不越过右边界`);
        assert.ok(width >= 110, `${count} 个页签仍够放「小料 1/2」（${width}）`);
    }
});

test('底部区域自上而下不重叠：页签、篮子、道具与垃圾桶', () => {
    assert.ok(POWERUP.y + POWERUP.height / 2 <= PANTRY.y - PANTRY.height / 2, '道具按钮在篮子下方');
    assert.ok(BIN.y - BIN.size / 2 >= -960, '垃圾桶在屏幕内');
    assert.ok(BIN.y + BIN.size / 2 <= PANTRY.y - PANTRY.height / 2, '垃圾桶不与篮子重叠');
    const containerLeft = containerCenter(0).x - PANTRY.containerWidth / 2;
    assert.ok(containerLeft >= -540, '最左的容器槽在屏内');
});
