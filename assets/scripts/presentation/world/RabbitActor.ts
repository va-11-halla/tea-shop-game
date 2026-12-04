import {
    _decorator,
    Component,
    Layers,
    Node,
    resources,
    Sprite,
    SpriteFrame,
    tween,
    Tween,
    UITransform,
    Vec3,
} from 'cc';

const { ccclass } = _decorator;

/** 兔子朝向：脸朝画面左 / 右。四台料理台按方位各用一侧。 */
export type RabbitFace = 'left' | 'right';

/** 情绪/行为：待机、干活、完成（抬手）、糊了。 */
export type RabbitMood = 'idle' | 'busy' | 'cheer' | 'sour';

/**
 * 耳根在 512 画布里的位置，由 `tools/dev/cut-rabbit-art.py` 打印。
 * 改切件脚本后要把这里同步过来，否则耳朵会绕着错误的位置转。
 */
const EAR_PIVOT: Readonly<Record<RabbitFace, { left: { x: number; y: number }; right: { x: number; y: number } }>> = {
    left: {
        left: { x: 213.8, y: 176.1 },
        right: { x: 270.2, y: 160.7 },
    },
    right: {
        left: { x: 213.5, y: 174.1 },
        right: { x: 268.6, y: 159.0 },
    },
};

/** 切件脚本统一用的画布规格：512 见方，脚底中心在 (256, 460)，角色高 380。 */
const CANVAS = 512;
const CANVAS_CENTER = 256;
const FEET_Y = 460;
const BODY_HEIGHT = 380;

/** 显示高度（设计像素）。台子宽 200，兔子站台后时头刚好露出台面。 */
export const RABBIT_HEIGHT = 176;

/**
 * 兔子店员的程序动画。
 *
 * 手上的动作暂时做不了：立绘里袖子、头部与躯干是同一个连通域（描边没闭合），
 * 硬切会把衣服带进零件、一转就穿帮（结论与实测过程见 `tools/dev/cut-rabbit-art.py`）。
 * 所以这里只用「整体 + 耳朵」两个通道：
 *
 * - 整体：呼吸缩放、前倾、上下起伏、左右摇摆 —— 负责「在做/没在做」；
 * - 耳朵：绕耳根前后摆 —— 负责情绪，是这只兔子最读得出来的部位。
 *
 * 等补了「切配 / 搅锅 / 提篮 / 开盖」四个姿势图之后，在 `setMood` 里按姿势切图，
 * 这套整体动作可以继续叠在上面，不用推翻。
 */
@ccclass('RabbitActor')
export class RabbitActor extends Component {
    private body: Node | null = null;
    private earL: Node | null = null;
    private earR: Node | null = null;

    private face: RabbitFace = 'right';
    private mood: RabbitMood = 'idle';
    private height = RABBIT_HEIGHT;
    private bodyRest = new Vec3();

    /** 在父节点下搭好三层零件。贴图是异步加载的，加载完才真正可见。 */
    mount(parent: Node, face: RabbitFace = 'right', height = RABBIT_HEIGHT): void {
        this.node.layer = Layers.Enum.UI_2D;
        this.node.removeFromParent();
        parent.addChild(this.node);
        this.face = face;
        this.height = height;

        const scale = height / BODY_HEIGHT;
        const pivot = EAR_PIVOT[face];

        this.body = this.makePart('RabbitBody', scale);
        this.node.addChild(this.body);
        this.body.setPosition(0, (FEET_Y - CANVAS_CENTER) * scale, 0);
        this.bodyRest = this.body.position.clone();

        this.earL = this.makeEar('RabbitEarL', pivot.left, scale);
        this.earR = this.makeEar('RabbitEarR', pivot.right, scale);

        this.load('body', this.body);
        this.load('ear_l', this.earL.getChildByName('art')!);
        this.load('ear_r', this.earR.getChildByName('art')!);
        this.play();
    }

    setMood(mood: RabbitMood): void {
        if (mood === this.mood) return;
        this.mood = mood;
        this.play();
    }

    /** 换朝向（同一只兔子朝左/朝右），重新加载三张贴图并重播当前动作。 */
    setFace(face: RabbitFace): void {
        if (face === this.face) return;
        this.face = face;
        const pivot = EAR_PIVOT[face];
        const scale = this.height / BODY_HEIGHT;
        if (this.earL) this.placePivot(this.earL, pivot.left, scale);
        if (this.earR) this.placePivot(this.earR, pivot.right, scale);
        if (this.body) this.load('body', this.body);
        if (this.earL) this.load('ear_l', this.earL.getChildByName('art')!);
        if (this.earR) this.load('ear_r', this.earR.getChildByName('art')!);
        this.play();
    }

    // ------------------------------------------------------------------ 内部

    private makePart(name: string, scale: number): Node {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        const transform = node.addComponent(UITransform);
        transform.setContentSize(CANVAS * scale, CANVAS * scale);
        node.addComponent(Sprite);
        return node;
    }

    /**
     * 耳朵节点 = 枢轴（父，负责转），里面再挂一张完整画布尺寸的图（子，偏移回去）。
     * 这样不用给 SpriteFrame 改锚点，旋转天然绕耳根。
     */
    private makeEar(name: string, pivot: { x: number; y: number }, scale: number): Node {
        const node = this.makePart(name, scale);
        this.node.addChild(node);
        this.placePivot(node, pivot, scale);

        const art = new Node('art');
        art.layer = Layers.Enum.UI_2D;
        const transform = art.addComponent(UITransform);
        transform.setContentSize(CANVAS * scale, CANVAS * scale);
        art.addComponent(Sprite);
        art.setPosition(-(pivot.x - CANVAS_CENTER) * scale, -(FEET_Y - pivot.y) * scale, 0);
        node.addChild(art);
        return node;
    }

