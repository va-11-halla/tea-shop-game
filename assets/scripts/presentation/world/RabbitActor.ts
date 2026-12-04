import {
    _decorator,
    Component,
    JsonAsset,
    Layers,
    Node,
    resources,
    Sprite,
    SpriteFrame,
    UITransform,
} from 'cc';

const { ccclass } = _decorator;

/** 姿势：空手待机 / 手持布与夹子。 */
export type RabbitPose = 'idle' | 'hold';

/** 情绪/行为：待机、干活、完成（抬手）、糊了。 */
export type RabbitMood = 'idle' | 'busy' | 'cheer' | 'sour';

/** 资源根目录；分层图与枢轴表都在这里，由 `tools/dev/assemble-rabbit.py` 生成。 */
const RIG_DIR = 'art/sprites/characters/rabbit';
const POSE_KEY: Readonly<Record<RabbitPose, string>> = { idle: 'idle', hold: 'work' };

/** 显示高度（设计像素）。台子宽 200，兔子站台后时头刚好露出台面。 */
export const RABBIT_HEIGHT = 176;

interface RigLayer {
    part: string;
    file: string;
    /** 节点位置与锚点都相对「画布中心、y 向上」 */
    posX: number;
    posY: number;
    anchorX: number;
    anchorY: number;
}

interface RigPose {
    size: [number, number];
    layers: RigLayer[];
}

type RigDoc = Record<string, RigPose>;

/** 工具挂在对应的手上：手一转，工具跟着走，不用另外算。 */
const HOLD_ON: Readonly<Record<string, string>> = { cloth: 'arm_l', tongs: 'arm_r' };

/** 每套姿势里「算动画通道」的部件名 */
const CHANNELS = ['body', 'head', 'ear_l', 'ear_r', 'arm_l', 'arm_r'] as const;

/**
 * 一个情绪对应一组动作参数。
 *
 * 之前的问题：单层立绘切不出手臂，只能整体摆动，做出来的「干活」读不出来。
 * 现在手上能动了，所以把「在做 / 没在做」交给手和头，「什么情绪」交给耳朵。
 */
interface Motion {
    /** 呼吸幅度（缩放）与频率 */
    breathAmp: number;
    breathFreq: number;
    /** 头点头幅度（度）与频率 */
    headAmp: number;
    headFreq: number;
    /** 耳朵摆动幅度（度）与频率 */
    earAmp: number;
    earFreq: number;
    /** 前臂摆动幅度（度）；左臂托布、右臂持夹 */
    armAmpL: number;
    armAmpFreqL: number;
    armAmpR: number;
    armAmpFreqR: number;
    /** 整体前倾（度）——往台面方向的恒定倾角 */
    lean: number;
    /** 整体起伏（像素@512 画布） */
    bob: number;
    bobFreq: number;
}

const MOTION: Readonly<Record<RabbitMood, Motion>> = {
    idle: {
        breathAmp: 0.012,
        breathFreq: 0.42,
        headAmp: 1.1,
        headFreq: 0.22,
        earAmp: 3.0,
        earFreq: 0.35,
        armAmpL: 1.6,
        armAmpFreqL: 0.3,
        armAmpR: 1.2,
        armAmpFreqR: 0.26,
        lean: 0,
        bob: 0,
        bobFreq: 0.42,
    },
    busy: {
        // 干活：身体下沉、前倾，两臂按操作节奏快摆，耳朵跟着打
        breathAmp: 0.02,
        breathFreq: 1.1,
        headAmp: 3.4,
        headFreq: 1.1,
        earAmp: 9,
        earFreq: 1.5,
        armAmpL: 7,
        armAmpFreqL: 1.35,
        armAmpR: 6,
        armAmpFreqR: 1.2,
        lean: 5,
        bob: 7,
        bobFreq: 1.1,
    },
    cheer: {
        breathAmp: 0.03,
        breathFreq: 1.6,
        headAmp: 6,
        headFreq: 1.5,
        earAmp: 14,
        earFreq: 1.6,
        armAmpL: 5,
        armAmpFreqL: 1.4,
        armAmpR: 5,
        armAmpFreqR: 1.4,
        lean: -4,
        bob: 5,
        bobFreq: 1.5,
    },
    sour: {
        breathAmp: 0.01,
        breathFreq: 0.24,
        headAmp: 2.2,
        headFreq: 0.3,
        earAmp: -16,
        earFreq: 0.25,
        armAmpL: 1.2,
        armAmpFreqL: 0.2,
        armAmpR: 1.2,
        armAmpFreqR: 0.2,
        lean: -7,
        bob: -2,
        bobFreq: 0.24,
    },
};