    private placePivot(node: Node, pivot: { x: number; y: number }, scale: number): void {
        node.setPosition((pivot.x - CANVAS_CENTER) * scale, (FEET_Y - pivot.y) * scale, 0);
    }

    private load(part: 'body' | 'ear_l' | 'ear_r', target: Node): void {
        const path = `art/sprites/characters/rabbit/rabbit_face_${this.face}_${part}/spriteFrame`;
        resources.load(path, SpriteFrame, (err, frame) => {
            if (err || !frame) {
                console.warn(`[RabbitActor] 贴图加载失败：${path}`, err);
                return;
            }
            const sprite = target.getComponent(Sprite);
            if (sprite) sprite.spriteFrame = frame;
        });
    }

    private clearTweens(): void {
        for (const node of [this.node, this.body, this.earL, this.earR]) {
            if (node) Tween.stopAllByTarget(node);
        }
        this.node.angle = 0;
        if (this.body) {
            this.body.setPosition(this.bodyRest);
            this.body.setScale(1, 1, 1);
        }
        if (this.earL) this.earL.angle = 0;
        if (this.earR) this.earR.angle = 0;
    }

    /** 按当前 mood 重建循环动作。tween 是覆盖式的，切换前必须停掉旧的。 */
    private play(): void {
        if (!this.body || !this.earL || !this.earR) return;
        this.clearTweens();
        const scale = this.height / BODY_HEIGHT;

        switch (this.mood) {
            case 'busy': {
                // 朝台面倾身，再按操作节奏上下起伏、耳朵前后打 —— 手不动也要让人看出「这台在忙」。
                const lean = this.face === 'left' ? -5 : 5;
                const rest = this.bodyRest;
                tween(this.node)
                    .repeatForever(
                        tween()
                            .to(0.32, { angle: lean * 0.45 }, { easing: 'sineInOut' })
                            .to(0.32, { angle: lean }, { easing: 'sineInOut' }),
                    )
                    .start();
                tween(this.body)
                    .repeatForever(
                        tween()
                            .to(
                                0.16,
                                { position: new Vec3(rest.x, rest.y - 9 * scale, 0), scale: new Vec3(1, 0.984, 1) },
                                { easing: 'sineInOut' },
                            )
                            .to(
                                0.16,
                                { position: rest, scale: new Vec3(1, 1, 1) },
                                { easing: 'sineInOut' },
                            ),
                    )
                    .start();
                this.pumpEars(0.16, 3, 11);
                break;
            }
            case 'cheer': {
                // 完成：整体上跳一下，耳朵竖起来，然后回到待机。
                tween(this.body)
                    .to(0.16, { position: new Vec3(0, this.bodyRest.y + 22 * scale, 0), scale: new Vec3(1.03, 1.04, 1) })
                    .to(0.26, { position: this.bodyRest, scale: new Vec3(1, 1, 1) }, { easing: 'bounceOut' })
                    .call(() => this.setMood('idle'))
                    .start();
                this.swingEars(0.3, -11, -6);
                break;
            }
            case 'sour': {
                // 糊了：往后缩、耳朵啪地压下去，再慢慢回位。
                this.node.angle = this.face === 'left' ? 9 : -9;
                tween(this.earL).to(0.16, { angle: -18 }).to(0.5, { angle: -14 }).start();
                tween(this.earR).to(0.16, { angle: -22 }).to(0.5, { angle: -16 }).start();
                tween(this.body)
                    .to(0.16, { position: new Vec3(0, this.bodyRest.y - 5 * scale, 0) })
                    .delay(0.5)
                    .call(() => this.setMood('idle'))
                    .start();
                break;
            }
            default: {
                // 待机：4 秒一轮呼吸，耳朵各自按不同节奏轻晃，避免整齐摆动像机器人。
                const rest = this.bodyRest;
                tween(this.body)
                    .repeatForever(
                        tween()
                            .to(1.2, { position: new Vec3(rest.x, rest.y + 2 * scale, 0), scale: new Vec3(1, 1.015, 1) })
                            .to(1.2, { position: rest, scale: new Vec3(1, 1, 1) }),
                    )
                    .start();
                tween(this.node)
                    .repeatForever(tween().to(1.7, { angle: 0.7 }).to(1.7, { angle: -0.7 }))
                    .start();
                this.swingEars(1.5, 2.4, 3);
                break;
            }
        }
    }

    /** 两只耳朵在 from/to 之间来回打，两个耳朵错开一点相位，避免整齐得像机械。 */
    private pumpEars(period: number, from: number, to: number): void {
        const run = (node: Node, delay: number) =>
            tween(node)
                .delay(delay)
                .repeatForever(tween().to(period, { angle: to }).to(period, { angle: from }))
                .start();
        if (this.earL) run(this.earL, 0);
        if (this.earR) run(this.earR, 0.06);
    }

    private swingEars(period: number, amount: number, offset: number): void {
        if (!this.earL || !this.earR) return;
        const swing = (node: Node, sign: number, delay: number) =>
            tween(node)
                .delay(delay)
                .repeatForever(
                    tween()
                        .to(period, { angle: amount * sign })
                        .to(period, { angle: -amount * 0.6 * sign }),
                )
                .start();
        swing(this.earL, 1, 0);
        swing(this.earR, -1, offset / 10);
    }
}