/**
 * 兔子店员的分层程序动画。
 *
 * 资源由 `tools/dev/assemble-rabbit.py` 从拆件图拼出（`pose_idle` / `pose_hold`），
 * 每件都是「整只兔子的全幅画布 + 自己的锚点」，所以：
 *
 * - 所有节点 position 相同、anchor 不同 → 每件绕自己的关节转（耳朵绕耳根、袖子绕肩）；
 * - 工具挂到手节点下 → 手一动，布和夹子自动跟着，不用单独算轨迹。
 *
 * 动画不是逐帧、也不是 tween 堆出来的，而是 update 里按几条正弦叠加。
 * 好处只有一个：改 `speed` 就能整体调速，火候越高动作越急这件事才做得出来。
 */
@ccclass('RabbitActor')
export class RabbitActor extends Component {
    private poseRoots: Partial<Record<RabbitPose, Node>> = {};
    private rig: RigDoc | null = null;

    private pose: RabbitPose = 'idle';
    private mood: RabbitMood = 'idle';
    private scale = RABBIT_HEIGHT / 512;
    private clock = 0;

    /** 动画整体速度倍率：1 = 正常，火候高时调到 1.4 左右 */
    private speed = 1;
    private targetSpeed = 1;

    /** 当前各通道的平滑值，避免 mood 切换时动作一下子跳过去 */
    private current: Motion = { ...MOTION.idle };
    private target: Motion = { ...MOTION.idle };

    private restY = new Map<string, number>();

    /** 在父节点下装配两套姿势（默认显示待机）。贴图异步加载，加载完才可见。 */
    mount(parent: Node, pose: RabbitPose = 'idle', height = RABBIT_HEIGHT): void {
        this.node.layer = Layers.Enum.UI_2D;
        this.node.removeFromParent();
        parent.addChild(this.node);
        this.pose = pose;
        this.scale = height / 512;

        resources.load(`${RIG_DIR}/rabbit_rig`, JsonAsset, (err, asset) => {
            if (err || !asset) {
                console.warn('[RabbitActor] 枢轴表加载失败', err);
                return;
            }
            this.rig = asset.json as RigDoc;
            for (const key of Object.keys(this.rig) as (keyof RigDoc)[]) {
                this.buildPose(key, this.rig[key]);
            }
            this.applyPose();
        });
    }

    /** 切姿势：空手 / 手持布与夹子。 */
    setPose(pose: RabbitPose): void {
        if (pose === this.pose) return;
        this.pose = pose;
        this.applyPose();
    }

    setMood(mood: RabbitMood): void {
        if (mood === this.mood) return;
        this.mood = mood;
        this.target = { ...MOTION[mood] };
    }

    /** 火候越高动作越急：0 = 正常，1 = 最急（约 1.45 倍速）。 */
    setUrgency(urgency: number): void {
        this.targetSpeed = 1 + Math.max(0, Math.min(1, urgency)) * 0.45;
    }

    /** 朝右站（原画朝左，整只水平翻转）。 */
    setFaceRight(faceRight: boolean): void {
        this.node.setScale(faceRight ? -1 : 1, 1, 1);
    }

    // ------------------------------------------------------------------ 装配

    private buildPose(key: string, doc: RigPose): void {
        const root = new Node(`pose_${key}`);
        root.layer = Layers.Enum.UI_2D;
        root.addComponent(UITransform);
        this.node.addChild(root);
        this.poseRoots[key === POSE_KEY.hold ? 'hold' : 'idle'] = root;

        const nodes = new Map<string, Node>();
        for (const layer of doc.layers) {
            const node = new Node(layer.part);
            node.layer = Layers.Enum.UI_2D;
            const transform = node.addComponent(UITransform);
            transform.setAnchorPoint(layer.anchorX, layer.anchorY);
            transform.setContentSize(doc.size[0] * this.scale, doc.size[1] * this.scale);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            nodes.set(layer.part, node);
            this.loadSprite(layer.file, sprite);
        }

        // 工具挂到手上：手转多少度，工具就跟多少度
        for (const layer of doc.layers) {
            const node = nodes.get(layer.part)!;
            const host = HOLD_ON[layer.part];
            const hostNode = host ? nodes.get(host) : undefined;
            const hostLayer = host ? doc.layers.find((l) => l.part === host) : undefined;
            if (hostNode && hostLayer) {
                hostNode.addChild(node);
                node.setPosition(
                    (layer.posX - hostLayer.posX) * this.scale,
                    (layer.posY - hostLayer.posY) * this.scale,
                    0,
                );
            } else {
                root.addChild(node);
                node.setPosition(layer.posX * this.scale, layer.posY * this.scale, 0);
            }
            this.restY.set(`${key}/${layer.part}`, node.position.y);
        }
    }

    private loadSprite(file: string, sprite: Sprite): void {
        resources.load(`${RIG_DIR}/${file}/spriteFrame`, SpriteFrame, (err, frame) => {
            if (err || !frame) {
                console.warn(`[RabbitActor] 贴图加载失败：${file}`, err);
                return;
            }
            sprite.spriteFrame = frame;
        });
    }

    /** 只让当前姿势的节点可见。 */
    private applyPose(): void {
        for (const [key, root] of Object.entries(this.poseRoots)) {
            if (root) root.active = key === this.pose;
        }
        this.clock = 0;
    }

    private part(name: string): Node | null {
        const root = this.poseRoots[this.pose];
        if (!root) return null;
        const direct = root.getChildByName(name);
        if (direct) return direct;
        // 工具挂在手上，不在 root 下
        for (const channel of CHANNELS) {
            const host = root.getChildByName(channel);
            const child = host?.getChildByName(name);
            if (child) return child;
        }
        return null;
    }

    // ------------------------------------------------------------------ 动画

    protected override update(dt: number): void {
        if (!this.poseRoots[this.pose]) return;

        // 参数与速度都做指数平滑：切情绪/变火候时不跳帧
        const k = Math.min(1, dt * 6);
        for (const key of Object.keys(this.target) as (keyof Motion)[]) {
            this.current[key] += (this.target[key] - this.current[key]) * k;
        }
        this.speed += (this.targetSpeed - this.speed) * k;

        const m = this.current;
        this.clock += dt * this.speed;

        const t = this.clock;
        const breath = Math.sin(t * m.breathFreq * Math.PI * 2) * 0.5 + 0.5;
        const bob = Math.sin(t * m.bobFreq * Math.PI * 2) * m.bob * this.scale;

        const body = this.part('body');
        if (body) {
            const base = this.restY.get(`${this.poseKey()}/body`) ?? 0;
            body.setPosition(body.position.x, base + bob, 0);
            body.setScale(1 + breath * m.breathAmp * 2, 1 + breath * m.breathAmp, 1);
        }

        const head = this.part('head');
        if (head) {
            head.angle = Math.sin(t * m.headFreq * Math.PI * 2) * m.headAmp;
        }

        const earL = this.part('ear_l');
        const earR = this.part('ear_r');
        if (earL) earL.angle = -Math.sin(t * m.earFreq * Math.PI * 2) * m.earAmp;
        if (earR) earR.angle = -Math.sin(t * m.earFreq * Math.PI * 2 + 1.15) * m.earAmp;

        const armL = this.part('arm_l');
        if (armL) armL.angle = Math.sin(t * m.armAmpFreqL * Math.PI * 2) * m.armAmpL;
        const armR = this.part('arm_r');
        if (armR) armR.angle = Math.sin(t * m.armAmpFreqR * Math.PI * 2 + 0.8) * m.armAmpR;

        // 前倾：整体绕脚底转，所以幅度要小，否则脚会离地
        this.node.angle = m.lean * 0.35;
    }

    private poseKey(): string {
        return this.pose === 'hold' ? POSE_KEY.hold : POSE_KEY.idle;
    }
}
